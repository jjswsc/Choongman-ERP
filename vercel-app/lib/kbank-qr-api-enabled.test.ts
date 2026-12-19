import { describe, expect, it } from 'vitest'
import {
  hasKbankStoreQrCredentials,
  resolveKbankSkipApiForQrOnSave,
  resolveKbankSkipApiForQrSetting,
  shouldSkipKbankApiForQr,
} from '@/lib/kbank-qr-api-enabled'

describe('shouldSkipKbankApiForQr', () => {
  it('skips unless the store setting is explicitly false', () => {
    expect(shouldSkipKbankApiForQr(true)).toBe(true)
    expect(shouldSkipKbankApiForQr(null)).toBe(true)
    expect(shouldSkipKbankApiForQr(false)).toBe(false)
  })
})

describe('resolveKbankSkipApiForQrSetting', () => {
  it('uses API for live Choongman MID stores when unset', () => {
    expect(resolveKbankSkipApiForQrSetting('CM MBK', null)).toBe(false)
    expect(resolveKbankSkipApiForQrSetting('CM True Digital', undefined)).toBe(false)
    expect(resolveKbankSkipApiForQrSetting('CM The Street', null)).toBe(false)
    expect(resolveKbankSkipApiForQrSetting('CM Union Mall', null)).toBe(false)
    expect(resolveKbankSkipApiForQrSetting('CM K-Village', null)).toBe(false)
    expect(resolveKbankSkipApiForQrSetting('CM Huamak', null)).toBe(false)
  })

  it('keeps explicit skip / API flags', () => {
    expect(resolveKbankSkipApiForQrSetting('CM MBK', true)).toBe(true)
    expect(resolveKbankSkipApiForQrSetting('CM MBK', false)).toBe(false)
  })

  it('skips by default for stores without a live MID', () => {
    expect(resolveKbankSkipApiForQrSetting('CM Asoke', null)).toBe(true)
  })

  it('uses API when a new store already has saved MID and Shop ID', () => {
    expect(
      resolveKbankSkipApiForQrSetting('CM Asoke', null, {
        merchantId: 'KB000002399999',
        partnerShopId: 'SJGLB00099',
      })
    ).toBe(false)
  })
})

describe('resolveKbankSkipApiForQrOnSave', () => {
  it('turns API on when MID and Shop ID are first saved', () => {
    expect(
      resolveKbankSkipApiForQrOnSave({
        previousMerchantId: '',
        previousPartnerShopId: '',
        merchantId: 'KB000002387942',
        partnerShopId: 'SJGLB00013',
        requestedSkip: true,
      })
    ).toBe(false)
  })

  it('keeps the manual switch after credentials already exist', () => {
    expect(
      resolveKbankSkipApiForQrOnSave({
        previousMerchantId: 'KB000002387942',
        previousPartnerShopId: 'SJGLB00013',
        merchantId: 'KB000002387942',
        partnerShopId: 'SJGLB00013',
        requestedSkip: true,
      })
    ).toBe(true)
  })

  it('returns to manual when credentials are cleared', () => {
    expect(hasKbankStoreQrCredentials('KB1', '')).toBe(false)
    expect(
      resolveKbankSkipApiForQrOnSave({
        previousMerchantId: 'KB000002387942',
        previousPartnerShopId: 'SJGLB00013',
        merchantId: '',
        partnerShopId: '',
        requestedSkip: false,
      })
    ).toBe(true)
  })
})
