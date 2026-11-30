/**
 * ใบสำคัญจ่าย(PMV) — 수취인 그룹핑·줄별 세금·표시용 Dr/Cr 조립 (순수 로직)
 */
import { TAX_ACCOUNTS } from '@/lib/tax-book'

export type PaymentMethod = 'cash' | 'transfer' | 'cheque'

export type PaymentVoucherAccrualInput = {
  id: number
  payeeCode?: string | null
  payeeName?: string | null
  storeName?: string | null
  documentNo?: string | null
  memo?: string | null
  amount: number
  vatAmount?: number | null
  whtAmount?: number | null
  accountCode?: string | null
  accountName?: string | null
  paymentVoucherId?: number | null
  status?: string | null
}

export type PaymentVoucherLineDraft = {
  expenseAccrualId: number
  sourceDocumentNo: string
  accountCode: string
  accountName: string
  amount: number
  vatAmount: number
  whtAmount: number
  netPayAmount: number
  lineMemo: string
  /** 상세 표 표시용 — 수취인명 (참조번호는 sourceDocumentNo 각자 유지) */
  payeeName: string
  sortOrder: number
}

export type PaymentVoucherGroupMode = 'by_payee' | 'separate' | 'combine_all'

export type PaymentVoucherGlLineDraft = {
  accountCode: string
  accountName: string
  dr: number
  cr: number
  sortOrder: number
}

export type PaymentVoucherGroupDraft = {
  payeeKey: string
  payeeCode: string
  payeeName: string
  storeName: string
  lines: PaymentVoucherLineDraft[]
  glLines: PaymentVoucherGlLineDraft[]
  netAmount: number
  description: string
  drTotal: number
  crTotal: number
  balanced: boolean
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100
}

/**
 * PMV 묶음 키: 수취인 이름 우선(공백 정규화).
 * 코드만 다르고 이름이 같으면 1장으로 합친다. 이름이 없을 때만 코드 사용.
 */
