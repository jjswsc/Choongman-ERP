import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { PaymentVoucherDetail } from '@/lib/payment-voucher-server'

async function fetchBytes(url: string): Promise<Uint8Array | null> {
  try {
    if (url.startsWith('data:')) {
      const comma = url.indexOf(',')
      if (comma < 0) return null
      const meta = url.slice(5, comma)
      const data = url.slice(comma + 1)
      if (/;base64/i.test(meta)) {
        return new Uint8Array(Buffer.from(data, 'base64'))
      }
      return new Uint8Array(Buffer.from(decodeURIComponent(data), 'utf8'))
    }
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) return null
    return new Uint8Array(await res.arrayBuffer())
  } catch {
    return null
  }
}

function guessImageMime(url: string, bytes: Uint8Array): 'png' | 'jpg' | null {
  if (url.includes('image/png') || (bytes[0] === 0x89 && bytes[1] === 0x50)) return 'png'
  if (
    url.includes('image/jpeg') ||
    url.includes('image/jpg') ||
    (bytes[0] === 0xff && bytes[1] === 0xd8)
  ) {
    return 'jpg'
  }
  if (url.match(/\.(png)(\?|$)/i)) return 'png'
  if (url.match(/\.(jpe?g)(\?|$)/i)) return 'jpg'
  return null
}

function isPdfBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46
}

/** Cover(영문 요약) + 첨부 병합 PDF. 태국어 서명란 양식은 Preview/Print HTML 사용. */
export async function buildPaymentVoucherPdfPack(detail: PaymentVoucherDetail): Promise<{
  bytes: Uint8Array
  warnings: string[]
  filename: string
}> {
  const warnings: string[] = []
  const out = await PDFDocument.create()
  const font = await out.embedFont(StandardFonts.Helvetica)

  const page = out.addPage([595.28, 841.89])
  const { height } = page.getSize()
  const lines = [
    `PAYMENT VOUCHER ${detail.voucher_no}`,
    `Date: ${String(detail.payment_date || '').slice(0, 10)}`,
    `Payee: ${detail.payee_name}`,
    `Branch: ${detail.store_name || '-'}`,
    `Net: ${Number(detail.net_amount || 0).toFixed(2)}`,
    `Dr: ${detail.drTotal.toFixed(2)}  Cr: ${detail.crTotal.toFixed(2)}  ${detail.balanced ? 'BALANCED' : 'UNBALANCED'}`,
    '',
    'Source documents:',
    ...detail.lines.map(
      (l) =>
        `- ${l.sourceDocumentNo || '-'} amt ${l.amount.toFixed(2)} vat ${l.vatAmount.toFixed(2)} wht ${l.whtAmount.toFixed(2)} net ${l.netPayAmount.toFixed(2)}`
    ),
    '',
    'Print Thai voucher form from Preview for signatures.',
    'Following pages: attached source documents (if any).',
  ]
  let y = height - 50
  for (const line of lines) {
    const safe = line.replace(/[^\x20-\x7E]/g, '?').slice(0, 110)
    page.drawText(safe, { x: 40, y, size: 10, font })
    y -= 14
    if (y < 40) break
  }

  for (const url of detail.attachmentUrls || []) {
    const bytes = await fetchBytes(url)
    if (!bytes) {
      warnings.push(`attach_fetch_failed:${url.slice(0, 80)}`)
      continue
    }
    try {
      if (isPdfBytes(bytes) || url.toLowerCase().includes('.pdf') || url.includes('application/pdf')) {
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
        const copied = await out.copyPages(src, src.getPageIndices())
        for (const p of copied) out.addPage(p)
        continue
      }
      const kind = guessImageMime(url, bytes)
      if (!kind) {
        warnings.push(`attach_unsupported:${url.slice(0, 80)}`)
        continue
      }
      const img = kind === 'png' ? await out.embedPng(bytes) : await out.embedJpg(bytes)
      const imgPage = out.addPage([595.28, 841.89])
      const maxW = 515
      const maxH = 760
      const scale = Math.min(maxW / img.width, maxH / img.height, 1)
      const w = img.width * scale
      const h = img.height * scale
      imgPage.drawImage(img, {
        x: (595.28 - w) / 2,
        y: (841.89 - h) / 2,
        width: w,
        height: h,
      })
    } catch {
      warnings.push(`attach_embed_failed:${url.slice(0, 80)}`)
    }
  }

  return {
    bytes: await out.save(),
    warnings,
    filename: `${detail.voucher_no || 'PMV'}_pack.pdf`,
  }
}
