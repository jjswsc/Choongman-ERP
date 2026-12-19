import { describe, expect, it, vi } from 'vitest'
import { i18n } from '@/lib/i18n'
import {
  confirmKbankVoidRefundTyped,
  kbankPaymentOutcomeDismissLocked,
  kbankQrPanelVoidConfirmMessage,
  kbankQrPanelVoidNetworkUncertainMessage,
  kbankTxnWasVoided,
  kbankVoidTypedConfirmMatches,
  runGuardedKbankQrPanelVoid,
  shouldPresentKbankApprovalAfterVoid,
  shouldReopenKbankSuccessAfterVoidedInquiry,
} from '@/lib/pos-kbank-qr-void-ux'

const noAlert = async () => {}

describe('kbank qr panel void ux', () => {
  it('locks dismiss for payment success and Void success, and leaves cancel dismissible', () => {
    expect(kbankPaymentOutcomeDismissLocked('success')).toBe(true)
    expect(kbankPaymentOutcomeDismissLocked('voided')).toBe(true)
    expect(kbankPaymentOutcomeDismissLocked('cancelled')).toBe(false)
  })

  it('ignores a stale approved callback after Void, but lets live Inquiry PAID win', () => {
    const txn = 'POSQR1797692880687g5zs7v'
    expect(kbankTxnWasVoided(txn, txn)).toBe(true)
    expect(
      shouldPresentKbankApprovalAfterVoid({
        refId: txn,
        voidedTxnUid: txn,
        source: 'callback',
      })
    ).toBe(false)
    expect(
      shouldPresentKbankApprovalAfterVoid({
        refId: txn,
        voidedTxnUid: txn,
        source: 'inquiry',
      })
    ).toBe(true)
    expect(
      shouldPresentKbankApprovalAfterVoid({
        refId: txn,
        voidedTxnUid: '',
        source: 'callback',
      })
    ).toBe(true)
  })

  it('reopens Success when Inquiry says PAID while the Voided modal is still locked open', () => {
    expect(
      shouldReopenKbankSuccessAfterVoidedInquiry({
        alreadyNotified: true,
        outcomeKind: 'voided',
        source: 'inquiry',
      })
    ).toBe(true)
    expect(
      shouldReopenKbankSuccessAfterVoidedInquiry({
        alreadyNotified: true,
        outcomeKind: 'voided',
        source: 'callback',
      })
    ).toBe(false)
    expect(
      shouldReopenKbankSuccessAfterVoidedInquiry({
        alreadyNotified: true,
        outcomeKind: 'success',
        source: 'inquiry',
      })
    ).toBe(false)
  })

  it('does not call the bank when staff declines the confirm', async () => {
    const request = vi.fn(async () => ({ success: true }))
    const confirm = vi.fn(async () => false)
    const prompt = vi.fn(async () => '477')
    const outcome = await runGuardedKbankQrPanelVoid({
      t: (key) => key,
      amount: 477,
      confirm,
      prompt,
      alert: noAlert,
      request,
    })
    expect(outcome.outcome).toBe('cancelled')
    expect(request).not.toHaveBeenCalled()
    expect(prompt).not.toHaveBeenCalled()
    expect(confirm.mock.calls[0][0]).toContain('477.00')
    expect(confirm.mock.calls[0][0]).toContain('ยกเลิกบิล')
  })

  it('does not call the bank when the typed amount is wrong or the prompt is dismissed', async () => {
    for (const typed of ['47', null, '']) {
      const request = vi.fn(async () => ({ success: true }))
      const alert = vi.fn(async () => {})
      const outcome = await runGuardedKbankQrPanelVoid({
        t: (key) => key,
        amount: 477,
        confirm: async () => true,
        prompt: async () => typed,
        alert,
        request,
      })
      expect(outcome.outcome).toBe('cancelled')
      expect(request).not.toHaveBeenCalled()
    }
  })

  it('accepts the refund amount typed with commas, baht sign, or decimals', () => {
    expect(kbankVoidTypedConfirmMatches('1,169', 1169)).toBe(true)
    expect(kbankVoidTypedConfirmMatches('169.00', 169)).toBe(true)
    expect(kbankVoidTypedConfirmMatches('฿169', 169)).toBe(true)
    expect(kbankVoidTypedConfirmMatches('169 บาท', 169)).toBe(true)
    expect(kbankVoidTypedConfirmMatches('๑๖๙', 169)).toBe(true)
    expect(kbankVoidTypedConfirmMatches('၁၆၉', 169)).toBe(true)
    expect(kbankVoidTypedConfirmMatches('１６９', 169)).toBe(true)
    expect(kbankVoidTypedConfirmMatches('170', 169)).toBe(false)
    expect(kbankVoidTypedConfirmMatches('VOID', 169)).toBe(false)
    expect(kbankVoidTypedConfirmMatches('void', 0)).toBe(true)
    expect(kbankVoidTypedConfirmMatches('0', 0)).toBe(false)
  })

  it('asks for the amount in the typed step and alerts on mismatch', async () => {
    const prompt = vi.fn(async () => '1')
    const alert = vi.fn(async () => {})
    const ok = await confirmKbankVoidRefundTyped({ t: (key) => key, amount: 612, prompt, alert })
    expect(ok).toBe(false)
    expect(prompt.mock.calls[0][0]).toContain('612.00')
    expect(alert).toHaveBeenCalledTimes(1)
  })

  it('warns staff to verify KBank when the void request throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const outcome = await runGuardedKbankQrPanelVoid({
      t: (key) => key,
      amount: 477,
      confirm: async () => true,
      prompt: async () => '477',
      alert: noAlert,
      request: async () => {
        throw new Error('Failed to fetch')
      },
    })
    expect(outcome.outcome).toBe('uncertain')
    if (outcome.outcome === 'uncertain') {
      expect(outcome.detail).toBe('Failed to fetch')
      expect(outcome.message.toLowerCase()).toContain('kbank')
      expect(outcome.message.toLowerCase()).toContain('inquiry')
    }
    errorSpy.mockRestore()
  })

  it('returns the bank result only after confirm and the typed amount', async () => {
    const outcome = await runGuardedKbankQrPanelVoid({
      t: (key) => key,
      amount: 477,
      confirm: async () => true,
      prompt: async () => '477',
      alert: noAlert,
      request: async () => ({ success: true, statusCode: '00' }),
    })
    expect(outcome).toEqual({ outcome: 'result', result: { success: true, statusCode: '00' } })
  })

  it('has Thai, Korean, and English copy that says the POS bill is separate', () => {
    const dict = i18n as Record<string, Record<string, string>>
    for (const locale of Object.keys(dict)) {
      expect(String(dict[locale].posKbankQrVoidConfirm || '').trim(), locale).not.toBe('')
      expect(String(dict[locale].posKbankVoidNetworkUncertainAlert || '').trim(), locale).not.toBe('')
    }
    expect(dict.th.posKbankQrVoidConfirm).toContain('ยกเลิกบิล')
    expect(dict.th.posKbankQrVoidConfirm).toContain('ครับ')
    expect(dict.th.posKbankQrVoidConfirm).not.toMatch(/ค่ะ|คะ/)
    expect(dict.th.posKbankVoidNetworkUncertainAlert).toContain('ครับ')
    expect(dict.th.posKbankVoidNetworkUncertainAlert).not.toMatch(/ค่ะ|คะ/)
    expect(dict.ko.posKbankQrVoidConfirm).toContain('ยกเลิกบิล')
    expect(dict.en.posKbankQrVoidConfirm).toContain('ยกเลิกบิล')
    const th = kbankQrPanelVoidConfirmMessage((key) => dict.th[key] || key, 477)
    expect(th).toContain('477.00')
    expect(th).not.toContain('{amount}')
    expect(kbankQrPanelVoidNetworkUncertainMessage((key) => dict.ko[key] || key)).toContain('Inquiry')
  })

  it('never tells staff to press Void when a paid QR blocks Cancel', () => {
    const dict = i18n as Record<string, Record<string, string>>
    for (const locale of Object.keys(dict)) {
      const text = String(dict[locale].posKbankAlreadyPaidNoVoid || '')
      expect(text, locale).not.toMatch(/use Void|ให้กด Void แทน|Void로 무효 처리하세요/)
    }
    for (const key of [
      'posKbankAlreadyPaidNoVoid',
      'posKbankCancelBlockedPaid',
      'posKbankVoidTypeAmountPrompt',
      'posKbankVoidTypeWordPrompt',
      'posKbankTimeoutInquiryHint',
    ]) {
      expect(dict.th[key], key).toContain('ครับ')
      expect(dict.th[key], key).not.toMatch(/ค่ะ|คะ/)
    }
    expect(dict.th.posKbankVoidTypeAmountPrompt).toContain('{amount}')
    expect(dict.th.posKbankVoidTypeAmountPrompt).toContain('คืนเงิน')
  })
})
