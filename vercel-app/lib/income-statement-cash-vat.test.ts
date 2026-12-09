import { describe, expect, it } from 'vitest'
import { resolveBankPlCashVat, safePlCashVat } from '@/lib/income-statement-cash-vat'

describe('safePlCashVat', () => {
  it('returns zero for empty amount', () => {
    expect(safePlCashVat(0, 7)).toEqual({ gross: 0, vat: 0, net: 0 })
  })

  it('keeps gross when vat missing or zero', () => {
    expect(safePlCashVat(107, 0)).toEqual({ gross: 107, vat: 0, net: 107 })
    expect(safePlCashVat(107, null)).toEqual({ gross: 107, vat: 0, net: 107 })
  })

  it('subtracts explicit vat only when vat < amount', () => {
    expect(safePlCashVat(107, 7)).toEqual({ gross: 107, vat: 7, net: 100 })
  })

  it('ignores vat >= amount (no inventing net)', () => {
    expect(safePlCashVat(100, 100)).toEqual({ gross: 100, vat: 0, net: 100 })
    expect(safePlCashVat(100, 150)).toEqual({ gross: 100, vat: 0, net: 100 })
  })
})

describe('resolveBankPlCashVat', () => {
  it('uses linked accrual gross and vat (not bank vat) when accrual is linked', () => {
    // 연결 지급예정이 있으면 등록 총액·VAT 우선 (통장에 다른 vat가 있어도)
    expect(
      resolveBankPlCashVat({
        bankAmount: 107,
        bankVatAmount: 5,
        accrualGross: 214,
        accrualVat: 14,
      })
    ).toEqual({ gross: 107, vat: 7, net: 100 })
  })

  it('scales accrual gross and vat for partial bank payment when bank vat empty', () => {
    // Full accrual 107 with vat 7; half paid 53.5 → half gross/vat
    const r = resolveBankPlCashVat({
      bankAmount: 53.5,
      bankVatAmount: 0,
      accrualGross: 107,
      accrualVat: 7,
    })
    expect(r.gross).toBe(53.5)
    expect(r.vat).toBe(3.5)
    expect(r.net).toBe(50)
  })

  it('does not invent vat when accrual has none', () => {
    expect(
      resolveBankPlCashVat({
        bankAmount: 100,
        bankVatAmount: null,
        accrualGross: 100,
        accrualVat: 0,
      })
    ).toEqual({ gross: 100, vat: 0, net: 100 })
  })

  it('uses recorded invoice gross and vat when bank is net of withholding', () => {
    // Fang: PV ยอดรวม 63,735 / VAT 1,407.40 / WHT 후 실이체만 통장에 있음
    const gross = 63735
    const vat = 1407.4
    const wht = 1869.83 // (63735 - 1407.4) * 3% ≈ 1869.83
    const bank = Math.round((gross - wht) * 100) / 100
    const r = resolveBankPlCashVat({
      bankAmount: bank,
      bankVatAmount: null,
      accrualGross: gross,
      accrualVat: vat,
      accrualWht: wht,
    })
    expect(r.gross).toBe(63735)
    expect(r.vat).toBe(1407.4)
    expect(r.net).toBe(62327.6)
  })

  it('scales invoice gross by bank/netPayable for partial pay with WHT', () => {
    // 등록 10,700 / VAT 700 / WHT 300 → 실지급 10,400; 절반 이체 5,200 → 손익 5,350 / VAT 350
    const r = resolveBankPlCashVat({
      bankAmount: 5200,
      bankVatAmount: 0,
      accrualGross: 10700,
      accrualVat: 700,
      accrualWht: 300,
    })
    expect(r).toEqual({ gross: 5350, vat: 350, net: 5000 })
  })

  it('falls back to bank amount and bank vat when no accrual', () => {
    expect(
      resolveBankPlCashVat({
        bankAmount: 107,
        bankVatAmount: 7,
      })
    ).toEqual({ gross: 107, vat: 7, net: 100 })
  })
})
