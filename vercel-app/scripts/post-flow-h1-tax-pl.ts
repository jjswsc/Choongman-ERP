/**
 * Flow 2026-01~06 손익계산서 → 세무 장부 tax_adjustment 전기.
 *
 * - 2026-06-30: H1 손익 발생 (4110/4191/5110/5520 + 3120 균형)
 * - 2026-07-01: 동일 금액 역분개 — 7/1 Flow 기초(RE에 H1 포함)와 이중계상 방지
 *   → 세무 손익 1~6월 조회에는 발생만 보이고, 7월 이후 YTD에서는 상쇄됨.
 *
 * npx tsx scripts/post-flow-h1-tax-pl.ts --dry
 * npx tsx scripts/post-flow-h1-tax-pl.ts
 * npx tsx scripts/post-flow-h1-tax-pl.ts --only jinwon-true
 */
import { config } from 'dotenv'
config({ path: '.env.local' })

import * as fs from 'node:fs'
import * as path from 'node:path'
import { createRequire } from 'node:module'
import { accountLine } from '../lib/chart-of-accounts-mapping'
import { TAX_BOOK, voucherKindForSourceType, type TaxJournalLineDraft } from '../lib/tax-book'
import {
  buildFlowH1TaxPlLines,
  flowH1PlNetIncomeFromLines,
  parseFlowIncomeStatementH1,
  reverseTaxJournalLines,
} from '../lib/tax-book-flow-h1-pl'

const require = createRequire(import.meta.url)
const XLSX = require('xlsx')

const url = String(process.env.SUPABASE_URL || '').replace(/\/$/, '')
const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '')
if (!url || !key) {
  console.error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing')
  process.exit(1)
}

const headers: Record<string, string> = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  'Content-Type': 'application/json',
  Prefer: 'return=representation',
}

const dry = process.argv.includes('--dry')
const only = (() => {
  const i = process.argv.indexOf('--only')
  return i >= 0 ? String(process.argv[i + 1] || '') : ''
})()

const H1_DATE = '2026-06-30'
const H1_SOURCE_ID = 20260630
const REV_DATE = '2026-07-01'
/** tax_opening 20260701 과 source_type 이 다르므로 충돌 없음. 역분개 전용 id. */
const REV_SOURCE_ID = 202607019

type Job = {
  id: string
  zipDir: string
  taxEntityCode: string
  label: string
}

/** post-flow-tax-openings.ts JOBS 와 동일 매핑 */
const JOBS: Job[] = [
  {
    id: 'jinwon-true',
    zipDir: 'Jinwon_True',
    taxEntityCode: 'tin:0105566228126',
    label: 'Jinwon True (HQ)',
  },
  {
    id: 'jinwon-mbk',
    zipDir: 'Jinwon_MBK',
    taxEntityCode: 'store:CM MBK',
    label: 'Jinwon MBK',
  },
  {
    id: 'act-silom',
    zipDir: 'ACT_Silom',
    taxEntityCode: 'tin:0105568080622',
    label: 'ACT Silom (HQ)',
  },
  {
    id: 'act-future',
    zipDir: 'ACT_Future',
    taxEntityCode: 'store:CM Future Park',
    label: 'ACT Future',
  },
  {
    id: 'act-ekkamai',
    zipDir: 'ACT_Ekkamai',
    taxEntityCode: 'store:CM Ekkamai',
    label: 'ACT Ekkamai',
  },
  {
    id: 'sj',
    zipDir: 'SJ_01-06',
    taxEntityCode: 'tin:0105566137147',
    label: 'S&J Global',
  },
]

