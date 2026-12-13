import { positiveBahtAmount } from '@/lib/payments/kbank-api-reference'

const VOID_CONFIRM_FALLBACK =
  'Void cancels the KBank QR payment and refunds the customer. The POS bill stays paid. To remove it from sales, cancel the bill (ยกเลิกบิล) separately.\n\nAmount: {amount} THB\nContinue with Void?'

const VOID_NETWORK_FALLBACK =
  'Void was sent, but this screen did not receive a response. KBank may already have voided the payment and refunded the customer. Check KBank or tap Inquiry before tapping Void again.'

function translatedOrFallback(t: (key: string) => string, key: string, fallback: string): string {
  const value = t(key)
  if (!value || value === key) return fallback
  return value
}

export function kbankPaymentOutcomeDismissLocked(kind: string): boolean {
  return kind === 'success' || kind === 'voided'
}

export function kbankQrPanelVoidConfirmMessage(t: (key: string) => string, amount: number): string {
  const shown = positiveBahtAmount(amount).toFixed(2)
  const template = translatedOrFallback(t, 'posKbankQrVoidConfirm', VOID_CONFIRM_FALLBACK)
  return template.split('{amount}').join(shown)
}

export function kbankQrPanelVoidNetworkUncertainMessage(t: (key: string) => string): string {
  return translatedOrFallback(t, 'posKbankVoidNetworkUncertainAlert', VOID_NETWORK_FALLBACK)
}

export async function runGuardedKbankQrPanelVoid<T>(params: {
  t: (key: string) => string
  amount: number
  confirm: (message: string) => Promise<boolean>
  request: () => Promise<T>
}): Promise<
  | { outcome: 'cancelled' }
  | { outcome: 'uncertain'; message: string; detail: string }
  | { outcome: 'result'; result: T }
> {
  const ok = await params.confirm(kbankQrPanelVoidConfirmMessage(params.t, params.amount))
  if (!ok) return { outcome: 'cancelled' }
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
