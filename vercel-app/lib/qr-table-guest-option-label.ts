/**
 * QR 손님 옵션 시트: 그룹/항목 표시명과 가격 가감.
 * 관리자 옵션 그룹은 group_key(내부)와 name(표시명)이 따로이고,
 * 언어별 값이 있으면 name_th/name_en/name_ko 또는 name_i18n·translations JSON 을 쓴다.
 */
import { parsePosMenuI18nMap, type PosMenuGuestI18nMap } from '@/lib/pos-menu-guest-i18n'

const GUEST_LANGS = ['th', 'en', 'ko', 'zh', 'ja', 'vi', 'my', 'ru', 'hi', 'ar', 'pt'] as const

/** POS 피커가 넘기는 i18n 키 → QR 손님 사전 키 */
export const QR_GUEST_OPTION_PICKER_KEY_MAP: Record<string, string> = {
  posOptionGroupSize: 'optionGroupSize',
  posOptionGroupPart: 'optionGroupPart',
  posOptionGroupTopping: 'optionGroupTopping',
  posOptionGroupBone: 'optionGroupBone',
  posOptionGroupType: 'optionGroupType',
  posOptionGroupSetMain: 'optionGroupSetMain',
  posOptionGroupSide: 'optionGroupSide',
  posOptionGroupDrink: 'optionGroupDrink',
  posOptionGroupSoup: 'optionGroupSoup',
  posOptionGroupRice: 'optionGroupRice',
  posBarBqPickSizeFirst: 'pickSizeThenSide',
  posOptionDefault: 'optionSBoneless',
  optional: 'optional',
  skip: 'skipOption',
  posOptionSkip: 'posOptionSkip',
  posBack: 'optionBack',
  posBarBqBackToSize: 'backToSize',
  posOptionStepMismatchFallback: 'optionMismatch',
  posAddWithoutOption: 'addWithoutOption',
}

/** 내부 그룹 키 → 손님 사전. 저장된 표시명이 없을 때만 사용 */
const GROUP_DICT_KEY: Record<string, string> = {
  size: 'optionGroupSize',
  part: 'optionGroupPart',
  topping: 'optionGroupTopping',
  bone: 'optionGroupBone',
  type: 'optionGroupType',
  set_main: 'optionGroupSetMain',
  setmain: 'optionGroupSetMain',
  side: 'optionGroupSide',
  sidedish: 'optionGroupSide',
  side_dish: 'optionGroupSide',
  drink: 'optionGroupDrink',
  soup: 'optionGroupSoup',
  rice: 'optionGroupRice',
  meal_option: 'optionGroupMeal',
  meal_options: 'optionGroupMeal',
  mealoption: 'optionGroupMeal',
  add: 'optionGroupAdd',
  addon: 'optionGroupAdd',
  add_on: 'optionGroupAdd',
  adds: 'optionGroupAdd',
}

export function normalizeQrGuestOptionKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_')
}

/**
 * 내부 키(meal_option, add)인지.
 * 사람이 읽도록 적은 문구(Rice, เพิ่มเติม, Meal Option)는 키가 아니다.
 */
export function isRawOptionGroupKey(text: string, groupKey?: string): boolean {
  const value = String(text ?? '').trim()
  if (!value) return true
  // 공백이 있는 문장(Meal option, A La Cart)은 표시명이다.
  const identifier = /^[A-Za-z0-9]+([_-][A-Za-z0-9]+)*$/.test(value)
  if (!identifier) return false
  const v = normalizeQrGuestOptionKey(value)
  if (groupKey) {
    const k = normalizeQrGuestOptionKey(groupKey)
    if (v === k) return true
    const stem = (s: string) => s.replace(/_?options?$/, '').replace(/_?s$/, '')
    if (stem(v) && stem(v) === stem(k)) return true
  }
  return /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(value)
}

export function humanizeOptionGroupKey(key: string): string {
  const words = String(key || '')
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!words) return ''
  return words
    .split(' ')
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ')
}

