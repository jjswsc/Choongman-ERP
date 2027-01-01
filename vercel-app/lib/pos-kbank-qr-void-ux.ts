import { positiveBahtAmount } from '@/lib/payments/kbank-api-reference'

const VOID_CONFIRM_FALLBACK =
  'Void cancels the KBank QR payment and refunds the customer. The POS bill stays paid. To remove it from sales, cancel the bill (ยกเลิกบิล) separately.\n\nAmount: {amount} THB\nContinue with Void?'

const VOID_NETWORK_FALLBACK =
  'Void was sent, but this screen did not receive a response. KBank may already have voided the payment and refunded the customer. Check KBank or tap Inquiry before tapping Void again.'

const VOID_TYPE_AMOUNT_FALLBACK =
  'The customer will get {amount} THB back. If the customer already paid and you only want to close the bill, tap Cancel.\n\nTo refund, type the amount {amount}:'

const VOID_TYPE_WORD_FALLBACK =
  'The customer will get the money back. If the customer already paid and you only want to close the bill, tap Cancel.\n\nTo refund, type VOID:'

const VOID_TYPE_MISMATCH_FALLBACK = 'The amount did not match. Void was not sent.'

function translatedOrFallback(t: (key: string) => string, key: string, fallback: string): string {
  const value = t(key)
  if (!value || value === key) return fallback
  return value
}

export function kbankPaymentOutcomeDismissLocked(kind: string): boolean {
  return kind === 'success' || kind === 'voided'
}

export function kbankTxnWasVoided(refId: string, voidedTxnUid: string): boolean {
  const id = String(refId || '').trim()
  const voided = String(voidedTxnUid || '').trim()
  return Boolean(id && voided && id === voided)
}

/**
 * Void inserts a separate attempt row and leaves the original QR row `approved`.
 * Callback polling that stale row must not flip the POS back to paid/Success.
 * A live Inquiry `PAID` is bank truth and may replace the Voided modal.
 */
export function shouldPresentKbankApprovalAfterVoid(opts: {
  refId: string
  voidedTxnUid: string
  source: 'callback' | 'inquiry'
}): boolean {
  if (!kbankTxnWasVoided(opts.refId, opts.voidedTxnUid)) return true
  return opts.source === 'inquiry'
}

/** After Void, a later Inquiry PAID must reopen Success even if this txn was already notified. */
export function shouldReopenKbankSuccessAfterVoidedInquiry(opts: {
  alreadyNotified: boolean
  outcomeKind?: string | null
  source: 'callback' | 'inquiry'
}): boolean {
  if (!opts.alreadyNotified) return true
  return opts.source === 'inquiry' && String(opts.outcomeKind || '') === 'voided'
}

export function kbankQrPanelVoidConfirmMessage(t: (key: string) => string, amount: number): string {
  const shown = positiveBahtAmount(amount).toFixed(2)
  const template = translatedOrFallback(t, 'posKbankQrVoidConfirm', VOID_CONFIRM_FALLBACK)
  return template.split('{amount}').join(shown)
}

export function kbankQrPanelVoidNetworkUncertainMessage(t: (key: string) => string): string {
  return translatedOrFallback(t, 'posKbankVoidNetworkUncertainAlert', VOID_NETWORK_FALLBACK)
}

/** Zero code points of native digit blocks staff keyboards may emit (Thai, Lao, Myanmar, Khmer, fullwidth). */
const NATIVE_DIGIT_ZEROS = [0x0e50, 0x0ed0, 0x1040, 0x17e0, 0xff10]

function toAsciiDigits(s: string): string {
  return s.replace(/[\u0e50-\u0e59\u0ed0-\u0ed9\u1040-\u1049\u17e0-\u17e9\uff10-\uff19]/g, (ch) => {
    const cp = ch.codePointAt(0) || 0
    const zero = NATIVE_DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9)
    return zero == null ? ch : String(cp - zero)
  })
}

/** True when staff typed the refund amount (or VOID when the amount is unknown). */
export function kbankVoidTypedConfirmMatches(input: string | null | undefined, amount: number): boolean {
  const raw = toAsciiDigits(String(input ?? '').trim())
  if (!raw) return false
  const expected = positiveBahtAmount(amount)
  if (expected <= 0) return raw.toUpperCase() === 'VOID'
  const typed = Number(raw.replace(/[,\s฿]|บาท|thb/gi, ''))
  return Number.isFinite(typed) && Math.abs(typed - expected) < 0.005
}

/** Second step before any KBank Void: the refund is irreversible, so require the amount typed. */
export async function confirmKbankVoidRefundTyped(params: {
  t: (key: string) => string
  amount: number
  prompt: (message: string) => Promise<string | null>
  alert: (message: string) => Promise<void>
}): Promise<boolean> {
  const amount = positiveBahtAmount(params.amount)
  const message =
    amount > 0
      ? translatedOrFallback(params.t, 'posKbankVoidTypeAmountPrompt', VOID_TYPE_AMOUNT_FALLBACK)
          .split('{amount}')
          .join(amount.toFixed(2))
      : translatedOrFallback(params.t, 'posKbankVoidTypeWordPrompt', VOID_TYPE_WORD_FALLBACK)
  const input = await params.prompt(message)
  if (input == null) return false
  if (kbankVoidTypedConfirmMatches(input, amount)) return true
  await params.alert(translatedOrFallback(params.t, 'posKbankVoidTypeMismatch', VOID_TYPE_MISMATCH_FALLBACK))
  return false
}

export async function runGuardedKbankQrPanelVoid<T>(params: {
  t: (key: string) => string
  amount: number
  confirm: (message: string) => Promise<boolean>
  prompt: (message: string) => Promise<string | null>
  alert: (message: string) => Promise<void>
  request: () => Promise<T>
}): Promise<
  | { outcome: 'cancelled' }
  | { outcome: 'uncertain'; message: string; detail: string }
  | { outcome: 'result'; result: T }
> {
  const ok = await params.confirm(kbankQrPanelVoidConfirmMessage(params.t, params.amount))
  if (!ok) return { outcome: 'cancelled' }
  const typed = await confirmKbankVoidRefundTyped({
    t: params.t,
    amount: params.amount,
    prompt: params.prompt,
    alert: params.alert,
  })
  if (!typed) return { outcome: 'cancelled' }
  try {
    const result = await params.request()
    return { outcome: 'result', result }
  } catch (e) {
    const detail = e instanceof Error ? e.message : 'network'
    console.error('kbank qr panel void:', e)
    return {
      outcome: 'uncertain',
      message: kbankQrPanelVoidNetworkUncertainMessage(params.t),
      detail,
    }
  }
}
