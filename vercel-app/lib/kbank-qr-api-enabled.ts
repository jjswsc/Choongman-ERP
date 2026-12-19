/**
 * KBank Partner QR API 호출 생략(수기) 여부.
 * - 매장 설정 true → API 없이 QR 금액만 반영
 * - 매장 설정 false → generate-qr / 콜백·Inquiry 사용
 * - 미설정(null) → 저장된 MID·Shop ID 또는 코드 기본값 매장은 API 사용(false), 그 외는 수기(true)
 */
import { lookupChoongmanKbankStoreDefaults } from '@/lib/kbank-store-merchant-defaults'

export function hasKbankStoreQrCredentials(
  merchantId?: string | null,
  partnerShopId?: string | null
): boolean {
  return Boolean(String(merchantId || '').trim() && String(partnerShopId || '').trim())
}

export function shouldSkipKbankApiForQr(storeSetting?: boolean | null): boolean {
  if (storeSetting === false) return false
  return true
}

/** GET 설정: 개통 매장·저장된 MID는 미저장 시 API 호출(끄기). 명시 true/false는 그대로. */
export function resolveKbankSkipApiForQrSetting(
  storeCode: string,
  storeSetting?: boolean | null,
  credentials?: { merchantId?: string | null; partnerShopId?: string | null }
): boolean {
  if (typeof storeSetting === 'boolean') return storeSetting
  if (hasKbankStoreQrCredentials(credentials?.merchantId, credentials?.partnerShopId)) return false
  return lookupChoongmanKbankStoreDefaults(storeCode) == null
}

/**
 * 저장 시 수기 플래그.
 * Merchant ID·Partner Shop ID가 처음 채워지면 API를 켠다.
 * 이미 번호가 있던 매장은 관리자 스위치 값을 유지한다.
 */
export function resolveKbankSkipApiForQrOnSave(input: {
  previousMerchantId?: string | null
  previousPartnerShopId?: string | null
  merchantId?: string | null
  partnerShopId?: string | null
  requestedSkip?: boolean | null
}): boolean {
  const nextComplete = hasKbankStoreQrCredentials(input.merchantId, input.partnerShopId)
  const prevComplete = hasKbankStoreQrCredentials(
    input.previousMerchantId,
    input.previousPartnerShopId
  )
  if (nextComplete && !prevComplete) return false
  if (!nextComplete) return true
  if (typeof input.requestedSkip === 'boolean') return input.requestedSkip
  return false
}