/** DB 행·API 객체의 언어별 이름. 컬럼이 없으면 JSON 만, 둘 다 없으면 빈 맵. */
export function collectQrGuestNameI18n(raw: unknown): PosMenuGuestI18nMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return parsePosMenuI18nMap(raw)
  const rec = raw as Record<string, unknown>
  const out: PosMenuGuestI18nMap = {
    ...parsePosMenuI18nMap(rec.translations ?? rec.translation),
    ...parsePosMenuI18nMap(rec.name_i18n ?? rec.nameI18n),
  }
  for (const lang of GUEST_LANGS) {
    const camel = `name${lang.charAt(0).toUpperCase()}${lang.slice(1)}`
    const text = String(rec[`name_${lang}`] ?? rec[camel] ?? '').trim()
    if (text) out[lang] = text
  }
  return out
}

function guestLangCode(lang: string): string {
  return String(lang || 'th').trim().toLowerCase().slice(0, 2)
}

function nameForGuestLang(
  map: PosMenuGuestI18nMap | null | undefined,
  lang: string,
  groupKey?: string
): string {
  if (!map) return ''
  const text = String(map[guestLangCode(lang)] || '').trim()
  if (text && !isRawOptionGroupKey(text, groupKey)) return text
  return ''
}

function nameInAnotherLang(
  map: PosMenuGuestI18nMap | null | undefined,
  lang: string,
  groupKey?: string
): string {
  if (!map) return ''
  const current = guestLangCode(lang)
  for (const code of ['en', 'th', 'ko', ...GUEST_LANGS]) {
    if (code === current) continue
    const text = String(map[code] || '').trim()
    if (text && !isRawOptionGroupKey(text, groupKey)) return text
  }
  return ''
}

export function translateQrGuestOptionPickerKey(t: (key: string) => string, key: string): string {
  const mapped = QR_GUEST_OPTION_PICKER_KEY_MAP[key]
  const lookedUp = String(t(mapped || key) || '').trim()
  if (lookedUp && lookedUp !== (mapped || key) && lookedUp !== key) return lookedUp
  if (mapped && mapped !== key) {
    const viaKey = String(t(key) || '').trim()
    if (viaKey && viaKey !== key) return viaKey
    const viaSkip = key === 'posOptionSkip' ? String(t('skipOption') || '').trim() : ''
    if (viaSkip && viaSkip !== 'skipOption') return viaSkip
  }
  return lookedUp || key
}

export function resolveQrGuestOptionGroupDisplayName(input: {
  groupKey: string
  label?: string | null
  groupName?: string | null
  groupNameI18n?: PosMenuGuestI18nMap | null
  lang: string
  t: (key: string) => string
}): string {
  const groupKey = String(input.groupKey || '').trim()
  const localized = nameForGuestLang(input.groupNameI18n, input.lang, groupKey)
  if (localized) return localized
  const label = String(input.label || '').trim()
  if (label && !isRawOptionGroupKey(label, groupKey)) return label
  const groupName = String(input.groupName || '').trim()
  if (groupName && !isRawOptionGroupKey(groupName, groupKey)) return groupName
  const dictKey = GROUP_DICT_KEY[normalizeQrGuestOptionKey(groupKey)]
  if (dictKey) {
    const translated = String(input.t(dictKey) || '').trim()
    if (translated && translated !== dictKey && !isRawOptionGroupKey(translated, groupKey)) return translated
  }
  const otherLang = nameInAnotherLang(input.groupNameI18n, input.lang, groupKey)
  if (otherLang) return otherLang
  const human = humanizeOptionGroupKey(groupKey)
  if (human) return human
  return groupKey
}

export function resolveQrGuestOptionSelectionConfig<
  T extends {
    key: string
    label?: string
    groupName?: string
    groupNameI18n?: PosMenuGuestI18nMap
  },
>(rows: T[] | null | undefined, lang: string, t: (key: string) => string): T[] {
  return (rows || []).map((row) => ({
    ...row,
    label: resolveQrGuestOptionGroupDisplayName({
      groupKey: row.key,
      label: row.label,
      groupName: row.groupName,
      groupNameI18n: row.groupNameI18n,
      lang,
      t,
    }),
  }))
}