async function rest(p: string, init?: RequestInit) {
  const res = await fetch(`${url}/rest/v1/${p}`, {
    ...init,
    headers: { ...headers, ...(init?.headers || {}) },
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${res.status} ${p}: ${text.slice(0, 800)}`)
  return text ? JSON.parse(text) : null
}

function loadH1Pl(zipDir: string) {
  const full = path.join('c:/CM_ERP/tmp-flow-zips', zipDir)
  if (!fs.existsSync(full)) return null
  const files = fs
    .readdirSync(full)
    .filter((f) => /IncomeStatement_01012026_to_30062026/i.test(f))
    .sort()
  if (!files.length) return null
  const file = files[0]
  const wb = XLSX.readFile(path.join(full, file))
  const sheetRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {
    header: 1,
    defval: null,
  }) as unknown[][]
  const pl = parseFlowIncomeStatementH1(sheetRows)
  return pl ? { file, pl } : null
}

async function replaceJournal(input: {
  taxEntityCode: string
  sourceType: string
  sourceId: number
  accountingDate: string
  entryNo: string
  memo: string
  lines: TaxJournalLineDraft[]
  postedBy: string
}) {
  const existing = (await rest(
    `journal_entries?select=id&source_type=eq.${encodeURIComponent(input.sourceType)}&source_id=eq.${input.sourceId}&book=eq.${TAX_BOOK}&tax_entity_code=eq.${encodeURIComponent(input.taxEntityCode)}`
  )) as { id?: number }[]
  const oldIds = (existing || []).map((r) => Number(r.id || 0)).filter((id) => id > 0)
  if (oldIds.length) {
    const idList = oldIds.join(',')
    await rest(`journal_lines?journal_entry_id=in.(${idList})`, {
      method: 'DELETE',
      headers: { ...headers, Prefer: 'return=minimal' },
    })
    await rest(`journal_entries?id=in.(${idList})`, {
      method: 'DELETE',
      headers: { ...headers, Prefer: 'return=minimal' },
    })
    console.log('  replaced', oldIds)
  }

  const inserted = (await rest('journal_entries', {
    method: 'POST',
    body: JSON.stringify({
      entry_no: input.entryNo,
      accounting_date: input.accountingDate,
      source_type: input.sourceType,
      source_id: input.sourceId,
      store_name: input.taxEntityCode,
      memo: input.memo,
      posted_by: input.postedBy,
      book: TAX_BOOK,
      voucher_kind: voucherKindForSourceType(input.sourceType),
      tax_entity_code: input.taxEntityCode,
    }),
  })) as { id?: number }[]
  const entryId = Number(inserted?.[0]?.id || 0)
  if (!entryId) throw new Error('INSERT_ENTRY_FAILED')

  await rest('journal_lines', {
    method: 'POST',
    body: JSON.stringify(
      input.lines.map((ln, i) => {
        const meta = accountLine(ln.accountCode)
        return {
          journal_entry_id: entryId,
          line_no: i + 1,
          account_code: ln.accountCode,
          account_name: ln.accountName || meta.accountName,
          side: ln.side,
          amount: ln.amount,
          memo: null,
        }
      })
    ),
  })
  return entryId
}

async function postJob(job: Job) {
  console.log('\n====', job.label, job.taxEntityCode, '====')
  const loaded = loadH1Pl(job.zipDir)
  if (!loaded) {
    console.warn('SKIP: no H1 IncomeStatement in', job.zipDir)
    return
  }
  const { file, pl } = loaded
  const lines = buildFlowH1TaxPlLines(pl)
  const niFromLines = flowH1PlNetIncomeFromLines(lines)
  const niGap = Math.round((niFromLines - pl.netIncome) * 100) / 100
  console.log({
    file: file.slice(-50),
    pl,
    lineCount: lines.length,
    niFromLines,
    niGap,
    lines: lines.map((l) => `${l.side} ${l.accountCode} ${l.amount}`),
    dry,
  })
  if (Math.abs(niGap) > 1) {
    throw new Error(`NI_MISMATCH ${job.id}: file=${pl.netIncome} lines=${niFromLines}`)
  }

  if (dry) return

  const h1Id = await replaceJournal({
    taxEntityCode: job.taxEntityCode,
    sourceType: 'tax_adjustment',
    sourceId: H1_SOURCE_ID,
    accountingDate: H1_DATE,
    entryNo: `JE-FLOW-H1-${H1_DATE}-${job.id}`,
    memo: `Flow H1 손익 2026-01~06 ${job.label}`,
    lines,
    postedBy: 'flow-h1-pl-script',
  })
  console.log('  H1 entry', h1Id)

  const revLines = reverseTaxJournalLines(lines)
  const revId = await replaceJournal({
    taxEntityCode: job.taxEntityCode,
    sourceType: 'tax_adjustment',
    sourceId: REV_SOURCE_ID,
    accountingDate: REV_DATE,
    entryNo: `JE-FLOW-H1-REV-${REV_DATE}-${job.id}`,
    memo: `Flow H1 손익 역분개(7/1 기초와 이중계상 방지) ${job.label}`,
    lines: revLines,
    postedBy: 'flow-h1-pl-script',
  })
  console.log('  reverse entry', revId)
}

async function main() {
  const jobs = only ? JOBS.filter((j) => j.id === only || j.zipDir === only) : JOBS
  for (const job of jobs) {
    await postJob(job)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
