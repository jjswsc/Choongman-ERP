import { NextRequest, NextResponse } from "next/server"
import { loadMenuGroupLinks, loadPosOptionGroupsWithItems } from "@/lib/pos-option-groups-server"
import { resolvePosOptionGroupCode } from "@/lib/pos-option-group-code"
import { getVerifiedAuth } from "@/lib/verify-auth"
import {
  isPosCatalogTenantQueryBlocked,
  resolvePosCatalogTenantScope,
} from "@/lib/pos-catalog-tenant-scope"

export async function GET(req: NextRequest) {
  const headers = new Headers()
  headers.set("Access-Control-Allow-Origin", "*")
  try {
    const { searchParams } = new URL(req.url)
    const menuIdRaw = searchParams.get("menuId")?.trim() || ""
    const menuId = menuIdRaw ? Number(menuIdRaw) : NaN
    const auth = await getVerifiedAuth(req, { skipSaasGate: true })
    const catalogScope = await resolvePosCatalogTenantScope({ auth })
    if (isPosCatalogTenantQueryBlocked(catalogScope)) {
      return NextResponse.json([], { headers })
    }
    const { groups, itemsByGroupId } = await loadPosOptionGroupsWithItems(catalogScope)
    const menuLinks =
      Number.isFinite(menuId) && menuId > 0
        ? await loadMenuGroupLinks(menuId)
        : []
    const allLinksForStats =
      Number.isFinite(menuId) && menuId > 0 ? [] : await loadMenuGroupLinks()
    const menuCountByGroup = new Map<number, Set<number>>()
    for (const row of allLinksForStats) {
      const gid = Number(row.group_id || 0)
      const mid = Number(row.menu_id || 0)
      if (!gid || !mid) continue
      if (!menuCountByGroup.has(gid)) menuCountByGroup.set(gid, new Set())
      menuCountByGroup.get(gid)!.add(mid)
    }
    const linksByGroupId = new Map<number, (typeof menuLinks)[number]>()
    for (const row of menuLinks) {
      linksByGroupId.set(Number(row.group_id || 0), row)
    }
    const list = groups.map((group) => {
      const gid = Number(group.id || 0)
      const items = (itemsByGroupId.get(gid) || []).map((item) => ({
        id: String(item.id ?? ""),
        groupId: String(item.group_id ?? ""),
        itemName: String(item.item_name ?? ""),
        sortOrder: Number(item.sort_order ?? 0),
        basePriceHall: Number(item.base_price_hall ?? 0),
        basePriceDelivery:
          item.base_price_delivery != null
            ? Number(item.base_price_delivery)
            : null,
        sellHall: item.sell_hall !== false,
        sellDelivery: item.sell_delivery !== false,
      }))
      const link = linksByGroupId.get(gid)
      return {
        id: String(group.id ?? ""),
        code: resolvePosOptionGroupCode({
          code: (group as { group_code?: string | null }).group_code,
          key: group.group_key,
        }),
        key: String(group.group_key ?? ""),
        name: String(group.name ?? ""),
        isActive: group.is_active !== false,
        sortOrder: Number(group.sort_order ?? 0),
        items,
        link: link
          ? {
              id: String(link.id ?? ""),
              menuId: String(link.menu_id ?? ""),
              groupId: String(link.group_id ?? ""),
              sortOrder: Number(link.sort_order ?? 0),
              sellHall: link.sell_hall !== false,
              sellDelivery: link.sell_delivery !== false,
              priceHallOverride:
                link.price_hall_override != null
                  ? Number(link.price_hall_override)
                  : null,
              priceDeliveryOverride:
                link.price_delivery_override != null
                  ? Number(link.price_delivery_override)
                  : null,
              required: link.required !== false,
              minSelect: Number(link.min_select ?? 0),
              maxSelect: Number(link.max_select ?? 1),
            }
          : null,
        linkedMenuCount:
          Number.isFinite(menuId) && menuId > 0
            ? undefined
            : menuCountByGroup.get(gid)?.size ?? 0,
      }
    })
    return NextResponse.json(list, { headers })
  } catch (e) {
    console.error("getPosOptionGroups:", e)
    return NextResponse.json([], { headers })
  }
}
