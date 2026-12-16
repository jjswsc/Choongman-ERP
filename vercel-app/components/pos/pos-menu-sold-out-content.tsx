'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { CircleOff, Loader2, RefreshCw, Search } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import {
  getPosGrabMenuSoldOut,
  getPosMenus,
  getPosOptionStepSoldOut,
  updatePosBanbanFlavorSoldOut,
  updatePosGrabMenuSoldOut,
  updatePosOptionStepSoldOut,
  type PosGrabMenuSoldOutItem,
  type PosMenu,
  type PosOptionStepSoldOutItem,
} from '@/lib/api-client/pos-menus'
import { updatePosMenuSoldOut } from '@/lib/api-client/sauces'
import { bangkokTodayYmd } from '@/lib/bangkok-date'
import { appAlert, appConfirm } from '@/lib/app-message'
import { useLang } from '@/lib/lang-context'
import { useT } from '@/lib/i18n'
import { localizeApiMessage } from '@/lib/translate-api-message'

import { isPosMenuSoldOut, type PosMenuSoldOutScope } from '@/lib/pos-menu-sold-out'
import { listBanbanFlavorMenusForSoldOutManage } from '@/lib/pos-banban-utils'
import { canAccessPosOrder, isOfficeRole, isOfficeStore } from '@/lib/permissions'
import { useStoreList } from '@/lib/use-store-list'
import { filterMenusMatchingMainAndSubcategory } from '@/lib/pos-menu-categories'
import {
  orderPosMainCategoryTabs,
  uniqueSubcategoriesForMainMenu,
} from '@/lib/pos-promo-constants'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PosManageNavButtons } from '@/components/pos/pos-manage-nav-buttons'
import { cn } from '@/lib/utils'

type FilterMode = 'all' | 'selling' | 'storeOff' | 'allOff'
/** selling = 판매, store = หน้าร้าน만 중지(배달 판매), all = 전 채널 중지 */
type MenuSaleState = 'selling' | PosMenuSoldOutScope
type MainTab = 'menus' | 'flavors' | 'parts'

const UNCATEGORIZED = '__uncategorized__'

function menuSaleState(menu: PosMenu): MenuSaleState {
  if (!isPosMenuSoldOut(menu.soldOutDate)) return 'selling'
  return menu.soldOutScope === 'store' ? 'store' : 'all'
}

/** Banban 피커 전용 품절 상태 (단품 soldOutDate 와 분리) */
function banbanFlavorSaleState(menu: PosMenu): MenuSaleState {
  if (!isPosMenuSoldOut(menu.banbanFlavorSoldOutDate)) return 'selling'
  return menu.banbanFlavorSoldOutScope === 'store' ? 'store' : 'all'
}

function menuMainKey(menu: PosMenu): string {
  return String(menu.categoryMain || '').trim() || String(menu.category || '').trim() || UNCATEGORIZED
}

function menuSubKey(menu: PosMenu): string {
  return String(menu.category || '').trim() || menuMainKey(menu)
}

function menuMatchesCategory(menu: PosMenu, main: string, sub: string): boolean {
  if (!main) return true
  const menuMain = menuMainKey(menu)
  if (menuMain !== main) return false
  if (!sub) return true
  if (String(menu.categoryMain || '').trim()) {
    return filterMenusMatchingMainAndSubcategory([menu], main, sub).length > 0
  }
  return menuSubKey(menu) === sub
}

function partLabel(stepValue: string, t: (k: string) => string): string {
  const v = String(stepValue || '').trim()
  const key =
    v === 'Boneless'
      ? 'posOptionPartBoneless'
      : v === 'Wing'
        ? 'posOptionPartWing'
        : v === 'Drumette' || v === 'Drumstick'
          ? 'posOptionPartDrumstick'
          : ''
  if (key) {
    const label = t(key)
    if (label && label !== key) return label
  }
  return v
}

function categoryLabel(key: string, t: (k: string) => string): string {
  if (key === UNCATEGORIZED) return t('posMenuSoldOutUncategorized') || '미분류'
  return key
}