export function normalizePayeeKey(payeeCode?: string | null, payeeName?: string | null): string {
  const name = String(payeeName || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
  if (name) return `name:${name}`
  const code = String(payeeCode || '')
    .trim()
    .toLowerCase()
  if (code && !code.startsWith('auto_')) return `code:${code}`
  return 'name:'
}

export function creditAccountForPaymentMethod(
  method: PaymentMethod,
  bankCredit?: { code?: string; name?: string } | null
): {
  code: string
  name: string
} {
  if (method === 'cash') {
    return { code: '1010', name: 'เงินสด / Cash' }
  }
  const bankName = String(bankCredit?.name || '').trim()
  const bankCode = String(bankCredit?.code || '').trim() || '1110'
  if (bankName) {
    return { code: bankCode, name: bankName }
  }
  return { code: '1110', name: 'เงินฝากธนาคาร / Cash at Bank' }
}

/** 항목별 Dr/Cr 원시 라인 (집계 전) */
function glPiecesForAccrual(
  input: PaymentVoucherAccrualInput,
  credit: { code: string; name: string }
): { accountCode: string; accountName: string; dr: number; cr: number }[] {
  const gross = round2(Math.abs(Number(input.amount) || 0))
  const vat = round2(Math.min(gross, Math.max(0, Number(input.vatAmount) || 0)))
  const wht = round2(Math.min(gross, Math.max(0, Number(input.whtAmount) || 0)))
  const netPay = round2(Math.max(0, gross - wht))
  const expenseNet = round2(Math.max(0, gross - vat))
  const debitCode = String(input.accountCode || '').trim() || '5520'
  const debitName = String(input.accountName || '').trim() || debitCode
  const pieces: { accountCode: string; accountName: string; dr: number; cr: number }[] = []

  if (expenseNet > 0) {
    pieces.push({ accountCode: debitCode, accountName: debitName, dr: expenseNet, cr: 0 })
  }
  if (vat > 0) {
    pieces.push({
      accountCode: TAX_ACCOUNTS.inputVat,
      accountName: 'ภาษีซื้อ / Input VAT',
      dr: vat,
      cr: 0,
    })
  }
  if (wht > 0) {
    pieces.push({
      accountCode: TAX_ACCOUNTS.wht,
      accountName: 'ภาษีหัก ณ ที่จ่าย / WHT Payable',
      dr: 0,
      cr: wht,
    })
  }
  if (netPay > 0) {
    pieces.push({
      accountCode: credit.code,
      accountName: credit.name,
      dr: 0,
      cr: netPay,
    })
  }
  return pieces
}

export function aggregateGlLines(
  pieces: { accountCode: string; accountName: string; dr: number; cr: number }[]
): PaymentVoucherGlLineDraft[] {
  const map = new Map<string, { accountCode: string; accountName: string; dr: number; cr: number }>()
  for (const p of pieces) {
    const key = p.accountCode
    const cur = map.get(key)
    if (!cur) {
      map.set(key, {
        accountCode: p.accountCode,
        accountName: p.accountName,
        dr: round2(p.dr),
        cr: round2(p.cr),
      })
    } else {
      cur.dr = round2(cur.dr + p.dr)
      cur.cr = round2(cur.cr + p.cr)
      if (!cur.accountName && p.accountName) cur.accountName = p.accountName
    }
  }
  const lines = [...map.values()].map((row, i) => {
    const netDr = round2(Math.max(0, row.dr - row.cr))
    const netCr = round2(Math.max(0, row.cr - row.dr))
    return {
      accountCode: row.accountCode,
      accountName: row.accountName,
      dr: netDr,
      cr: netCr,
      sortOrder: i,
    }
  })
  // Dr first, then Cr; within side by account code
  lines.sort((a, b) => {
    const aSide = a.dr > 0 ? 0 : 1
    const bSide = b.dr > 0 ? 0 : 1
    if (aSide !== bSide) return aSide - bSide
    return a.accountCode.localeCompare(b.accountCode)
  })
  return lines.map((l, i) => ({ ...l, sortOrder: i }))
}

export function sumDrCr(glLines: PaymentVoucherGlLineDraft[]): {
  drTotal: number
  crTotal: number
  balanced: boolean
} {
  const drTotal = round2(glLines.reduce((s, l) => s + (l.dr || 0), 0))
  const crTotal = round2(glLines.reduce((s, l) => s + (l.cr || 0), 0))
  return { drTotal, crTotal, balanced: Math.abs(drTotal - crTotal) < 0.005 }
}

export function buildLineDraft(
  input: PaymentVoucherAccrualInput,
  sortOrder: number
): PaymentVoucherLineDraft {
  const gross = round2(Math.abs(Number(input.amount) || 0))
  const vat = round2(Math.min(gross, Math.max(0, Number(input.vatAmount) || 0)))
  const wht = round2(Math.min(gross, Math.max(0, Number(input.whtAmount) || 0)))
  return {
    expenseAccrualId: input.id,
    sourceDocumentNo: String(input.documentNo || '').trim(),
    accountCode: String(input.accountCode || '').trim() || '5520',
    accountName: String(input.accountName || '').trim() || '5520',
    amount: gross,
    vatAmount: vat,
    whtAmount: wht,
    netPayAmount: round2(Math.max(0, gross - wht)),
    lineMemo: String(input.memo || '').trim(),
    payeeName: String(input.payeeName || input.payeeCode || '').trim(),
    sortOrder,
  }
}

/** 상세 표 รายละเอียด — 메모·수취인명 우선 (เลขที่อ้างอิง은 줄별 documentNo) */
export function formatPaymentVoucherLineDetail(line: {
  lineMemo?: string | null
  payeeName?: string | null
  accountName?: string | null
}): string {
  const memo = String(line.lineMemo || '').trim()
  const payee = String(line.payeeName || '').trim()
  // 이미 "수취인 — …"로 저장된 옛 line_memo는 재합성하지 않음
  if (payee && memo.toLowerCase().startsWith(payee.toLowerCase())) return memo
  if (memo && payee && memo.toLowerCase() !== payee.toLowerCase()) return `${payee} — ${memo}`
  return memo || payee || String(line.accountName || '').trim() || '—'
}

/** 선택 건의 서로 다른 매장명 (빈 값 제외) */
export function distinctStoreNames(
  items: { storeName?: string | null }[]
): string[] {
  return [
    ...new Set(
      items
        .map((a) => String(a.storeName || '').trim())
        .filter(Boolean)
    ),
  ]
}

function payeeLabelForBucket(items: PaymentVoucherAccrualInput[]): string {
  const names = [
    ...new Set(
      items
        .map((a) => String(a.payeeName || a.payeeCode || '').trim())
        .filter(Boolean)
    ),
  ]
  if (names.length === 0) return '—'
  if (names.length === 1) return names[0]
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} และอีก ${names.length - 2} ราย`
}

type AccrualBucket = { key: string; items: PaymentVoucherAccrualInput[] }

/** 한 버킷에 매장이 여러 개면 매장별로 나눔 (법인·통장·헤더 혼선 방지) */
export function splitBucketsByStore(buckets: AccrualBucket[]): AccrualBucket[] {
  const out: AccrualBucket[] = []
  for (const b of buckets) {
    const stores = distinctStoreNames(b.items)
    if (stores.length <= 1) {
      out.push(b)
      continue
    }
    const byStore = new Map<string, PaymentVoucherAccrualInput[]>()
    for (const item of b.items) {
      const sn = String(item.storeName || '').trim() || '—'
      const list = byStore.get(sn) || []
      list.push(item)
      byStore.set(sn, list)
    }
    for (const [store, items] of byStore) {
      out.push({ key: `${b.key}|store:${store}`, items })
    }
  }
  return out
}

/**
 * groupMode:
 * - combine_all → 선택 전체를 1장 (상세 여러 줄, 참조번호는 각 건 유지). 다매장이면 매장별 자동 분리
 * - separate → 항목마다 1장
 * - by_payee → 동일 수취인 묶고 다른 수취인 분리 (기본). 동일 수취인·다매장이면 매장별 분리
 */
export function groupAccrualsForPaymentVouchers(
  accruals: PaymentVoucherAccrualInput[],
  opts: {
    forceSeparatePerItem?: boolean
    groupMode?: PaymentVoucherGroupMode
    paymentMethod?: PaymentMethod
    /** โอน/เช็ค 시 매장 통장 대변 (없으면 1110 일반) */
    bankCredit?: { code?: string; name?: string } | null
  } = {}
): PaymentVoucherGroupDraft[] {
  const credit = creditAccountForPaymentMethod(opts.paymentMethod || 'transfer', opts.bankCredit)
  const already = accruals.filter((a) => a.paymentVoucherId != null && Number(a.paymentVoucherId) > 0)
  if (already.length > 0) {
    const ids = already.map((a) => a.id).join(', ')
    throw new Error(`ALREADY_VOUCHERED:${ids}`)
  }

  const mode: PaymentVoucherGroupMode =
    opts.groupMode ||
    (opts.forceSeparatePerItem ? 'separate' : 'by_payee')

  let buckets: AccrualBucket[] = []

  if (mode === 'separate') {
    for (const a of accruals) {
      buckets.push({
        key: `item:${a.id}`,
        items: [a],
      })
    }
  } else if (mode === 'combine_all') {
    buckets.push({ key: 'all', items: [...accruals] })
  } else {
    const byPayee = new Map<string, PaymentVoucherAccrualInput[]>()
    for (const a of accruals) {
      const key = normalizePayeeKey(a.payeeCode, a.payeeName)
      const list = byPayee.get(key) || []
      list.push(a)
      byPayee.set(key, list)
    }
    for (const [key, items] of byPayee) {
      buckets.push({ key, items })
    }
  }

  // separate도 항목에 매장이 섞일 일은 거의 없으나, combine/by_payee는 반드시 매장 단위로 자름
  if (mode !== 'separate') {
    buckets = splitBucketsByStore(buckets)
  }

  return buckets.map((bucket) => {
    const first = bucket.items[0]
    const lines = bucket.items.map((a, i) => buildLineDraft(a, i))
    const pieces = bucket.items.flatMap((a) => glPiecesForAccrual(a, credit))
    const glLines = aggregateGlLines(pieces)
    const { drTotal, crTotal, balanced } = sumDrCr(glLines)
    const netAmount = round2(lines.reduce((s, l) => s + l.netPayAmount, 0))
    const memos = lines.map((l) => l.lineMemo).filter(Boolean)
    const description =
      memos.length === 1
        ? memos[0]
        : memos.length > 1
          ? memos.slice(0, 3).join(' / ') + (memos.length > 3 ? ' …' : '')
          : ''
    const stores = distinctStoreNames(bucket.items)
    const payeeNames = [
      ...new Set(
        bucket.items
          .map((a) => String(a.payeeName || a.payeeCode || '').trim())
          .filter(Boolean)
      ),
    ]
    return {
      payeeKey: bucket.key,
      payeeCode: payeeNames.length === 1 ? String(first.payeeCode || '').trim() : '',
      payeeName: payeeLabelForBucket(bucket.items),
      storeName: stores.length === 1 ? stores[0] : stores.join(', '),
      lines,
      glLines,
      netAmount,
      description,
      drTotal,
      crTotal,
      balanced,
    }
  })
}
