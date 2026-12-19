/**
 * KBank Partner QR를 POS에서 쓰는 매장 판정 (클라이언트·서버 공통).
 * - CM Office 파일럿
 * - CHOONGMAN HUAMAK / SEACON / FUTURE PARK / EKKAMAI / SILOM / MBK / TRUE DIGITAL PARK / THE STREET / UNION MALL / K-VILLAGE (은행 MID 개통)
 * - 신규 매장은 관리자에 Merchant ID·Partner Shop ID를 저장하면 허용 목록 없이 API 사용
 * - 필요 시 KBANK_QR_TEST_STORE_CODES(서버)와 별도로 UI 허용 목록 확장
 */

function normalizeStoreLabel(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 매장 코드·이름·표시명 후보를 정규화한 목록 */
export function collectNormalizedStoreLabels(values: Array<string | null | undefined>): string[] {
  return values.map((v) => normalizeStoreLabel(String(v || ''))).filter(Boolean)
}

export function isKbankQrPilotStoreLabel(normalized: string): boolean {
  if (!normalized) return false
  if (normalized === 'cm office') return true
  // HUAMAK (짧은 'huama' 단독 매칭 금지 — 다른 매장명 오탐 방지)
  if (normalized.includes('huamak') || normalized.includes('huamark')) {
    return true
  }
  // SEACON SQUARE
  if (normalized.includes('seacon')) return true
  // FUTURE PARK RANGSIT
  if (normalized.includes('future park') || normalized.includes('futurepark')) return true
  // EKKAMAI
  if (normalized.includes('ekkamai') || normalized.includes('ekamai')) return true
  // SILOM
  if (normalized.includes('silom')) return true
  // MBK Center (Grab partner 1041)
  if (normalized.includes('mbk') || normalized === '1041') return true
  // True Digital Park (Grab partner 1040)
  if (
    normalized.includes('true digital') ||
    normalized.includes('truedigital') ||
    normalized === '1040'
  ) {
    return true
  }
  // The Street Ratchada (Grab partner 1050)
  if (normalized.includes('the street') || normalized.includes('thestreet') || normalized === '1050') {
    return true
  }
  // Union Mall (Grab partner 1047) — 고객 모니터 없음, 회원앱·EDC
  if (normalized.includes('union mall') || normalized.includes('unionmall') || normalized === '1047') {
    return true
  }
  // K-Village (Grab partner 1089) — 고객 모니터 있음, cashier
  if (normalized.includes('k village') || normalized.includes('kvillage') || normalized === '1089') {
    return true
  }
  return false
}

/**
 * POS 현재 매장이 KBank QR(API) 대상인지.
 * storeId / name / label 중 하나라도 매칭되면 true.
 * 신규 매장은 저장된 Merchant ID·Partner Shop ID가 있으면 true.
 */
export function isKbankQrEnabledForStore(input: {
  storeId?: string | null
  storeName?: string | null
  storeLabel?: string | null
  merchantId?: string | null
  partnerShopId?: string | null
}): boolean {
  const labels = collectNormalizedStoreLabels([input.storeId, input.storeName, input.storeLabel])
  if (labels.some(isKbankQrPilotStoreLabel)) return true
  const merchantId = String(input.merchantId || '').trim()
  const partnerShopId = String(input.partnerShopId || '').trim()
  return Boolean(merchantId && partnerShopId)
}
