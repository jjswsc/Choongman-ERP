/**
 * 손익 VAT 제외 — 통장·패티·지급예정 명시 VAT만 차감 (추정 금지).
 * 지출관리 연결 건은 원천징수 후 실이체가 아니라 등록 총액(세금포함)·등록 VAT를 쓴다.
 */

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/** 통장 실이체 ≈ 지급예정 실지급액 판정 (반올림·1 satang) */
const FULL_SETTLE_EPS = 0.02

export type PlCashVatSplit = {
  gross: number
  vat: number
  net: number
}

/**
 * 명시 vat_amount만 인정. vat<=0 또는 vat>=gross 이면 차감하지 않음.
 * 7%/107 추정 없음.
 */
export function safePlCashVat(amount: number, vatAmount: number | null | undefined): PlCashVatSplit {
  const gross = Math.max(0, Math.abs(Number(amount) || 0))
  if (gross <= 0) return { gross: 0, vat: 0, net: 0 }
  const vatRaw = Math.max(0, Math.abs(Number(vatAmount) || 0))
  if (vatRaw <= 0 || vatRaw >= gross) {
    return { gross, vat: 0, net: gross }
  }
  const vat = round2(vatRaw)
  return { gross, vat, net: round2(gross - vat) }
}

/**
 * 통장 출금 → 손익 비용·VAT.
 * - 지출등록(지급예정) 연결: 등록 ยอดรวม(세금포함)·VAT 사용. 원천징수 후 실이체로 역산하지 않음.
 * - 부분지급: (실이체 / 실지급대상액) 비율로 총액·VAT 배분.
 * - 미연결: 통장 amount + 통장 vat_amount만 사용.
 */
export function resolveBankPlCashVat(params: {
  bankAmount: number
  bankVatAmount: number | null | undefined
  accrualGross?: number | null
  accrualVat?: number | null
  /** 지출등록 원천징수 — 실지급 = gross − wht */
  accrualWht?: number | null
}): PlCashVatSplit {
  const bankGross = Math.max(0, Math.abs(Number(params.bankAmount) || 0))
  const accrualGross = Math.max(0, Math.abs(Number(params.accrualGross) || 0))
  const accrualVat = Math.max(0, Math.abs(Number(params.accrualVat) || 0))
  const accrualWht = Math.max(0, Math.abs(Number(params.accrualWht) || 0))

  if (accrualGross > 0) {
    const netPayable = round2(Math.max(0, accrualGross - accrualWht))
    const basis = netPayable > 0 ? netPayable : accrualGross
    if (bankGross <= 0 || basis <= 0) {
      return { gross: bankGross, vat: 0, net: bankGross }
    }
    const isFull = Math.abs(bankGross - basis) <= FULL_SETTLE_EPS || bankGross / basis >= 0.9999
    if (isFull) {
      return safePlCashVat(accrualGross, accrualVat)
    }
    const ratio = Math.min(1, bankGross / basis)
    const plGross = round2(accrualGross * ratio)
    const plVat = accrualVat > 0 ? round2(accrualVat * ratio) : 0
    return safePlCashVat(plGross, plVat)
  }

  // 미연결: 통장 명시 VAT만 (기존과 동일)
  return safePlCashVat(bankGross, params.bankVatAmount)
}
