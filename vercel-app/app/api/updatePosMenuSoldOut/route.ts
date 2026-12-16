import { NextRequest, NextResponse } from 'next/server'
import { bangkokTodayYmd } from '@/lib/bangkok-date'
import { canAccessPosOrder, isOfficeRole } from '@/lib/permissions'
import { stripTenantPrefixedStoreCode } from '@/lib/pos-operating-store-code'
import { resolvePosOwnStoreCode } from '@/lib/pos-own-store-code'
import { normalizePosMenuSoldOutScope } from '@/lib/pos-menu-sold-out'
import { setStoreMenuSoldOut, setStoreMenusSoldOut } from '@/lib/pos-menu-store-sold-out-server'
import { syncGrabItemAvailabilityForStoreMenus } from '@/lib/grab-menu-availability-sync'
import { supabaseUpdateByFilter } from '@/lib/supabase-server'
import { requireAuth } from '@/lib/verify-auth'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function resolveAuthorizedStoreCode(params: {
  requested: string
  authStore: string
  role: string
}): { storeCode: string } | { error: string; status: number } {
  const authStore = stripTenantPrefixedStoreCode(params.authStore)
  const requested = stripTenantPrefixedStoreCode(params.requested) || authStore
  if (!requested) return { storeCode: '' }
  if (!isOfficeRole(params.role) && authStore && requested.toLowerCase() !== authStore.toLowerCase()) {
    return { error: '다른 매장의 메뉴 품절은 변경할 수 없습니다.', status: 403 }
  }
  if (!isOfficeRole(params.role) && !authStore) {
    return { error: 'storeCode required', status: 400 }
  }
  return { storeCode: isOfficeRole(params.role) ? requested : authStore || requested }
}

function parseMenuIds(body: Record<string, unknown> | null): number[] {
  const ids: number[] = []
  const push = (raw: unknown) => {
    const id = Math.floor(Number(raw || 0))
    if (id > 0) ids.push(id)
  }
  if (Array.isArray(body?.ids)) {
    for (const raw of body.ids) push(raw)
  }
  if (body?.id != null) push(body.id)
  return [...new Set(ids)]
}

/**
 * 메뉴 품절 토글.
 * - storeCode 있음 → 해당 매장만 (pos_menu_store_sold_out). scope=store 면 หน้าร้าน만(배달은 판매)
 * - storeCode 없음 → 전역 pos_menus.sold_out_date (본사 관리자 호환)
 * - ids[] 로 카테고리 일괄 변경 가능. 배달 범위가 바뀌면 Grab 품목 상태를 바로 맞춘다.
 */
export async function POST(req: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')

  try {
    const authResult = await requireAuth(req, 'any')
    if (authResult.errorResponse) return authResult.errorResponse
    const auth = authResult.auth!
    if (!canAccessPosOrder(auth.role || '')) {
      return NextResponse.json(
        { success: false, message: '메뉴 품절 변경 권한이 없습니다.' },
        { status: 403, headers }
      )
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const menuIds = parseMenuIds(body)
    const soldOut = body?.soldOut === true
    const scope = normalizePosMenuSoldOutScope(body?.scope)
    const posScope = body?.posScope === true || body?.pos_scope === true
    const resolved = posScope
      ? resolvePosOwnStoreCode({
          requested: String(body?.storeCode ?? body?.store_code ?? ''),
          authStore: auth.store || '',
          role: auth.role || '',
        })
      : resolveAuthorizedStoreCode({
          requested: String(body?.storeCode ?? body?.store_code ?? ''),
          authStore: auth.store || '',
          role: auth.role || '',
        })
    if ('error' in resolved) {
      return NextResponse.json(
        { success: false, message: resolved.error },
        { status: resolved.status, headers }
      )
    }
    const storeCode = resolved.storeCode

    if (menuIds.length === 0) {
      return NextResponse.json({ success: false, message: 'id required' }, { headers })
    }

    // 매장 POS·직원: 항상 매장별
    if (storeCode) {
      const result =
        menuIds.length === 1
          ? {
              ...(await setStoreMenuSoldOut({
                menuId: menuIds[0],
                storeCode,
                soldOut,
                scope,
              })),
              updatedIds: menuIds,
            }
          : await setStoreMenusSoldOut({
              menuIds,
              storeCode,
              soldOut,
              scope,
            })
      if (!result.schemaReady) {
        return NextResponse.json(
          {
            success: false,
            message:
              '매장별 품절 테이블이 없습니다. SQL pos_menu_store_sold_out_01_create.sql 을 먼저 실행해 주세요.',
            code: 'store_sold_out_schema_missing',
          },
          { status: 503, headers }
        )
      }
      if (!result.scopeSchemaReady) {
        return NextResponse.json(
          {
            success: false,
            message:
              '「หน้าร้าน만 품절」 컬럼이 없습니다. SQL pos_menu_store_sold_out_04_scope.sql 을 먼저 실행해 주세요.',
            code: 'store_sold_out_scope_schema_missing',
          },
          { status: 503, headers }
        )
      }

      let grabSync: {
        skipped: boolean
        updated: number
        failed: number
        errors: string[]
      } | null = null
      try {
        grabSync = await syncGrabItemAvailabilityForStoreMenus({
          storeCode,
          menuIds,
        })
      } catch (e) {
        console.error('updatePosMenuSoldOut grab sync:', e)
        grabSync = {
          skipped: false,
          updated: 0,
          failed: menuIds.length,
          errors: [String(e instanceof Error ? e.message : e).slice(0, 180)],
        }
      }

      return NextResponse.json(
        {
          success: true,
          soldOutDate: result.soldOutDate,
          soldOutScope: result.soldOutScope,
          storeCode,
          scope: 'store',
          ids: menuIds.map(String),
          grabSyncRequested: grabSync ? !grabSync.skipped : false,
          grabSync,
        },
        { headers }
      )
    }

    // 본사 등 매장 미지정: 전역 (레거시)
    const today = bangkokTodayYmd()
    const row = { sold_out_date: soldOut ? today : null }
    for (const id of menuIds) {
      await supabaseUpdateByFilter('pos_menus', `id=eq.${id}`, row)
    }
    return NextResponse.json(
      {
        success: true,
        soldOutDate: soldOut ? today : null,
        soldOutScope: soldOut ? 'all' : null,
        scope: 'global',
        ids: menuIds.map(String),
      },
      { headers }
    )
  } catch (e) {
    console.error('updatePosMenuSoldOut:', e)
    return NextResponse.json(
      { success: false, message: String(e) },
      { headers }
    )
  }
}
