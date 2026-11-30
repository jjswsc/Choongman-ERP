import { describe, expect, it } from 'vitest'
import {
  qrGuestHardwareBackKey,
  qrGuestShouldTrapHardwareBack,
  resolveQrGuestBackAction,
  type QrGuestBackSnapshot,
} from '@/lib/qr-table-guest-hardware-back'

const base: QrGuestBackSnapshot = {
  optionMenu: false,
  setMenu: false,
  finalConfirmOpen: false,
  cartSheetOpen: false,
  memberLoginOpen: false,
  billPayOpen: false,
  billPaidOpen: false,
  langSheetOpen: false,
  historyOpen: false,
  statusOpen: false,
  orderDoneOpen: false,
  callOpen: false,
  canBackToCategoryHome: false,
}

describe('resolveQrGuestBackAction', () => {
  it('allows leaving on the true first screen', () => {
    expect(resolveQrGuestBackAction(base)).toBeNull()
    expect(qrGuestShouldTrapHardwareBack(base)).toBe(false)
  })

  it('goes to category home from menu before leaving', () => {
    expect(resolveQrGuestBackAction({ ...base, canBackToCategoryHome: true })).toBe('backToCategoryHome')
    expect(qrGuestShouldTrapHardwareBack({ ...base, canBackToCategoryHome: true })).toBe(true)
  })

  it('closes overlays before navigating home', () => {
    expect(
      resolveQrGuestBackAction({
        ...base,
        canBackToCategoryHome: true,
        cartSheetOpen: true,
        callOpen: true,
      })
    ).toBe('closeCart')
    expect(
      resolveQrGuestBackAction({
        ...base,
        canBackToCategoryHome: true,
        optionMenu: true,
        cartSheetOpen: true,
      })
    ).toBe('closeOption')
    expect(resolveQrGuestBackAction({ ...base, memberLoginOpen: true, billPayOpen: true })).toBe(
      'closeMemberLogin'
    )
  })

  it('changes key when a layer opens or closes', () => {
    const a = qrGuestHardwareBackKey(base)
    const b = qrGuestHardwareBackKey({ ...base, historyOpen: true })
    const c = qrGuestHardwareBackKey({ ...base, canBackToCategoryHome: true })
    expect(a).not.toBe(b)
    expect(a).not.toBe(c)
    expect(b).not.toBe(c)
  })
})
