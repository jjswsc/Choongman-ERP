import { describe, expect, it } from 'vitest'
import {
  DELIVERY_OPS_UNCATEGORIZED,
  deliveryOpsMainCategories,
  deliveryOpsSubcategories,
  filterDeliveryOpsMenusByCategory,
  groupDeliveryOpsMenus,
} from '@/lib/pos-delivery-ops-menu-groups'

const menus = [
  { name: 'Snow', categoryMain: 'Chicken', category: 'SNOW', sortOrder: 2 },
  { name: 'Banban', categoryMain: 'Chicken', category: 'Banban', sortOrder: 1 },
  { name: 'Set A', categoryMain: 'Promotion', category: 'Set', sortOrder: 1 },
  { name: 'Loose', categoryMain: '', category: '', sortOrder: 1 },
]

describe('pos-delivery-ops-menu-groups', () => {
  it('lists main categories and filters by main/sub', () => {
    expect(deliveryOpsMainCategories(menus)).toEqual(['Promotion', 'Chicken', DELIVERY_OPS_UNCATEGORIZED])
    expect(deliveryOpsSubcategories(menus, 'Chicken')).toEqual(['Banban', 'SNOW'])
    expect(filterDeliveryOpsMenusByCategory(menus, 'Chicken', 'SNOW').map((m) => m.name)).toEqual(['Snow'])
  })

  it('groups by category order without changing menu identity', () => {
    const groups = groupDeliveryOpsMenus(menus, {
      'Chicken::SNOW': 1,
      'Chicken::Banban': 2,
      'Promotion::Set': 3,
    })
    expect(groups.map((g) => g.key)).toEqual([
      'Chicken::SNOW',
      'Chicken::Banban',
      'Promotion::Set',
      `${DELIVERY_OPS_UNCATEGORIZED}::${DELIVERY_OPS_UNCATEGORIZED}`,
    ])
    expect(groups[0]?.menus.map((m) => m.name)).toEqual(['Snow'])
  })
})
