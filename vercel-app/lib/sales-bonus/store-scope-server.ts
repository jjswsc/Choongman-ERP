import { NextResponse } from 'next/server'
import { salesBonusStoreAllowed, type SalesBonusStoreAuth } from '@/lib/sales-bonus/store-scope'

export function forbidUnlessSalesBonusStore(
  auth: SalesBonusStoreAuth,
  storeCode: string,
  headers?: Headers
): NextResponse | null {
  if (salesBonusStoreAllowed(auth, storeCode)) return null
  return NextResponse.json(
    {
      success: false,
      msg: '해당 매장 매출 보너스에 접근할 수 없습니다.',
      message: '해당 매장 매출 보너스에 접근할 수 없습니다.',
    },
    { status: 403, headers }
  )
}
