import { NextRequest, NextResponse } from 'next/server'
import {
  loadGrabMenuSoldOutStatusForStore,
  setGrabMenusSoldOut,
  syncGrabItemAvailabilityForStoreMenus,
} from '@/lib/grab-menu-availability-sync'
import { canAccessPosOrder } from '@/lib/permissions'
import { resolvePosOwnStoreCode } from '@/lib/pos-own-store-code'
import { requireAuth } from '@/lib/verify-auth'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function resolveAuthorizedStoreCode(params: {
  requested: string
  authStore: string
  role: string
}): { storeCode: string } | { error: string; status: number } {
  return resolvePosOwnStoreCode(params)
}

function parseMenuIds(raw: unknown, extra?: unknown): number[] {
  const ids: number[] = []
  const push = (value: unknown) => {
    const id = Math.floor(Number(value || 0))
    if (id > 0) ids.push(id)
  }
  if (Array.isArray(raw)) {
    for (const value of raw) push(value)
  }
  if (extra != null) push(extra)
  return [...new Set(ids)]
}

/**
 * POS 품절 화면 — Grab 메뉴 중지/재개.
 * GET  — 매장 Grab 연결 여부 + 메뉴별 Grab 품절
 * POST — 메뉴 1개 또는 여러 개 Grab 판매/중지 후 품목 상태 PUT
 */
export async function GET(req: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Cache-Control', 'no-store')

  try {
    const authResult = await requireAuth(req, 'any')
    if (authResult.errorResponse) return authResult.errorResponse
    const auth = authResult.auth!
    if (!canAccessPosOrder(auth.role || '')) {
      return NextResponse.json(
        { success: false, message: 'Grab 메뉴 조회 권한이 없습니다.' },
        { status: 403, headers }
      )
    }

    const { searchParams } = new URL(req.url)
    const resolved = resolveAuthorizedStoreCode({
      requested: String(searchParams.get('storeCode') ?? searchParams.get('store_code') ?? ''),
      authStore: auth.store || '',
      role: auth.role || '',
    })
    if ('error' in resolved) {
      return NextResponse.json(
        { success: false, message: resolved.error },
        { status: resolved.status, headers }
      )
    }

    const status = await loadGrabMenuSoldOutStatusForStore(resolved.storeCode)
    return NextResponse.json(
      {
        success: true,
        storeCode: resolved.storeCode,
        grabConnected: status.grabConnected,
        items: status.items.map((item) => ({
          menuId: String(item.menuId),
          soldOut: item.soldOut,
          enabled: item.enabled,
          available: item.available,
        })),
      },
      { headers }
    )
  } catch (e) {
    console.error('pos/grab-menu-sold-out GET:', e)
    return NextResponse.json(
      { success: false, message: String(e) },
      { status: 500, headers }
    )
  }
}

export async function POST(req: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')

  try {
    const authResult = await requireAuth(req, 'any')
    if (authResult.errorResponse) return authResult.errorResponse
    const auth = authResult.auth!
    if (!canAccessPosOrder(auth.role || '')) {
      return NextResponse.json(
        { success: false, message: 'Grab 메뉴 변경 권한이 없습니다.' },
        { status: 403, headers }
      )
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const resolved = resolveAuthorizedStoreCode({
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

    const menuIds = parseMenuIds(body?.menuIds ?? body?.ids, body?.menuId ?? body?.id)
    if (menuIds.length === 0) {
      return NextResponse.json({ success: false, message: 'menuId required' }, { status: 400, headers })
    }
    const soldOut = body?.soldOut === true

    const before = await loadGrabMenuSoldOutStatusForStore(resolved.storeCode)
    if (!before.grabConnected) {
      return NextResponse.json(
        {
          success: false,
          message: '이 매장은 Grab이 연결되어 있지 않습니다.',
          code: 'grab_not_connected',
        },
        { status: 409, headers }
      )
    }

    await setGrabMenusSoldOut({
      storeCode: resolved.storeCode,
      menuIds,
      soldOut,
    })

    let grabSync: {
      skipped: boolean
      updated: number
      failed: number
      errors: string[]
    }
    try {
      grabSync = await syncGrabItemAvailabilityForStoreMenus({
        storeCode: resolved.storeCode,
        menuIds,
      })
    } catch (e) {
      console.error('pos/grab-menu-sold-out grab sync:', e)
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
        storeCode: resolved.storeCode,
        menuIds: menuIds.map(String),
        soldOut,
        grabSyncRequested: !grabSync.skipped,
        grabSync,
      },
      { headers }
    )
  } catch (e) {
    console.error('pos/grab-menu-sold-out POST:', e)
    return NextResponse.json(
      { success: false, message: String(e) },
      { status: 500, headers }
    )
  }
}
