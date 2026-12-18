import { NextRequest, NextResponse } from 'next/server'
import { grabGetStoreHours, grabGetStoreStatus } from '@/lib/grab-partner-api'
import { summarizeGrabStoreHours } from '@/lib/grab-store-hours-summary'

function parseMerchantIds(req: NextRequest): string[] {
  const { searchParams } = new URL(req.url)
  const multi = searchParams.getAll('merchantIDs').flatMap((v) =>
    String(v || '')
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  )
  if (multi.length) return [...new Set(multi)]
  const csv = String(searchParams.get('merchantIDs') || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (csv.length) return [...new Set(csv)]
  const one = String(searchParams.get('merchantID') || '').trim()
  return one ? [one] : []
}

export async function GET(req: NextRequest) {
  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  try {
    const merchantIDs = parseMerchantIds(req)
    if (merchantIDs.length === 0) {
      return NextResponse.json(
        { success: false, message: 'merchantID_or_merchantIDs_required' },
        { status: 400, headers }
      )
    }
    const { searchParams } = new URL(req.url)
    const includeStatus = ['1', 'true', 'yes'].includes(
      String(searchParams.get('includeStatus') || '').trim().toLowerCase()
    )

    const rows: Array<{
      merchantID: string
      hours: Awaited<ReturnType<typeof grabGetStoreHours>>
      summary: string
      status?: Awaited<ReturnType<typeof grabGetStoreStatus>>
      error?: string
    }> = []

    for (const merchantID of merchantIDs) {
      try {
        const hours = (await grabGetStoreHours(merchantID)) || {}
        const row: (typeof rows)[number] = {
          merchantID,
          hours,
          summary: summarizeGrabStoreHours(hours, { merchantID }),
        }
        if (includeStatus) {
          row.status = (await grabGetStoreStatus(merchantID)) || undefined
        }
        rows.push(row)
      } catch (e) {
        rows.push({
          merchantID,
          hours: {},
          summary: '',
          error: String(e),
        })
      }
    }

    const failed = rows.filter((r) => r.error)
    if (rows.length === 1) {
      const only = rows[0]!
      if (only.error) {
        return NextResponse.json(
          { success: false, message: only.error, merchantID: only.merchantID },
          { status: 500, headers }
        )
      }
      return NextResponse.json(
        {
          success: true,
          merchantID: only.merchantID,
          data: only.hours,
          summary: only.summary,
          status: only.status,
        },
        { headers }
      )
    }

    return NextResponse.json(
      {
        success: failed.length === 0,
        data: rows,
        message: failed.length ? `${failed.length}/${rows.length}_failed` : undefined,
      },
      { headers }
    )
  } catch (e) {
    return NextResponse.json({ success: false, message: String(e) }, { status: 500, headers })
  }
}