/** POS 매장용 품절 토글 — sold_out_date 있으면 수동 해제 전까지 유지 (QR·터미널 공통) */
export function PosMenuSoldOutContent() {
  const { auth, initialized } = useAuth()
  const router = useRouter()
  const { lang } = useLang()
  const t = useT(lang)
  const canPickStore = isOfficeRole(auth?.role || '') || isOfficeStore(auth?.store || '')
  const { posStores, formatStoreLabel } = useStoreList()
  const pickableStores = React.useMemo(
    () => posStores.filter((code) => !isOfficeStore(code)),
    [posStores]
  )
  const [pickedStore, setPickedStore] = React.useState('')
  const storeCode = canPickStore
    ? String(pickedStore || '').trim()
    : String(auth?.store || '').trim()

  React.useEffect(() => {
    if (!canPickStore) return
    if (pickedStore && pickableStores.includes(pickedStore)) return
    if (pickableStores[0]) setPickedStore(pickableStores[0])
  }, [canPickStore, pickedStore, pickableStores])

  const [mainTab, setMainTab] = React.useState<MainTab>('menus')
  const [menus, setMenus] = React.useState<PosMenu[]>([])
  const [parts, setParts] = React.useState<PosOptionStepSoldOutItem[]>([])
  const [grabConnected, setGrabConnected] = React.useState(false)
  const [grabByMenuId, setGrabByMenuId] = React.useState<Record<string, PosGrabMenuSoldOutItem>>({})
  const [loading, setLoading] = React.useState(true)
  const [togglingId, setTogglingId] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [filter, setFilter] = React.useState<FilterMode>('all')
  const [selectedMain, setSelectedMain] = React.useState('')
  const [selectedSub, setSelectedSub] = React.useState('')
  const [grabNote, setGrabNote] = React.useState('')
  const [grabNoteTone, setGrabNoteTone] = React.useState<'ok' | 'fail'>('ok')
  const todayStr = bangkokTodayYmd()

  const loadMenus = React.useCallback(async () => {
    if (!storeCode) {
      setMenus([])
      return
    }
    const list = await getPosMenus({
      fresh: true,
      storeCode,
      strictStoreScope: true,
    })
    setMenus((Array.isArray(list) ? list : []).filter((m) => m.isActive !== false))
  }, [storeCode])

  const loadGrab = React.useCallback(async () => {
    if (!storeCode) {
      setGrabConnected(false)
      setGrabByMenuId({})
      return
    }
    try {
      const res = await getPosGrabMenuSoldOut({ storeCode })
      if (!res.success) {
        setGrabConnected(false)
        setGrabByMenuId({})
        return
      }
      setGrabConnected(res.grabConnected === true)
      const next: Record<string, PosGrabMenuSoldOutItem> = {}
      for (const item of res.items || []) {
        if (item.menuId) next[String(item.menuId)] = item
      }
      setGrabByMenuId(next)
    } catch {
      setGrabConnected(false)
      setGrabByMenuId({})
    }
  }, [storeCode])

  const loadParts = React.useCallback(async () => {
    if (!storeCode) {
      setParts([])
      return
    }
    const res = await getPosOptionStepSoldOut({ storeCode })
    if (!res.success) {
      throw new Error(res.message || t('msg_save_fail_detail') || 'load failed')
    }
    setParts(Array.isArray(res.items) ? res.items : [])
  }, [storeCode, t])

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      if (mainTab === 'parts') {
        await loadParts()
      } else {
        await Promise.all([loadMenus(), loadGrab()])
      }
    } catch (e) {
      await appAlert(String(e))
      if (mainTab === 'parts') setParts([])
      else setMenus([])
    } finally {
      setLoading(false)
    }
  }, [mainTab, loadMenus, loadGrab, loadParts])

  React.useEffect(() => {
    if (!initialized) return
    if (!canAccessPosOrder(auth?.role || '')) {
      router.replace('/pos')
      return
    }
    void load()
  }, [initialized, auth?.role, router, load])

  const flavorMenus = React.useMemo(
    () => listBanbanFlavorMenusForSoldOutManage(menus, todayStr),
    [menus, todayStr]
  )

  const categorySource = mainTab === 'flavors' ? flavorMenus : menus

  const mainCategories = React.useMemo(() => {
    const set = new Set<string>()
    for (const menu of categorySource) set.add(menuMainKey(menu))
    return orderPosMainCategoryTabs([...set].filter((name) => name !== UNCATEGORIZED)).concat(
      set.has(UNCATEGORIZED) ? [UNCATEGORIZED] : []
    )
  }, [categorySource])

  const subCategories = React.useMemo(() => {
    if (!selectedMain) return [] as string[]
    const subs = categorySource
      .filter((menu) => menuMainKey(menu) === selectedMain)
      .map((menu) => menuSubKey(menu))
    return uniqueSubcategoriesForMainMenu(selectedMain, subs)
  }, [categorySource, selectedMain])

  React.useEffect(() => {
    if (!selectedMain) {
      if (selectedSub) setSelectedSub('')
      return
    }
    if (selectedSub && !subCategories.includes(selectedSub)) setSelectedSub('')
  }, [selectedMain, selectedSub, subCategories])

  const filterMenusByMode = React.useCallback(
    (list: PosMenu[], stateOf: (m: PosMenu) => MenuSaleState) => {
      const q = search.trim().toLowerCase()
      const rank: Record<MenuSaleState, number> = { all: 0, store: 1, selling: 2 }
      return list
        .filter((m) => menuMatchesCategory(m, selectedMain, selectedSub))
        .filter((m) => {
          const state = stateOf(m)
          if (filter === 'selling' && state !== 'selling') return false
          if (filter === 'storeOff' && state !== 'store') return false
          if (filter === 'allOff' && state !== 'all') return false
          if (!q) return true
          return (
            m.name.toLowerCase().includes(q) ||
            m.code.toLowerCase().includes(q) ||
            String(m.category || '')
              .toLowerCase()
              .includes(q) ||
            String(m.categoryMain || '')
              .toLowerCase()
              .includes(q)
          )
        })
        .sort((a, b) => {
          const diff = rank[stateOf(a)] - rank[stateOf(b)]
          if (diff !== 0) return diff
          return (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name)
        })
    },
    [search, filter, selectedMain, selectedSub]
  )

  const filtered = React.useMemo(
    () => filterMenusByMode(menus, menuSaleState),
    [filterMenusByMode, menus]
  )
  const filteredFlavors = React.useMemo(
    () => filterMenusByMode(flavorMenus, banbanFlavorSaleState),
    [filterMenusByMode, flavorMenus]
  )
  const visibleMenus = mainTab === 'flavors' ? filteredFlavors : filtered
  const menuGroups = React.useMemo(() => {
    if (selectedMain) return [{ key: '', menus: visibleMenus }]
    const buckets = new Map<string, PosMenu[]>()
    for (const menu of visibleMenus) {
      const key = menuMainKey(menu)
      const list = buckets.get(key)
      if (list) list.push(menu)
      else buckets.set(key, [menu])
    }
    return mainCategories
      .filter((key) => (buckets.get(key) || []).length > 0)
      .map((key) => ({ key, menus: buckets.get(key) || [] }))
  }, [selectedMain, visibleMenus, mainCategories])

  const categoryMenus = React.useMemo(() => {
    const source = mainTab === 'flavors' ? flavorMenus : menus
    const q = search.trim().toLowerCase()
    return source.filter((m) => {
      if (!menuMatchesCategory(m, selectedMain, selectedSub)) return false
      if (!q) return true
      return (
        m.name.toLowerCase().includes(q) ||
        m.code.toLowerCase().includes(q) ||
        String(m.category || '')
          .toLowerCase()
          .includes(q)
      )
    })
  }, [mainTab, flavorMenus, menus, selectedMain, selectedSub, search])

  const filteredParts = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return parts
      .filter((p) => {
        if (!q) return true
        const label = partLabel(p.stepValue, t).toLowerCase()
        return label.includes(q) || p.stepValue.toLowerCase().includes(q)
      })
      .sort((a, b) => {
        if (a.soldOut !== b.soldOut) return a.soldOut ? -1 : 1
        return a.stepValue.localeCompare(b.stepValue)
      })
  }, [parts, search, t])

  const counts = React.useMemo(() => {
    const source = (mainTab === 'flavors' ? flavorMenus : menus).filter((m) =>
      menuMatchesCategory(m, selectedMain, selectedSub)
    )
    const stateOf = mainTab === 'flavors' ? banbanFlavorSaleState : menuSaleState
    let store = 0
    let all = 0
    for (const m of source) {
      const state = stateOf(m)
      if (state === 'store') store += 1
      else if (state === 'all') all += 1
    }
    return { store, all }
  }, [menus, flavorMenus, mainTab, selectedMain, selectedSub])

  const flavorSoldOutCount = React.useMemo(
    () => flavorMenus.filter((m) => isPosMenuSoldOut(m.banbanFlavorSoldOutDate)).length,
    [flavorMenus]
  )

  const partSoldOutCount = React.useMemo(
    () => parts.filter((p) => p.soldOut).length,
    [parts]
  )

  const grabRow = (menuId: string): PosGrabMenuSoldOutItem | undefined => grabByMenuId[menuId]

  const grabIsOn = (menu: PosMenu): boolean => {
    const row = grabRow(menu.id)
    if (row?.enabled === false) return false
    if (row?.soldOut) return false
    if (row && row.available === false) return false
    return true
  }

  const noteGrabSync = (
    grabSync?: { skipped?: boolean; updated?: number; failed?: number } | null,
    requested?: boolean
  ) => {
    if (!requested) {
      setGrabNote('')
      return
    }
    const failed = Number(grabSync?.failed || 0)
    if (failed > 0) {
      setGrabNoteTone('fail')
      setGrabNote(
        t('posMenuSoldOutGrabSyncFail') ||
          'POS에는 저장됐지만 Grab 반영에 실패했습니다. 잠시 후 다시 눌러 주세요.'
      )
      return
    }
    setGrabNoteTone('ok')
    setGrabNote(
      t('posMenuSoldOutGrabSyncOk') || 'Grab 메뉴 상태를 반영했습니다. 손님 앱까지 잠시 걸릴 수 있습니다.'
    )
  }

  const handleSetState = async (menu: PosMenu, next: MenuSaleState) => {
    if (menuSaleState(menu) === next) return
    const nextSoldOut = next !== 'selling'
    setTogglingId(menu.id)
    try {
      const res = await updatePosMenuSoldOut({
        id: menu.id,
        soldOut: nextSoldOut,
        storeCode: storeCode || null,
        soldOutScope: nextSoldOut ? next : undefined,
        posScope: true,
      })
      if (!res.success) {
        await appAlert(localizeApiMessage(res.message, t, t('msg_save_fail_detail'), lang))
        return
      }
      const nextDate =
        res.soldOutDate != null
          ? String(res.soldOutDate).slice(0, 10)
          : nextSoldOut
            ? todayStr
            : null
      const nextScope: PosMenuSoldOutScope | null = nextDate
        ? res.soldOutScope ?? (next === 'store' ? 'store' : 'all')
        : null
      setMenus((prev) =>
        prev.map((m) =>
          m.id === menu.id ? { ...m, soldOutDate: nextDate, soldOutScope: nextScope } : m
        )
      )
      noteGrabSync(res.grabSync, grabConnected && res.grabSyncRequested)
      if (grabConnected && res.grabSyncRequested && Number(res.grabSync?.failed || 0) > 0) {
        await appAlert(
          t('posMenuSoldOutGrabSyncFail') ||
            'POS에는 저장됐지만 Grab 반영에 실패했습니다. 잠시 후 다시 눌러 주세요.'
        )
      }
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setTogglingId(null)
    }
  }

  const handleGrabSetSoldOut = async (menu: PosMenu, soldOut: boolean) => {
    if (!storeCode || !grabConnected) return
    if (menuSaleState(menu) === 'all' && !soldOut) {
      await appAlert(
        t('posMenuSoldOutGrabBlockedByAll') ||
          '전체 중지를 먼저 판매 또는 매장만 중지로 바꾸면 Grab을 열 수 있습니다.'
      )
      return
    }
    const row = grabRow(menu.id)
    if (row?.enabled === false) {
      await appAlert(
        t('posMenuSoldOutGrabDisabledByHq') || '배달 운영에서 이 메뉴가 꺼져 있습니다.'
      )
      return
    }
    if (Boolean(row?.soldOut) === soldOut && grabIsOn(menu) === !soldOut) return
    setTogglingId(`grab:${menu.id}`)
    try {
      const res = await updatePosGrabMenuSoldOut({
        storeCode,
        menuId: menu.id,
        soldOut,
      })
      if (!res.success) {
        await appAlert(localizeApiMessage(res.message, t, t('msg_save_fail_detail'), lang))
        return
      }
      setGrabByMenuId((prev) => ({
        ...prev,
        [menu.id]: {
          menuId: menu.id,
          soldOut,
          enabled: prev[menu.id]?.enabled !== false,
          available: !soldOut && menuSaleState(menu) !== 'all',
        },
      }))
      noteGrabSync(res.grabSync, res.grabSyncRequested !== false)
      if (Number(res.grabSync?.failed || 0) > 0) {
        await appAlert(
          t('posMenuSoldOutGrabSyncFail') ||
            'POS에는 저장됐지만 Grab 반영에 실패했습니다. 잠시 후 다시 눌러 주세요.'
        )
      }
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setTogglingId(null)
    }
  }

  const applyCategorySaleState = async (next: MenuSaleState) => {
    if (!selectedMain || categoryMenus.length === 0) return
    const catName = categoryLabel(selectedSub || selectedMain, t)
    const action =
      next === 'selling'
        ? t('posAvailable') || '판매'
        : next === 'store'
          ? t('posMenuSoldOutScopeStore') || '매장만 중지'
          : t('posMenuSoldOutScopeAll') || '전체 중지'
    const ok = await appConfirm(
      (t('posMenuSoldOutCatConfirm') || '{cat} 메뉴 {n}개를 {action}할까요?')
        .replace('{cat}', catName)
        .replace('{n}', String(categoryMenus.length))
        .replace('{action}', action)
    )
    if (!ok) return
    setTogglingId('bulk:menus')
    try {
      if (mainTab === 'flavors') {
        for (const menu of categoryMenus) {
          if (banbanFlavorSaleState(menu) === next) continue
          const res = await updatePosBanbanFlavorSoldOut({
            storeCode,
            flavorMenuId: menu.id,
            soldOut: next !== 'selling',
            soldOutScope: next !== 'selling' ? next : undefined,
          })
          if (!res.success) {
            await appAlert(localizeApiMessage(res.message, t, t('msg_save_fail_detail'), lang))
            return
          }
        }
        await loadMenus()
        return
      }
      const res = await updatePosMenuSoldOut({
        ids: categoryMenus.map((m) => m.id),
        soldOut: next !== 'selling',
        storeCode: storeCode || null,
        soldOutScope: next !== 'selling' ? next : undefined,
        posScope: true,
      })
      if (!res.success) {
        await appAlert(localizeApiMessage(res.message, t, t('msg_save_fail_detail'), lang))
        return
      }
      const nextDate =
        res.soldOutDate != null
          ? String(res.soldOutDate).slice(0, 10)
          : next !== 'selling'
            ? todayStr
            : null
      const nextScope: PosMenuSoldOutScope | null = nextDate
        ? res.soldOutScope ?? (next === 'store' ? 'store' : 'all')
        : null
      const idSet = new Set(categoryMenus.map((m) => m.id))
      setMenus((prev) =>
        prev.map((m) =>
          idSet.has(m.id) ? { ...m, soldOutDate: nextDate, soldOutScope: nextScope } : m
        )
      )
      noteGrabSync(res.grabSync, grabConnected && res.grabSyncRequested)
      if (grabConnected && res.grabSyncRequested && Number(res.grabSync?.failed || 0) > 0) {
        await appAlert(
          t('posMenuSoldOutGrabSyncFail') ||
            'POS에는 저장됐지만 Grab 반영에 실패했습니다. 잠시 후 다시 눌러 주세요.'
        )
      }
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setTogglingId(null)
    }
  }

  const applyCategoryGrab = async (soldOut: boolean) => {
    if (!storeCode || !grabConnected || !selectedMain || categoryMenus.length === 0) return
    const targets = categoryMenus.filter((menu) => menuSaleState(menu) !== 'all' || soldOut)
    if (targets.length === 0) {
      await appAlert(
        t('posMenuSoldOutGrabBlockedByAll') ||
          '전체 중지를 먼저 판매 또는 매장만 중지로 바꾸면 Grab을 열 수 있습니다.'
      )
      return
    }
    const catName = categoryLabel(selectedSub || selectedMain, t)
    const action = soldOut
      ? t('posMenuSoldOutGrabOff') || 'Grab 중지'
      : t('posMenuSoldOutGrabOn') || 'Grab 판매'
    const ok = await appConfirm(
      (t('posMenuSoldOutCatConfirm') || '{cat} 메뉴 {n}개를 {action}할까요?')
        .replace('{cat}', catName)
        .replace('{n}', String(targets.length))
        .replace('{action}', action)
    )
    if (!ok) return
    setTogglingId('bulk:grab')
    try {
      const res = await updatePosGrabMenuSoldOut({
        storeCode,
        menuIds: targets.map((m) => m.id),
        soldOut,
      })
      if (!res.success) {
        await appAlert(localizeApiMessage(res.message, t, t('msg_save_fail_detail'), lang))
        return
      }
      setGrabByMenuId((prev) => {
        const next = { ...prev }
        for (const menu of targets) {
          next[menu.id] = {
            menuId: menu.id,
            soldOut,
            enabled: prev[menu.id]?.enabled !== false,
            available: !soldOut && menuSaleState(menu) !== 'all',
          }
        }
        return next
      })
      noteGrabSync(res.grabSync, res.grabSyncRequested !== false)
      if (Number(res.grabSync?.failed || 0) > 0) {
        await appAlert(
          t('posMenuSoldOutGrabSyncFail') ||
            'POS에는 저장됐지만 Grab 반영에 실패했습니다. 잠시 후 다시 눌러 주세요.'
        )
      }
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setTogglingId(null)
    }
  }

  const handleBanbanFlavorSetState = async (menu: PosMenu, next: MenuSaleState) => {
    if (!storeCode || banbanFlavorSaleState(menu) === next) return
    const nextSoldOut = next !== 'selling'
    setTogglingId(`banban:${menu.id}`)
    try {
      const res = await updatePosBanbanFlavorSoldOut({
        storeCode,
        flavorMenuId: menu.id,
        soldOut: nextSoldOut,
        soldOutScope: nextSoldOut ? next : undefined,
      })
      if (!res.success) {
        await appAlert(localizeApiMessage(res.message, t, t('msg_save_fail_detail'), lang))
        return
      }
      const nextDate = nextSoldOut
        ? String(res.soldOutDate || todayStr).slice(0, 10)
        : null
      const nextScope: PosMenuSoldOutScope | null = nextDate
        ? res.soldOutScope ?? (next === 'store' ? 'store' : 'all')
        : null
      setMenus((prev) =>
        prev.map((m) =>
          m.id === menu.id
            ? {
                ...m,
                banbanFlavorSoldOutDate: nextDate,
                banbanFlavorSoldOutScope: nextScope,
              }
            : m
        )
      )
      if (res.grabSyncRequested) {
        const sent = Number(res.grabSync?.sent || 0)
        const failed = Number(res.grabSync?.failed || 0)
        if (sent > 0 && failed === 0) {
          await appAlert(
            t('posBanbanFlavorSoldOutGrabSyncOk') ||
              'Grab 메뉴 갱신 요청을 보냈습니다. 손님 앱 반영까지 잠시 걸릴 수 있습니다.'
          )
        } else {
          await appAlert(
            t('posBanbanFlavorSoldOutGrabSyncNeedManual') ||
              '배달 범위가 바뀌었습니다. 배달앱 메뉴 동기화를 한 번 확인해 주세요.'
          )
        }
      }
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setTogglingId(null)
    }
  }

  const partSaleState = (item: PosOptionStepSoldOutItem): MenuSaleState => {
    if (!item.soldOut) return 'selling'
    return item.soldOutScope === 'store' ? 'store' : 'all'
  }

  const handlePartSetState = async (item: PosOptionStepSoldOutItem, next: MenuSaleState) => {
    if (!storeCode || partSaleState(item) === next) return
    const nextSoldOut = next !== 'selling'
    const toggleKey = `${item.stepKey}:${item.stepValue}`
    setTogglingId(toggleKey)
    try {
      const res = await updatePosOptionStepSoldOut({
        storeCode,
        stepKey: item.stepKey,
        stepValue: item.stepValue,
        soldOut: nextSoldOut,
        soldOutScope: nextSoldOut ? next : undefined,
      })
      if (!res.success) {
        await appAlert(localizeApiMessage(res.message, t, t('msg_save_fail_detail'), lang))
        return
      }
      const nextDate = nextSoldOut
        ? String(res.soldOutDate || todayStr).slice(0, 10)
        : null
      const nextScope: PosMenuSoldOutScope | null = nextDate
        ? res.soldOutScope ?? (next === 'store' ? 'store' : 'all')
        : null
      setParts((prev) =>
        prev.map((p) =>
          p.stepKey === item.stepKey && p.stepValue === item.stepValue
            ? {
                ...p,
                soldOut: nextSoldOut,
                soldOutDate: nextDate,
                soldOutScope: nextScope,
              }
            : p
        )
      )
      if (res.grabSyncRequested) {
        const sent = Number(res.grabSync?.sent || 0)
        const failed = Number(res.grabSync?.failed || 0)
        if (sent > 0 && failed === 0) {
          await appAlert(
            t('posOptionPartSoldOutGrabSyncOk') ||
              'Grab 메뉴 갱신 요청을 보냈습니다. 손님 앱 반영까지 잠시 걸릴 수 있습니다.'
          )
        } else {
          await appAlert(
            t('posOptionPartSoldOutGrabSyncNeedManual') ||
              '배달 범위가 바뀌었습니다. 배달앱 메뉴 동기화를 한 번 확인해 주세요.'
          )
        }
      }
    } catch (e) {
      await appAlert(String(e))
    } finally {
      setTogglingId(null)
    }
  }

  if (!initialized || !auth || !canAccessPosOrder(auth.role || '')) {
    return (
      <div className="flex min-h-[40vh] flex-1 items-center justify-center">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
      </div>
    )
  }

  const stateOptions: { id: MenuSaleState; label: string; activeCn: string }[] = [
    { id: 'selling', label: t('posAvailable') || '판매', activeCn: 'bg-emerald-600 text-white border-emerald-600' },
    {
      id: 'store',
      label: t('posMenuSoldOutScopeStore') || '매장만 중지',
      activeCn: 'bg-amber-500 text-white border-amber-500',
    },
    {
      id: 'all',
      label: t('posMenuSoldOutScopeAll') || '전체 중지',
      activeCn: 'bg-red-600 text-white border-red-600',
    },
  ]

  const showCategoryBulk = (mainTab === 'menus' || mainTab === 'flavors') && !!selectedMain
  const bulkBusy = togglingId === 'bulk:menus' || togglingId === 'bulk:grab'
  const soldOutCountForMain = (main: string) => {
    const source = mainTab === 'flavors' ? flavorMenus : menus
    const stateOf = mainTab === 'flavors' ? banbanFlavorSaleState : menuSaleState
    return source.filter((menu) => menuMainKey(menu) === main && stateOf(menu) !== 'selling').length
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-slate-50">
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-5 sm:px-6">
        <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50">
                <CircleOff className="h-5 w-5 text-rose-600" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-xl font-bold tracking-tight text-slate-900">
                  {t('posMenuSoldOutManage') || '메뉴 품절'}
                </h1>
                {canPickStore ? (
                  <select
                    className="mt-2 h-9 min-w-[10rem] rounded-full border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800"
                    value={pickedStore}
                    onChange={(e) => setPickedStore(e.target.value)}
                    aria-label={t('store') || '매장'}
                  >
                    {!pickedStore ? (
                      <option value="">
                        {t('posMenuSoldOutPickStore') || '품절을 바꿀 매장을 고르세요.'}
                      </option>
                    ) : null}
                    {pickableStores.map((code) => (
                      <option key={code} value={code}>
                        {formatStoreLabel(code) || code}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 gap-1.5"
                disabled={loading}
                onClick={() => void load()}
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">{t('posRefresh') || '새로고침'}</span>
              </Button>
              <PosManageNavButtons />
            </div>
          </div>
        </div>

        {!storeCode ? (
          <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-8 text-center text-sm text-amber-800">
            {canPickStore
              ? t('posMenuSoldOutPickStore') || '품절을 바꿀 매장을 고르세요.'
              : t('posOptionPartSoldOutNeedStore') || '매장 코드가 필요합니다. POS에 매장으로 로그인해 주세요.'}
          </p>
        ) : (
          <>
            <div className="sticky top-0 z-10 -mx-4 space-y-3 bg-slate-50/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
              <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/80 p-1">
                {(
                  [
                    { id: 'menus' as const, label: t('posMenuSoldOutTabMenus') || '메뉴' },
                    {
                      id: 'flavors' as const,
                      label: t('posMenuSoldOutTabFlavors') || 'Banban 맛',
                      count: flavorSoldOutCount,
                    },
                    {
                      id: 'parts' as const,
                      label: t('posMenuSoldOutTabParts') || '부위',
                      count: partSoldOutCount,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={cn(
                      'flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold transition-colors touch-manipulation',
                      mainTab === tab.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                    onClick={() => {
                      setSearch('')
                      setFilter('all')
                      setSelectedMain('')
                      setSelectedSub('')
                      setGrabNote('')
                      setMainTab(tab.id)
                    }}
                  >
                    {tab.label}
                    {'count' in tab && tab.count > 0 ? (
                      <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                        {tab.count}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>

              {mainTab === 'menus' || mainTab === 'flavors' ? (
                <div className="space-y-2">
                  <div className="flex gap-2 overflow-x-auto pb-0.5">
                    <button
                      type="button"
                      className={cn(
                        'h-10 shrink-0 rounded-full px-3.5 text-sm font-semibold touch-manipulation',
                        !selectedMain
                          ? 'bg-slate-900 text-white'
                          : 'border border-slate-200 bg-white text-slate-700'
                      )}
                      onClick={() => {
                        setSelectedMain('')
                        setSelectedSub('')
                      }}
                    >
                      {t('posMenuSoldOutFilterAll') || '전체'}
                    </button>
                    {mainCategories.map((main) => {
                      const off = soldOutCountForMain(main)
                      return (
                        <button
                          key={main}
                          type="button"
                          className={cn(
                            'flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold touch-manipulation',
                            selectedMain === main
                              ? 'bg-slate-900 text-white'
                              : 'border border-slate-200 bg-white text-slate-700'
                          )}
                          onClick={() => {
                            setSelectedMain(main)
                            setSelectedSub('')
                          }}
                        >
                          {categoryLabel(main, t)}
                          {off > 0 ? (
                            <span
                              className={cn(
                                'rounded-full px-1.5 py-0.5 text-[10px] font-bold',
                                selectedMain === main
                                  ? 'bg-white/20 text-white'
                                  : 'bg-rose-100 text-rose-700'
                              )}
                            >
                              {off}
                            </span>
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                  {selectedMain && subCategories.length > 1 ? (
                    <div className="flex gap-2 overflow-x-auto pb-0.5">
                      <button
                        type="button"
                        className={cn(
                          'h-9 shrink-0 rounded-full px-3 text-sm font-medium touch-manipulation',
                          !selectedSub
                            ? 'bg-emerald-700 text-white'
                            : 'border border-slate-200 bg-white text-slate-700'
                        )}
                        onClick={() => setSelectedSub('')}
                      >
                        {t('posMenuSoldOutFilterAll') || '전체'}
                      </button>
                      {subCategories.map((sub) => (
                        <button
                          key={sub}
                          type="button"
                          className={cn(
                            'h-9 shrink-0 rounded-full px-3 text-sm font-medium touch-manipulation',
                            selectedSub === sub
                              ? 'bg-emerald-700 text-white'
                              : 'border border-slate-200 bg-white text-slate-700'
                          )}
                          onClick={() => setSelectedSub(sub)}
                        >
                          {sub}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    mainTab === 'parts'
                      ? t('posOptionPartSoldOutSearchPh') || '부위명 검색'
                      : mainTab === 'flavors'
                        ? t('posBanbanFlavorSoldOutSearchPh') || '맛 이름·코드 검색'
                        : t('posMenuSoldOutSearchPh') || '메뉴명·코드 검색'
                  }
                  className="h-12 rounded-2xl border-slate-200 bg-white pl-9 text-base shadow-sm"
                />
              </div>
            </div>

            {grabNote ? (
              <p
                className={cn(
                  'rounded-xl border px-3 py-2 text-xs',
                  grabNoteTone === 'fail'
                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                )}
              >
                {grabNote}
              </p>
            ) : null}

            {mainTab === 'menus' && storeCode && !grabConnected && !loading ? (
              <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                {t('posMenuSoldOutGrabNotLinked') ||
                  '이 매장은 Grab 연결이 없어 POS·QR 품절만 바꿉니다.'}
              </p>
            ) : null}

            {mainTab === 'menus' || mainTab === 'flavors' ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'all' as const, label: t('posMenuSoldOutFilterAll') || '전체' },
                      { id: 'selling' as const, label: t('posAvailable') || '판매' },
                      {
                        id: 'storeOff' as const,
                        label: `${t('posMenuSoldOutScopeStore') || '매장만 중지'}${counts.store > 0 ? ` (${counts.store})` : ''}`,
                      },
                      {
                        id: 'allOff' as const,
                        label: `${t('posMenuSoldOutScopeAll') || '전체 중지'}${counts.all > 0 ? ` (${counts.all})` : ''}`,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      className={cn(
                        'h-9 rounded-full px-3 text-sm font-medium touch-manipulation',
                        filter === tab.id
                          ? 'bg-slate-900 text-white'
                          : 'border border-slate-200 bg-white text-slate-700'
                      )}
                      onClick={() => setFilter(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {showCategoryBulk ? (
                  <div className="rounded-2xl border border-slate-200 bg-white px-3 py-3 shadow-sm">
                    <p className="mb-2 text-xs text-muted-foreground">
                      {(t('posMenuSoldOutCatBulkHint') || '선택한 카테고리 메뉴 {n}개를 한꺼번에 바꿉니다.').replace(
                        '{n}',
                        String(categoryMenus.length)
                      )}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-9 border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        disabled={bulkBusy || categoryMenus.length === 0}
                        onClick={() => void applyCategorySaleState('selling')}
                      >
                        {t('posMenuSoldOutCatOpen') || '이 카테고리 판매'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-9 border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                        disabled={bulkBusy || categoryMenus.length === 0}
                        onClick={() => void applyCategorySaleState('store')}
                      >
                        {t('posMenuSoldOutCatStoreOff') || '이 카테고리 매장만 중지'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-9 border-red-200 bg-red-50 text-red-800 hover:bg-red-100"
                        disabled={bulkBusy || categoryMenus.length === 0}
                        onClick={() => void applyCategorySaleState('all')}
                      >
                        {t('posMenuSoldOutCatAllOff') || '이 카테고리 전체 중지'}
                      </Button>
                      {mainTab === 'menus' && grabConnected ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-9 border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50"
                            disabled={bulkBusy || categoryMenus.length === 0}
                            onClick={() => void applyCategoryGrab(false)}
                          >
                            {t('posMenuSoldOutCatGrabOn') || '이 카테고리 Grab 열기'}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-9 border-orange-200 bg-orange-50 text-orange-800 hover:bg-orange-100"
                            disabled={bulkBusy || categoryMenus.length === 0}
                            onClick={() => void applyCategoryGrab(true)}
                          >
                            {t('posMenuSoldOutCatGrabOff') || '이 카테고리 Grab 중지'}
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {loading ? (
                  <div className="flex min-h-[30vh] items-center justify-center">
                    <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
                  </div>
                ) : visibleMenus.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-200 bg-white py-12 text-center text-sm text-muted-foreground">
                    {mainTab === 'flavors'
                      ? t('posBanbanFlavorSoldOutEmpty') || '이 매장 메뉴에 Banban 맛이 없습니다.'
                      : t('posMenuEmpty') || '메뉴가 없습니다.'}
                  </p>
                ) : (
                  <div className="space-y-5">
                    {menuGroups.map((group) => (
                      <section key={group.key || 'selected'} className="space-y-2.5">
                        {group.key ? (
                          <h2 className="px-1 text-sm font-bold tracking-tight text-slate-800">
                            {categoryLabel(group.key, t)}
                          </h2>
                        ) : null}
                        <ul className="space-y-2.5">
                          {group.menus.map((menu) => {
                            const isFlavorTab = mainTab === 'flavors'
                            const state = isFlavorTab ? banbanFlavorSaleState(menu) : menuSaleState(menu)
                            const busy =
                              bulkBusy ||
                              togglingId === (isFlavorTab ? `banban:${menu.id}` : menu.id) ||
                              togglingId === `grab:${menu.id}`
                            const aLaCarteOff = isFlavorTab && isPosMenuSoldOut(menu.soldOutDate)
                            const showGrab = !isFlavorTab && grabConnected
                            const grabOn = showGrab ? grabIsOn(menu) : true
                            const grabLocked =
                              showGrab && (state === 'all' || grabRow(menu.id)?.enabled === false)
                            const statusLabel =
                              state === 'all'
                                ? t('posMenuSoldOutScopeAll') || '전체 중지'
                                : state === 'store'
                                  ? t('posMenuSoldOutScopeStore') || '매장만 중지'
                                  : !grabOn
                                    ? t('posMenuSoldOutGrabOff') || 'Grab 중지'
                                    : t('posAvailable') || '판매'
                            return (
                              <li
                                key={menu.id}
                                className={cn(
                                  'flex min-h-[76px] flex-col gap-3 rounded-2xl border bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center',
                                  state === 'all'
                                    ? 'border-l-4 border-red-200 border-l-red-500 bg-red-50/60'
                                    : state === 'store'
                                      ? 'border-l-4 border-amber-200 border-l-amber-500 bg-amber-50/60'
                                      : !grabOn
                                        ? 'border-l-4 border-orange-200 border-l-orange-500 bg-orange-50/60'
                                        : 'border-slate-200'
                                )}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <div className="truncate text-base font-semibold text-slate-900">
                                      {menu.name}
                                    </div>
                                    <span
                                      className={cn(
                                        'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold',
                                        state === 'all'
                                          ? 'bg-red-100 text-red-700'
                                          : state === 'store'
                                            ? 'bg-amber-100 text-amber-800'
                                            : !grabOn
                                              ? 'bg-orange-100 text-orange-800'
                                              : 'bg-emerald-100 text-emerald-800'
                                      )}
                                    >
                                      {statusLabel}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 truncate text-xs text-muted-foreground">
                                    {menu.code}
                                    {menu.category ? ` · ${menu.category}` : ''}
                                    {aLaCarteOff
                                      ? ` · ${t('posBanbanFlavorAlsoMenuSoldOut') || '단품도 중지 중(메뉴 탭)'}`
                                      : ''}
                                  </div>
                                </div>
                                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                  {busy ? (
                                    <Loader2 className="mx-2 h-4 w-4 animate-spin text-muted-foreground" />
                                  ) : null}
                                  <div className="inline-flex max-w-full flex-wrap overflow-hidden rounded-full border border-slate-200 bg-slate-50 p-0.5">
                                    {stateOptions.map((opt) => {
                                      const active = state === opt.id
                                      const grabButton = showGrab && opt.id === 'all'
                                      return (
                                        <React.Fragment key={opt.id}>
                                          {grabButton ? (
                                            <button
                                              type="button"
                                              disabled={busy || (!grabOn && grabLocked)}
                                              aria-pressed={!grabOn}
                                              onClick={() => void handleGrabSetSoldOut(menu, grabOn)}
                                              className={cn(
                                                'min-h-[40px] rounded-full px-3 py-1.5 text-sm font-semibold transition-colors touch-manipulation',
                                                'active:scale-[0.98] disabled:opacity-60',
                                                !grabOn
                                                  ? 'bg-orange-600 text-white'
                                                  : 'text-slate-600 hover:bg-white'
                                              )}
                                            >
                                              {t('posMenuSoldOutGrabOff') || 'Grab 중지'}
                                            </button>
                                          ) : null}
                                          <button
                                            type="button"
                                            disabled={busy || (isFlavorTab && !storeCode)}
                                            aria-pressed={active}
                                            onClick={() =>
                                              void (isFlavorTab
                                                ? handleBanbanFlavorSetState(menu, opt.id)
                                                : handleSetState(menu, opt.id))
                                            }
                                            className={cn(
                                              'min-h-[40px] rounded-full px-3 py-1.5 text-sm font-semibold transition-colors touch-manipulation',
                                              'active:scale-[0.98] disabled:opacity-60',
                                              active
                                                ? opt.activeCn
                                                : 'text-slate-600 hover:bg-white'
                                            )}
                                          >
                                            {opt.label}
                                          </button>
                                        </React.Fragment>
                                      )
                                    })}
                                  </div>
                                </div>
                              </li>
                            )
                          })}
                        </ul>
                      </section>
                    ))}
                  </div>
                )}
              </>
            ) : loading ? (
              <div className="flex min-h-[30vh] items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
              </div>
            ) : filteredParts.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-slate-200 bg-white py-12 text-center text-sm text-muted-foreground">
                {t('posOptionPartSoldOutEmpty') || '부위 옵션이 없습니다.'}
              </p>
            ) : (
              <ul className="space-y-2.5">
                {filteredParts.map((item) => {
                  const busy = togglingId === `${item.stepKey}:${item.stepValue}`
                  const label = partLabel(item.stepValue, t)
                  const state = partSaleState(item)
                  return (
                    <li
                      key={`${item.stepKey}:${item.stepValue}`}
                      className={cn(
                        'flex min-h-[76px] flex-col gap-3 rounded-2xl border bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center',
                        state === 'all'
                          ? 'border-l-4 border-red-200 border-l-red-500 bg-red-50/60'
                          : state === 'store'
                            ? 'border-l-4 border-amber-200 border-l-amber-500 bg-amber-50/60'
                            : 'border-slate-200'
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-base font-semibold text-slate-900">{label}</div>
                        <div className="mt-0.5 truncate text-xs text-muted-foreground">
                          {item.stepValue}
                          {item.soldOut && item.soldOutDate
                            ? ` · ${t('posMenuSoldOutTempOff') || '일시 판매중지'} ${item.soldOutDate}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {busy ? (
                          <Loader2 className="mx-2 h-4 w-4 animate-spin text-muted-foreground" />
                        ) : null}
                        <div className="inline-flex overflow-hidden rounded-full border border-slate-200 bg-slate-50 p-0.5">
                          {stateOptions.map((opt) => {
                            const active = state === opt.id
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={busy}
                                aria-pressed={active}
                                onClick={() => void handlePartSetState(item, opt.id)}
                                className={cn(
                                  'min-h-[40px] rounded-full px-3 py-1.5 text-sm font-semibold transition-colors touch-manipulation',
                                  'active:scale-[0.98] disabled:opacity-60',
                                  active ? opt.activeCn : 'text-slate-600 hover:bg-white'
                                )}
                              >
                                {opt.label}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}
