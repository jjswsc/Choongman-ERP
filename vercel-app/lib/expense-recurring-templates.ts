/** 지출 등록 — 반복 경비 빠른 입력 템플릿 (브라우저 localStorage) + FY2027 시스템 바로가기 */

import { FY2027_EXPENSE_SHORTCUTS } from '@/lib/fy2027-accounting-presets'

export type ExpenseRecurringTemplate = {
  id: string
  label: string
  categoryMain: 'expense' | 'purchase'
  payeeCode?: string
  payeeName?: string
  accountSubjectId?: number | null
  /** 시스템 바로가기: 계정 id는 적용 시 code로 해석 */
  accountSubjectCode?: string
  memo?: string
  amount?: string
  vatAmount?: string
  /** 본사 시드 바로가기 — 삭제 불가 */
  system?: boolean
  activateFromFy2027?: boolean
}

const STORAGE_KEY = 'cm_expense_recurring_templates_v1'
const MAX_USER_TEMPLATES = 12

export function loadUserExpenseRecurringTemplates(): ExpenseRecurringTemplate[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as ExpenseRecurringTemplate[]
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((x) => x && !x.system)
      .slice(0, MAX_USER_TEMPLATES)
  } catch {
    return []
  }
}

/** @deprecated use loadUserExpenseRecurringTemplates + mergeSystem */
export function loadExpenseRecurringTemplates(): ExpenseRecurringTemplate[] {
  return loadUserExpenseRecurringTemplates()
}

export function saveExpenseRecurringTemplates(templates: ExpenseRecurringTemplate[]): void {
  if (typeof window === 'undefined') return
  try {
    const userOnly = templates.filter((x) => !x.system).slice(0, MAX_USER_TEMPLATES)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(userOnly))
  } catch {
    // ignore
  }
}

export function systemExpenseShortcutTemplates(lang: string = 'th'): ExpenseRecurringTemplate[] {
  const pickLabel = (s: (typeof FY2027_EXPENSE_SHORTCUTS)[number]) => {
    if (lang === 'ko') return s.labelKo
    if (lang === 'en') return s.labelEn
    return s.labelTh
  }
  return FY2027_EXPENSE_SHORTCUTS.map((s) => ({
    id: s.id,
    label: pickLabel(s),
    categoryMain: s.categoryMain,
    accountSubjectCode: s.accountSubjectCode,
    memo: s.memoTh,
    system: true,
    activateFromFy2027: s.activateFromFy2027 === true,
  }))
}

export function mergeExpenseRecurringTemplatesForDisplay(
  lang: string = 'th'
): ExpenseRecurringTemplate[] {
  return [...systemExpenseShortcutTemplates(lang), ...loadUserExpenseRecurringTemplates()]
}

export function upsertExpenseRecurringTemplate(
  template: Omit<ExpenseRecurringTemplate, 'id'> & { id?: string }
): ExpenseRecurringTemplate[] {
  if (template.system) return loadUserExpenseRecurringTemplates()
  const list = loadUserExpenseRecurringTemplates()
  const id = template.id || `tpl_${Date.now()}`
  const row: ExpenseRecurringTemplate = { ...template, id, system: false }
  const next = [row, ...list.filter((x) => x.id !== id)].slice(0, MAX_USER_TEMPLATES)
  saveExpenseRecurringTemplates(next)
  return next
}

export function deleteExpenseRecurringTemplate(id: string): ExpenseRecurringTemplate[] {
  if (id.startsWith('sys_')) return loadUserExpenseRecurringTemplates()
  const next = loadUserExpenseRecurringTemplates().filter((x) => x.id !== id)
  saveExpenseRecurringTemplates(next)
  return next
}

export function resolveTemplateAccountSubjectId(
  tpl: ExpenseRecurringTemplate,
  subjects: { id?: number; code?: string }[]
): number | null {
  if (tpl.accountSubjectId != null && Number(tpl.accountSubjectId) > 0) {
    return Number(tpl.accountSubjectId)
  }
  const code = String(tpl.accountSubjectCode || '').trim()
  if (!code) return null
  const hit = subjects.find((s) => String(s.code || '').trim() === code)
  const id = hit?.id != null ? Number(hit.id) : NaN
  return Number.isFinite(id) && id > 0 ? id : null
}
