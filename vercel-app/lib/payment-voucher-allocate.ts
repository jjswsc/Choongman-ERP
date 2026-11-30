import { supabaseRpc, supabaseSelectFilter, supabaseUpsert } from '@/lib/supabase-server'
import {
  bangkokYyyymmFromDate,
  buildPaymentVoucherNo,
  expenseDocumentSeqKey,
  isPaymentVoucherNo,
  normalizeVoucherDocumentNo,
} from '@/lib/expense-document-no'

function isMissingRpcError(e: unknown): boolean {
  const msg = String(e || '').toLowerCase()
  return (
    msg.includes('404') ||
    msg.includes('does not exist') ||
    msg.includes('pgrst202') ||
    msg.includes('could not find the function')
  )
}

async function allocateViaFallback(yyyymm: string): Promise<string> {
  const key = expenseDocumentSeqKey('PMV', yyyymm)
  const rows = (await supabaseSelectFilter('expense_document_seq', `yyyymm=eq.${key}`, {
    select: 'yyyymm,last_seq',
    limit: 1,
  })) as { yyyymm?: string; last_seq?: number }[] | null
  const current = Number(rows?.[0]?.last_seq || 0)
  const next = current + 1
  await supabaseUpsert(
    'expense_document_seq',
    [{ yyyymm: key, last_seq: next, updated_at: new Date().toISOString() }],
    'yyyymm'
  )
  return buildPaymentVoucherNo(yyyymm, next)
}

async function allocateNextPmv(yyyymm: string): Promise<string> {
  try {
    const result = await supabaseRpc<string | string[] | { allocate_voucher_document_no?: string }>(
      'allocate_voucher_document_no',
      { p_prefix: 'PMV', p_yyyymm: yyyymm }
    )
    const raw =
      typeof result === 'string'
        ? result
        : Array.isArray(result)
          ? String(result[0] || '')
          : String((result as { allocate_voucher_document_no?: string })?.allocate_voucher_document_no || '')
    const doc = raw.trim()
    if (isPaymentVoucherNo(doc)) return doc
    if (doc) return doc
  } catch (e) {
    if (!isMissingRpcError(e)) {
      console.warn('allocate_voucher_document_no PMV failed, using fallback:', e)
    }
  }
  let lastErr: unknown
  for (let i = 0; i < 3; i++) {
    try {
      return await allocateViaFallback(yyyymm)
    } catch (e) {
      lastErr = e
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr || 'PMV allocate failed'))
}

async function isPmvTaken(voucherNo: string): Promise<boolean> {
  const doc = normalizeVoucherDocumentNo(voucherNo)
  if (!doc) return false
  try {
    const rows = (await supabaseSelectFilter(
      'payment_vouchers',
      `voucher_no=eq.${encodeURIComponent(doc)}`,
      { select: 'id', limit: 1 }
    )) as { id?: number }[] | null
    return !!rows?.length
  } catch {
    return false
  }
}

/** 지급일 기준 PMVyyyymmNNNN 발급 */
export async function allocatePaymentVoucherNo(paymentDate?: string | null): Promise<string> {
  const yyyymm = bangkokYyyymmFromDate(paymentDate)
  for (let i = 0; i < 50; i++) {
    const doc = await allocateNextPmv(yyyymm)
    if (!(await isPmvTaken(doc))) return doc
  }
  throw new Error('PMV allocate failed: no free number')
}
