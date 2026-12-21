/**
 * 인플루언서 명부 → INFLUENCER_DB 호환 xlsx 행. 순수 함수.
 * 앞쪽 열은 시트 가져오기와 같은 헤더라 다시 올릴 수 있다.
 */
import type { InfluencerPipelineStatus } from './marketing-influencer-profile'
import type { InfluencerProfileFields } from './marketing-influencer-sheet-import'

/** 구글 시트 INFLUENCER_DB 헤더(가져오기 탐지와 맞춤) */
export const INFLUENCER_DB_EXPORT_HEADERS = [
  'ลำดับ',
  'ชื่ออินฟลู / ชื่อช่อง',
  'ประเภทคอนเทนต์',
  'TikTok',
  'ผู้ติดตาม TikTok',
  'Instagram',
  'ผู้ติดตาม Instagram',
  'Facebook',
  'ผู้ติดตาม Facebook',
  'ช่องทางติดต่อ',
  'เรท TikTok',
  'เรท Instagram',
  'เรท Facebook',
  'เรทแพ็กเกจ',
  'รายละเอียดที่รวมในราคา',
  'ค่าใช้จ่ายเพิ่มเติม',
  'พื้นที่รับงาน',
  'วันที่สอบถามเรท',
  'สถานะ =',
  'Rate Card / ลิงก์เอกสาร',
  'หมายเหตุ',
] as const

/** ERP 전용 추가 열 — 가져오기는 헤더로 무시 */
export const INFLUENCER_DB_EXPORT_EXTRA_HEADERS = [
  'ชื่อผู้ติดต่อ',
  'เบอร์โทร',
  'เรทต่ำสุด (THB)',
  'จำนวนโพสต์',
  'โพสต์ล่าสุด',
  'TikTok handle',
  'Instagram handle',
] as const

export const INFLUENCER_PIPELINE_SHEET_LABEL: Record<InfluencerPipelineStatus, string> = {
  waiting: 'รอข้อมูล',
  interested: 'สนใจ',
  got_rate: 'ได้เรทแล้ว',
  high_rate: 'เรทสูง',
  hired: 'จ้าง',
  not_selected: 'ไม่เลือก',
  no_reply: 'ไม่ตอบ',
  unavailable: 'ไม่สะดวกรับงาน',
}

export type InfluencerProfileExportInput = InfluencerProfileFields & {
  uploadCount?: number
  lastUpload?: string
}

function cellNum(n: number | null | undefined): number | '' {
  return n == null || !Number.isFinite(n) ? '' : n
}

export function influencerProfileExportHeaders(): string[] {
  return [...INFLUENCER_DB_EXPORT_HEADERS, ...INFLUENCER_DB_EXPORT_EXTRA_HEADERS]
}

export function influencerProfileToExportRow(p: InfluencerProfileExportInput, seq: number): (string | number)[] {
  return [
    seq,
    p.displayName,
    p.contentCategories.join(', '),
    p.tiktokUrl,
    cellNum(p.tiktokFollowers),
    p.instagramUrl,
    cellNum(p.instagramFollowers),
    p.facebookUrl,
    cellNum(p.facebookFollowers),
    p.contact,
    p.rateTiktok,
    p.rateInstagram,
    p.rateFacebook,
    p.ratePackage,
    p.rateIncludes,
    p.extraCost,
    p.preferredStore,
    p.rateInquiredAt || '',
    INFLUENCER_PIPELINE_SHEET_LABEL[p.pipelineStatus] || p.pipelineStatus,
    p.rateCardUrl,
    p.note,
    p.contactName,
    p.contactPhone,
    cellNum(p.rateMinThb),
    p.uploadCount ?? 0,
    p.lastUpload || '',
    p.tiktokHandle,
    p.instagramHandle,
  ]
}

export function buildInfluencerProfileExportAoa(rows: InfluencerProfileExportInput[]): (string | number)[][] {
  return [influencerProfileExportHeaders(), ...rows.map((p, i) => influencerProfileToExportRow(p, i + 1))]
}

export function influencerRosterExportFilename(ymd: string): string {
  const compact = ymd.replace(/-/g, '')
  return `influencer-roster-${compact || 'export'}.xlsx`
}
