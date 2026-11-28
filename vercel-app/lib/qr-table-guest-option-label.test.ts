import { describe, expect, it } from 'vitest'
import { qrGuestLangs, qrGuestT } from '@/lib/i18n-qr-table-guest'
import { resolveQrGuestLineOption } from '@/lib/qr-table-guest-menu'
import {
  appendQrGuestOptionDelta,
  attachQrGuestOptionGroupNames,
  collectQrGuestNameI18n,
  formatQrGuestOptionDeltaSuffix,
  isRawOptionGroupKey,
  resolveQrGuestOptionGroupDisplayName,
  resolveQrGuestOptionItemLabel,
  resolveQrGuestOptionStepPriceDelta,
  translateQrGuestOptionPickerKey,
} from '@/lib/qr-table-guest-option-label'

const t = (lang: string) => (key: string) => qrGuestT(lang, key)

describe('qr guest option picker i18n', () => {
  it('translates posOptionSkip in every guest language', () => {
    for (const lang of qrGuestLangs()) {
      const label = translateQrGuestOptionPickerKey(t(lang), 'posOptionSkip')
      expect(label, lang).not.toBe('posOptionSkip')
      expect(label, lang).toBe(qrGuestT(lang, 'skipOption'))
    }
    expect(translateQrGuestOptionPickerKey(t('th'), 'posOptionSkip')).toBe('ข้าม')
    expect(translateQrGuestOptionPickerKey(t('en'), 'posOptionSkip')).toBe('Skip')
    expect(translateQrGuestOptionPickerKey(t('ko'), 'posOptionSkip')).toBe('건너뛰기')
  })
})

describe('resolveQrGuestOptionGroupDisplayName', () => {
  it('uses the guest-language name from name_th / translations before the raw key', () => {
    const nameI18n = collectQrGuestNameI18n({
      name: 'meal_option',
      name_th: 'รูปแบบจากข้อมูล',
      name_en: 'Meal from data',
      name_ko: '데이터 구성',
      translations: { ja: 'データ食事' },
    })
    expect(nameI18n.th).toBe('รูปแบบจากข้อมูล')
    expect(nameI18n.ja).toBe('データ食事')
    expect(
      resolveQrGuestOptionGroupDisplayName({
        groupKey: 'meal_option',
        label: 'meal_option',
        groupName: 'meal_option',
        groupNameI18n: nameI18n,
        lang: 'th',
        t: t('th'),
      })
    ).toBe('รูปแบบจากข้อมูล')
    expect(
      resolveQrGuestOptionGroupDisplayName({
        groupKey: 'add',
        label: 'add',
        groupNameI18n: { ko: '추가선택' },
        lang: 'ko',
        t: t('ko'),
      })
    ).toBe('추가선택')
  })

  it('falls back to the guest dictionary, never the raw key', () => {
    expect(
      resolveQrGuestOptionGroupDisplayName({
        groupKey: 'meal_option',
        label: 'meal_option',
        groupName: 'meal_option',
        lang: 'th',
        t: t('th'),
      })
    ).toBe('รูปแบบเมนู')
    expect(
      resolveQrGuestOptionGroupDisplayName({
        groupKey: 'add',
        label: 'add',
        lang: 'th',
        t: t('th'),
      })
    ).toBe('เพิ่มเติม')
    expect(
      resolveQrGuestOptionGroupDisplayName({
        groupKey: 'spicy_level',
        label: 'spicy_level',
        lang: 'en',
        t: t('en'),
      })
    ).toBe('Spicy Level')
    expect(isRawOptionGroupKey('A La Cart', 'meal_option')).toBe(false)
    expect(isRawOptionGroupKey('meal_option', 'meal_option')).toBe(true)
  })

  it('keeps a human label the admin typed', () => {
    expect(
      resolveQrGuestOptionGroupDisplayName({
        groupKey: 'meal_option',
        label: 'Choose your meal',
        lang: 'th',
        t: t('th'),
      })
    ).toBe('Choose your meal')
  })

  it('attaches master names onto selection config by key', () => {
    const rows = attachQrGuestOptionGroupNames([{ key: 'meal_option', label: 'meal_option' }], new Map([
      ['meal_option', { name: 'Meal', nameI18n: { th: 'ชุดอาหาร' } }],
    ]))
    expect(rows[0]?.groupName).toBe('Meal')
    expect(rows[0]?.groupNameI18n?.th).toBe('ชุดอาหาร')
  })
})

describe('resolveQrGuestOptionItemLabel', () => {
  it('uses the localized option name when one is stored', () => {
    expect(
      resolveQrGuestOptionItemLabel({
        name: 'Rice',
        nameI18n: collectQrGuestNameI18n({ name_th: 'ข้าว', name_en: 'Rice', name_ko: '밥' }),
        lang: 'th',
      })
    ).toBe('ข้าว')
    expect(
      resolveQrGuestOptionItemLabel({
        name: 'A La Cart',
        lang: 'th',
      })
    ).toBe('A La Cart')
    expect(resolveQrGuestOptionItemLabel({ name: 'Combo', lang: 'en' })).toBe('Combo')
    expect(resolveQrGuestOptionItemLabel({ name: 'Set', lang: 'ko' })).toBe('Set')
  })
})

describe('option price delta', () => {
  const format = (n: number) => Math.round(n).toLocaleString('en-US')

  it('appends the POS price modifier only when it is not zero', () => {
    expect(formatQrGuestOptionDeltaSuffix(20, format)).toBe('+฿20')
    expect(formatQrGuestOptionDeltaSuffix(0, format)).toBe('')
    expect(formatQrGuestOptionDeltaSuffix(-15, format)).toBe('-฿15')
    expect(appendQrGuestOptionDelta('Rice', 20, format)).toBe('Rice +฿20')
    expect(appendQrGuestOptionDelta('Combo', 0, format)).toBe('Combo')
  })

  it('reads the same hall modifier the order line adds', () => {
    const options = [
      {
        id: 1,
        menuId: 9,
        name: 'Combo',
        optionCode: 'K-1',
        priceModifier: 0,
        optionType: 'substitution' as const,
        sortOrder: 0,
        optionStepValues: { meal_option: 'Combo' },
      },
      {
        id: 2,
        menuId: 9,
        name: 'Set',
        optionCode: 'K-2',
        priceModifier: 15,
        optionType: 'substitution' as const,
        sortOrder: 1,
        optionStepValues: { meal_option: 'Set' },
      },
      {
        id: 3,
        menuId: 9,
        name: 'Rice',
        optionCode: 'K-3',
        priceModifier: 20,
        optionType: 'substitution' as const,
        sortOrder: 2,
        optionStepValues: { add: 'Rice' },
      },
    ]
    expect(
      resolveQrGuestOptionStepPriceDelta({
        options,
        groupKey: 'add',
        stepValue: 'Rice',
        getModifier: (opt) => opt.priceModifier,
      })
    ).toBe(20)
    expect(
      resolveQrGuestOptionStepPriceDelta({
        options,
        groupKey: 'meal_option',
        stepValue: 'Combo',
        getModifier: (opt) => opt.priceModifier,
      })
    ).toBe(0)
    const line = resolveQrGuestLineOption({
      menuId: 9,
      menuName: 'Chicken Breast Katsu',
      menuPrice: 199,
      buffetIncluded: false,
      menuOptions: options,
      optionIds: [2, 3],
    })
    expect(line).toMatchObject({ ok: true, price: 199 + 15 + 20 })
  })
})