export function resolveQrGuestOptionItemLabel(input: {
  name?: string | null
  stepValue?: string | null
  nameI18n?: PosMenuGuestI18nMap | null
  lang: string
}): string {
  const name = String(input.name || '').trim()
  const step = String(input.stepValue || '').trim()
  const localized = nameForGuestLang(input.nameI18n, input.lang)
  if (localized) return localized
  if (name && !isRawOptionGroupKey(name)) return name
  if (step && !isRawOptionGroupKey(step)) return step
  const otherLang = nameInAnotherLang(input.nameI18n, input.lang)
  if (otherLang) return otherLang
  return humanizeOptionGroupKey(name || step) || name || step
}

type PricedOption = {
  name?: string
  optionType?: string
  optionStepValues?: Record<string, string> | null
  sortOrder?: number
}

function filledStepCount(opt: PricedOption): number {
  return Object.entries(opt.optionStepValues || {}).filter(([, value]) => String(value ?? '').trim()).length
}

/**
 * 이 단계 선택지의 가격 가감.
 * POS 와 같이 priceModifier(홀)를 쓴다. 한 그룹만 가진 행을 우선하고, 0 이면 버튼에 붙이지 않는다.
 */
export function resolveQrGuestOptionStepPriceDelta<T extends PricedOption>(params: {
  options: T[]
  groupKey: string
  stepValue: string
  getModifier: (option: T) => number
}): number {
  const groupKey = String(params.groupKey || '').trim()
  const wanted = String(params.stepValue || '').trim().toLowerCase()
  if (!groupKey || !wanted) return 0
  const matches = params.options.filter((opt) => {
    if (opt.optionType === 'additive') return false
    const step = String(opt.optionStepValues?.[groupKey] ?? '').trim().toLowerCase()
    return step === wanted
  })
  if (!matches.length) return 0
  const bestCount = Math.min(...matches.map(filledStepCount))
  const tight = matches.filter((opt) => filledStepCount(opt) === bestCount)
  const named = tight.filter((opt) => String(opt.name || '').trim().toLowerCase() === wanted)
  const pool = (named.length ? named : tight).slice().sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))
  const chosen = pool[0]
  if (!chosen) return 0
  const delta = Number(params.getModifier(chosen))
  return Number.isFinite(delta) ? delta : 0
}

/** 0 이면 빈 문자열. 예: 20 → "+฿20" */
export function formatQrGuestOptionDeltaSuffix(delta: number, formatAmount: (n: number) => string): string {
  if (!Number.isFinite(delta)) return ''
  const rounded = Math.round(delta)
  if (rounded === 0) return ''
  const sign = rounded > 0 ? '+' : '-'
  return `${sign}฿${formatAmount(Math.abs(rounded))}`
}

export function appendQrGuestOptionDelta(label: string, delta: number, formatAmount: (n: number) => string): string {
  const suffix = formatQrGuestOptionDeltaSuffix(delta, formatAmount)
  const base = String(label || '').trim()
  return suffix ? `${base} ${suffix}` : base
}

export function attachQrGuestOptionGroupNames<T extends { key: string }>(
  rows: T[],
  groupsByKey: ReadonlyMap<string, { name?: string; nameI18n?: PosMenuGuestI18nMap }>
): Array<T & { groupName?: string; groupNameI18n?: PosMenuGuestI18nMap }> {
  return rows.map((row) => {
    const found = groupsByKey.get(normalizeQrGuestOptionKey(String((row as { key?: string }).key || '')))
    if (!found) return row
    const groupName = String(found.name || '').trim()
    const groupNameI18n = found.nameI18n && Object.keys(found.nameI18n).length ? found.nameI18n : undefined
    return {
      ...row,
      ...(groupName ? { groupName } : {}),
      ...(groupNameI18n ? { groupNameI18n } : {}),
    }
  })
}
