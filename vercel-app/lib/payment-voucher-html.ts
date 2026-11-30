import { thaiBahtInWords } from '@/lib/thai-baht-text'
import {
  formatPaymentVoucherLineDetail,
  type PaymentMethod,
} from '@/lib/payment-voucher-build'

export type PaymentVoucherHtmlLine = {
  sourceDocumentNo: string
  accountCode: string
  accountName: string
  amount: number
  vatAmount: number
  whtAmount: number
  netPayAmount: number
  lineMemo: string
  payeeName?: string
}

export type PaymentVoucherHtmlGlLine = {
  accountCode: string
  accountName: string
  dr: number
  cr: number
}

export type PaymentVoucherHtmlModel = {
  companyName: string
  voucherNo: string
  paymentDate: string
  payeeName: string
  storeName: string
  description: string
  paymentMethod: PaymentMethod
  /** โอน/เช็ค 시 대변 통장 표시 */
  bankAccountLabel?: string
  netAmount: number
  lines: PaymentVoucherHtmlLine[]
  glLines: PaymentVoucherHtmlGlLine[]
  drTotal: number
  crTotal: number
  balanced: boolean
}

function esc(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmtMoney(n: number): string {
  return Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function fmtDateDisplay(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').slice(0, 10))
  if (!m) return esc(ymd)
  return `${m[3]}/${m[2]}/${m[1]}`
}

function methodChecked(method: PaymentMethod, want: PaymentMethod): string {
  return method === want ? '☑' : '☐'
}

/** A4 인쇄용 ใบสำคัญจ่าย HTML */
export function buildPaymentVoucherHtml(model: PaymentVoucherHtmlModel): string {
  const diff = Math.round((model.drTotal - model.crTotal) * 100) / 100
  const balOk = model.balanced && Math.abs(diff) < 0.005
  const glRows = model.glLines
    .map(
      (l) => `<tr>
      <td class="c">${esc(l.accountCode)}</td>
      <td>${esc(l.accountName)}</td>
      <td class="n">${l.dr > 0 ? fmtMoney(l.dr) : ''}</td>
      <td class="n">${l.cr > 0 ? fmtMoney(l.cr) : ''}</td>
    </tr>`
    )
    .join('')
  const detailRows = model.lines
    .map(
      (l) => `<tr>
      <td class="c">${esc(l.sourceDocumentNo || '—')}</td>
      <td>${esc(formatPaymentVoucherLineDetail(l))}</td>
      <td class="n">${fmtMoney(l.amount)}</td>
      <td class="n">${fmtMoney(l.vatAmount)}</td>
      <td class="n">${fmtMoney(l.whtAmount)}</td>
      <td class="n">${fmtMoney(l.netPayAmount)}</td>
    </tr>`
    )
    .join('')

  return `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8"/>
<title>${esc(model.voucherNo)} — ใบสำคัญจ่าย</title>
<style>
  @page { size: A4; margin: 12mm; }
  body { font-family: "Sarabun", "Noto Sans Thai", Tahoma, sans-serif; font-size: 12px; color: #111; }
  h1 { text-align: center; font-size: 16px; margin: 0 0 2px; }
  h2 { text-align: center; font-size: 14px; margin: 0 0 12px; font-weight: 600; }
  .meta { width: 100%; margin-bottom: 10px; }
  .meta td { padding: 2px 4px; vertical-align: top; }
  table.grid { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
  table.grid th, table.grid td { border: 1px solid #333; padding: 4px 6px; }
  table.grid th { background: #f3f3f3; font-weight: 600; }
  .c { text-align: center; white-space: nowrap; }
  .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .bal { display: inline-block; margin: 4px 0 10px; padding: 4px 10px; border-radius: 999px;
    background: ${balOk ? '#dcfce7' : '#fee2e2'}; color: ${balOk ? '#166534' : '#991b1b'}; font-weight: 600; }
  .pay { margin: 8px 0 16px; }
  .pay span { margin-right: 16px; }
  .signs { width: 100%; margin-top: 28px; border-collapse: collapse; }
  .signs td { width: 25%; text-align: center; padding: 8px 4px; vertical-align: top; }
  .signs .line { border-top: 1px solid #333; margin: 36px 12px 6px; }
  .muted { color: #555; font-size: 11px; }
  @media print { .no-print { display: none !important; } }
</style>
</head>
<body>
  <h1>${esc(model.companyName || '—')}</h1>
  <h2>ใบสำคัญจ่าย / PAYMENT VOUCHER</h2>
  <table class="meta">
    <tr>
      <td><b>เลขที่เอกสาร</b> ${esc(model.voucherNo)}</td>
      <td><b>วันที่</b> ${fmtDateDisplay(model.paymentDate)}</td>
    </tr>
    <tr>
      <td><b>จ่ายให้</b> ${esc(model.payeeName)}</td>
      <td><b>สาขา</b> ${esc(model.storeName || '—')}</td>
    </tr>
    <tr>
      <td colspan="2"><b>คำอธิบายรายการ</b> ${esc(model.description || '—')}</td>
    </tr>
  </table>

  <table class="grid">
    <thead>
      <tr>
        <th style="width:14%">รหัสบัญชี</th>
        <th>ชื่อบัญชี / Account Name</th>
        <th style="width:16%">Dr.</th>
        <th style="width:16%">Cr.</th>
      </tr>
    </thead>
    <tbody>
      ${glRows}
      <tr>
        <td colspan="2" class="c"><b>รวม</b></td>
        <td class="n"><b>${fmtMoney(model.drTotal)}</b></td>
        <td class="n"><b>${fmtMoney(model.crTotal)}</b></td>
      </tr>
    </tbody>
  </table>
  <div class="bal">${balOk ? '✓ Dr. = Cr.' : '⚠ Dr. ≠ Cr.'} · ผลต่าง ${fmtMoney(Math.abs(diff))} บาท</div>

  <p><b>รายละเอียดตามเอกสารต้นทาง</b></p>
  <table class="grid">
    <thead>
      <tr>
        <th>เลขที่อ้างอิง</th>
        <th>รายละเอียด</th>
        <th>จำนวนเงิน</th>
        <th>ภาษีซื้อ</th>
        <th>หัก ณ ที่จ่าย</th>
        <th>สุทธิ</th>
      </tr>
    </thead>
    <tbody>${detailRows}</tbody>
  </table>

  <p><b>จำนวนเงินสุทธิ</b> ฿${fmtMoney(model.netAmount)}</p>
  <p class="muted">(${esc(thaiBahtInWords(model.netAmount))})</p>
  <div class="pay">
    <b>ช่องทางชำระเงิน</b>
    <span>${methodChecked(model.paymentMethod, 'cash')} เงินสด</span>
    <span>${methodChecked(model.paymentMethod, 'transfer')} โอนเงิน</span>
    <span>${methodChecked(model.paymentMethod, 'cheque')} เช็ค</span>
    ${
      model.bankAccountLabel
        ? `<div style="margin-top:6px"><b>บัญชีเครดิต (ธนาคารสาขา)</b> ${esc(model.bankAccountLabel)}</div>`
        : ''
    }
  </div>

  <table class="signs">
    <tr>
      <td><div class="line"></div>ผู้จัดทำ<br/><span class="muted">วันที่ ............</span></td>
      <td><div class="line"></div>ผู้ตรวจสอบ<br/><span class="muted">วันที่ ............</span></td>
      <td><div class="line"></div>ผู้อนุมัติ<br/><span class="muted">วันที่ ............</span></td>
      <td><div class="line"></div>ผู้รับเงิน<br/><span class="muted">วันที่ ............</span></td>
    </tr>
  </table>
</body>
</html>`
}
