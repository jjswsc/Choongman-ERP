/** @vitest-environment jsdom */
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PosMenu, PosMenuOption } from '@/lib/api-client'
import { qrGuestT } from '@/lib/i18n-qr-table-guest'
import { resolveQrGuestLineOption } from '@/lib/qr-table-guest-menu'
import { QrTableGuestOptionSheet, type QrGuestOptionPick } from '@/components/qr-table/qr-table-guest-option-sheet'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const menu = {
  id: '10',
  code: 'K010',
  name: 'Chicken Breast Katsu',
  category: 'Katsu',
  categoryMain: 'Kitchen',
  price: 199,
  imageUrl: '',
  vatIncluded: true,
  isActive: true,
  sortOrder: 0,
  optionSelectionGroups: ['meal_option', 'add'],
  optionSelectionConfig: [
    { key: 'meal_option', label: 'meal_option', required: true, audience: 'all' as const },
    { key: 'add', label: 'add', required: false, audience: 'all' as const },
  ],
} as PosMenu

const options = [
  {
    id: '1',
    menuId: '10',
    name: 'Combo',
    priceModifier: 0,
    sortOrder: 0,
    optionType: 'substitution',
    optionStepValues: { meal_option: 'Combo' },
    sellHall: true,
  },
  {
    id: '2',
    menuId: '10',
    name: 'Set',
    priceModifier: 0,
    sortOrder: 1,
    optionType: 'substitution',
    optionStepValues: { meal_option: 'Set' },
    sellHall: true,
  },
  {
    id: '3',
    menuId: '10',
    name: 'A La Cart',
    priceModifier: 0,
    sortOrder: 2,
    optionType: 'substitution',
    optionStepValues: { meal_option: 'A La Cart' },
    sellHall: true,
  },
  {
    id: '4',
    menuId: '10',
    name: 'Rice',
    nameI18n: { th: 'ข้าว' },
    priceModifier: 20,
    sortOrder: 3,
    optionType: 'substitution',
    optionStepValues: { add: 'Rice' },
    sellHall: true,
  },
] as PosMenuOption[]

describe('QR guest option sheet in Thai', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('shows translated skip, group names, localized labels, and absolute prices without +delta', () => {
    let picked: QrGuestOptionPick | null = null
    act(() => {
      root.render(
        React.createElement(QrTableGuestOptionSheet, {
          open: true,
          menu,
          options,
          flavorMenus: [],
          buffetIncluded: false,
          storeCode: 'silom',
          lang: 'th',
          t: (key: string) => qrGuestT('th', key),
          onClose: () => {},
          onPick: (pick: QrGuestOptionPick) => {
            picked = pick
          },
        })
      )
    })

    const text = container.textContent || ''
    expect(text).toContain('เลือกตัวเลือก')
    expect(text).toContain('ปิด')
    expect(text).toContain('รูปแบบเมนู')
    expect(text).not.toContain('meal_option')
    expect(text).toContain('Combo')
    expect(text).toContain('A La Cart')
    expect(text).toContain('Set')
    expect(text).toContain('199 ฿')
    expect(text).not.toContain('Combo +')
    expect(text).not.toContain('+฿')
    expect(text).not.toContain('posOptionSkip')

    const comboBtn = Array.from(container.querySelectorAll('button')).find((el) =>
      el.textContent?.includes('Combo')
    )
    if (!comboBtn) throw new Error('missing Combo button')
    act(() => {
      comboBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })

    const next = container.textContent || ''
    expect(next).toContain('เพิ่มเติม')
    expect(next).toContain('ไม่บังคับ')
    expect(next).not.toMatch(/\badd\b/)
    expect(next).toContain('ข้าว')
    expect(next).toContain('219 ฿')
    expect(next).not.toContain('+฿20')
    expect(next).toContain('ข้าม')
    expect(next).not.toContain('posOptionSkip')

    const riceBtn = Array.from(container.querySelectorAll('button')).find((el) =>
      el.textContent?.includes('ข้าว')
    )
    if (!riceBtn) throw new Error('missing Rice button')
    act(() => {
      riceBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    expect(picked).toBeTruthy()
    const pick = picked as QrGuestOptionPick | null
    expect(pick?.optionIds).toEqual([1, 4])
    const line = resolveQrGuestLineOption({
      menuId: 10,
      menuName: 'Chicken Breast Katsu',
      menuPrice: 199,
      buffetIncluded: false,
      menuOptions: options.map((opt) => ({
        id: Number(opt.id),
        menuId: Number(opt.menuId),
        name: opt.name,
        optionCode: '',
        priceModifier: opt.priceModifier,
        optionType: 'substitution' as const,
        sortOrder: opt.sortOrder,
        optionStepValues: opt.optionStepValues,
      })),
      optionIds: pick?.optionIds,
    })
    expect(line).toMatchObject({ ok: true, price: 219 })
  })
})
