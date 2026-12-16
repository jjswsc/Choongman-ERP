import { normalizePromotionSubcategory, orderPosMainCategoryTabs } from '@/lib/pos-promo-constants'

export const DELIVERY_OPS_UNCATEGORIZED = '__uncategorized__'

export type DeliveryOpsMenuLike = {
  categoryMain?: string | null
  category?: string | null
  sortOrder?: number | null
  name?: string | null
}

export function deliveryOpsMenuMainKey(menu: DeliveryOpsMenuLike): string {
  return String(menu.categoryMain || '').trim() || String(menu.category || '').trim() || DELIVERY_OPS_UNCATEGORIZED
}

export function deliveryOpsMenuSubKey(menu: DeliveryOpsMenuLike): string {
  const sub = String(menu.category || '').trim()
  if (!sub) return deliveryOpsMenuMainKey(menu)
  return normalizePromotionSubcategory(sub)
}

export function deliveryOpsMenuGroupKey(menu: DeliveryOpsMenuLike): string {
  return `${deliveryOpsMenuMainKey(menu)}::${deliveryOpsMenuSubKey(menu)}`
}

export function deliveryOpsMainCategories(menus: DeliveryOpsMenuLike[]): string[] {
  const set = new Set<string>()
  for (const menu of menus) set.add(deliveryOpsMenuMainKey(menu))
  const mains = [...set].filter((name) => name !== DELIVERY_OPS_UNCATEGORIZED)
  const ordered = orderPosMainCategoryTabs(mains)
  return set.has(DELIVERY_OPS_UNCATEGORIZED) ? [...ordered, DELIVERY_OPS_UNCATEGORIZED] : ordered
}

export function deliveryOpsSubcategories(menus: DeliveryOpsMenuLike[], main: string): string[] {
  if (!main) return []
  const set = new Set<string>()
  for (const menu of menus) {
    if (deliveryOpsMenuMainKey(menu) !== main) continue
    set.add(deliveryOpsMenuSubKey(menu))
  }
  return [...set].sort((a, b) => a.localeCompare(b))
}

export function filterDeliveryOpsMenusByCategory<T extends DeliveryOpsMenuLike>(
  menus: T[],
  main: string,
  sub: string
): T[] {
  if (!main) return menus
  return menus.filter((menu) => {
    if (deliveryOpsMenuMainKey(menu) !== main) return false
    if (!sub) return true
    return deliveryOpsMenuSubKey(menu) === sub
  })
}

export function groupDeliveryOpsMenus<T extends DeliveryOpsMenuLike>(
  menus: T[],
  categoryOrderMap?: Record<string, number> | null
): Array<{ key: string; main: string; sub: string; menus: T[] }> {
  const buckets = new Map<string, T[]>()
  for (const menu of menus) {
    const key = deliveryOpsMenuGroupKey(menu)
    const list = buckets.get(key)
    if (list) list.push(menu)
    else buckets.set(key, [menu])
  }
  const fallbackRank = new Map<string, number>()
  let i = 1
  for (const key of buckets.keys()) fallbackRank.set(key, i++)
  return [...buckets.entries()]
    .map(([key, groupMenus]) => {
      const [main, sub] = key.split('::')
      const sorted = groupMenus.slice().sort((a, b) => {
        const ao = Number(a.sortOrder ?? 0)
        const bo = Number(b.sortOrder ?? 0)
        if (ao !== bo) return ao - bo
        return String(a.name || '').localeCompare(String(b.name || ''))
      })
      return { key, main: main || DELIVERY_OPS_UNCATEGORIZED, sub: sub || '', menus: sorted }
    })
    .sort((a, b) => {
      const ao = Number(categoryOrderMap?.[a.key] ?? fallbackRank.get(a.key) ?? 9999)
      const bo = Number(categoryOrderMap?.[b.key] ?? fallbackRank.get(b.key) ?? 9999)
      if (ao !== bo) return ao - bo
      if (a.main !== b.main) return a.main.localeCompare(b.main)
      return a.sub.localeCompare(b.sub)
    })
}
