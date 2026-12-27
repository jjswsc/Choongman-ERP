import {
  supabaseSelectAllPages,
  supabaseSelectFilterAllPages,
} from "@/lib/supabase-server"
import {
  appendPosCatalogTenantFilter,
  isMissingTenantIdColumnError,
  isPosCatalogTenantQueryBlocked,
  markPosMenusTenantIdColumnMissing,
  type PosCatalogTenantScope,
} from "@/lib/pos-catalog-tenant-scope"

export type {
  PosMenuOptionGroupLinkRow,
  PosOptionGroupItemRow,
  PosOptionGroupRow,
} from "@/lib/pos-option-groups-build"

export {
  buildMenuOptionsFromLinks,
  buildMenuOptionsFromLinksPerGroup,
  buildSelectionConfigFromLinks,
} from "@/lib/pos-option-groups-build"

import type { PosMenuOptionGroupLinkRow, PosOptionGroupItemRow, PosOptionGroupRow } from "@/lib/pos-option-groups-build"

/** Omni 등에서 옵션그룹 DDL 미적용 시 PostgREST/Postgres 오류 */
function isMissingPosOptionGroupsRelationError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "")
  if (!msg) return false
  if (!/pos_option_groups|pos_option_group_items|pos_menu_option_group_links/i.test(msg)) {
    return false
  }
  return /42P01|PGRST205|Could not find the table|does not exist|schema cache/i.test(msg)
}

function emptyGroupsResult() {
  return {
    groups: [] as PosOptionGroupRow[],
    itemsByGroupId: new Map<number, PosOptionGroupItemRow[]>(),
  }
}

export async function loadPosOptionGroupsWithItems(scope?: PosCatalogTenantScope) {
  if (scope && isPosCatalogTenantQueryBlocked(scope)) {
    return emptyGroupsResult()
  }

  const tenantFilter = scope ? appendPosCatalogTenantFilter("", scope) : ""
  let groups: PosOptionGroupRow[] = []
  let lastErr: unknown = null
  for (const cols of [
    "id,group_key,group_code,name,is_active,sort_order",
    "id,group_key,name,is_active,sort_order",
  ]) {
    try {
      if (tenantFilter) {
        groups = (await supabaseSelectFilterAllPages("pos_option_groups", tenantFilter, {
          order: "sort_order.asc,id.asc",
          select: cols,
          pageSize: 3000,
          maxRows: 100000,
        })) as PosOptionGroupRow[]
      } else {
        groups = (await supabaseSelectAllPages("pos_option_groups", {
          order: "sort_order.asc,id.asc",
          select: cols,
          pageSize: 3000,
          maxRows: 100000,
        })) as PosOptionGroupRow[]
      }
      lastErr = null
      break
    } catch (err) {
      lastErr = err
      if (isMissingPosOptionGroupsRelationError(err)) {
        return emptyGroupsResult()
      }
      if (tenantFilter && isMissingTenantIdColumnError(err)) {
        markPosMenusTenantIdColumnMissing()
        if (scope?.enforce) {
          return emptyGroupsResult()
        }
      }
    }
  }
  if (lastErr) {
    const detail = lastErr instanceof Error ? lastErr.message : String(lastErr)
    throw new Error(`pos_option_groups load failed: ${detail}`)
  }

  let items: PosOptionGroupItemRow[] = []
  try {
    items = (await supabaseSelectAllPages("pos_option_group_items", {
      order: "group_id.asc,sort_order.asc,id.asc",
      select:
        "id,group_id,item_name,sort_order,base_price_hall,base_price_delivery,sell_hall,sell_delivery",
      pageSize: 3000,
      maxRows: 100000,
    })) as PosOptionGroupItemRow[]
  } catch (err) {
    if (isMissingPosOptionGroupsRelationError(err)) {
      return { groups: groups || [], itemsByGroupId: new Map<number, PosOptionGroupItemRow[]>() }
    }
    throw err
  }
  const byGroupId = new Map<number, PosOptionGroupItemRow[]>()
  for (const item of items || []) {
    const gid = Number(item.group_id || 0)
    if (!gid) continue
    if (!byGroupId.has(gid)) byGroupId.set(gid, [])
    byGroupId.get(gid)!.push(item)
  }
  return { groups: groups || [], itemsByGroupId: byGroupId }
}

export async function loadMenuGroupLinks(menuId?: number) {
  try {
    if (menuId && Number.isFinite(menuId) && menuId > 0) {
      const rows = (await supabaseSelectFilterAllPages(
        "pos_menu_option_group_links",
        `menu_id=eq.${menuId}`,
        {
          order: "sort_order.asc,id.asc",
          select:
            "id,menu_id,group_id,sort_order,sell_hall,sell_delivery,price_hall_override,price_delivery_override,required,min_select,max_select",
          pageSize: 3000,
        }
      )) as PosMenuOptionGroupLinkRow[]
      return rows || []
    }
    const rows = (await supabaseSelectAllPages("pos_menu_option_group_links", {
      order: "menu_id.asc,sort_order.asc,id.asc",
      select:
        "id,menu_id,group_id,sort_order,sell_hall,sell_delivery,price_hall_override,price_delivery_override,required,min_select,max_select",
      pageSize: 3000,
      maxRows: 200000,
    })) as PosMenuOptionGroupLinkRow[]
    return rows || []
  } catch (err) {
    if (isMissingPosOptionGroupsRelationError(err)) return []
    throw err
  }
}
