import { describe, expect, it } from 'vitest'
import { emptyInfluencerProfileFields, parseInfluencerSheetRows } from './marketing-influencer-sheet-import'
import {
  buildInfluencerProfileExportAoa,
  influencerRosterExportFilename,
  INFLUENCER_PIPELINE_SHEET_LABEL,
} from './marketing-influencer-profile-export'

const STORES = ['CM Ekkamai', 'CM MBK', 'CM Union Mall']

describe('buildInfluencerProfileExportAoa', () => {
  it('내보낸 행을 시트 가져오기로 다시 읽는다', () => {
    const profile = {
      ...emptyInfluencerProfileFields(),
      displayName: 'เงินจ๋าขอลาก่อน',
      contentCategories: ['อาหาร', 'รีวิว'],
      tiktokUrl: 'https://www.tiktok.com/@goodbyemoney',
      tiktokHandle: 'goodbyemoney',
      tiktokFollowers: 138600,
      instagramUrl: 'https://www.instagram.com/goodbyemoney_official',
      instagramHandle: 'goodbyemoney_official',
      instagramFollowers: 22300,
      contact: 'line: @goodbye_money',
      contactName: 'มิน',
      contactPhone: '0812345678',
      rateTiktok: '28k+VAT',
      rateMinThb: 28000,
      preferredStore: 'CM Ekkamai',
      rateInquiredAt: '2026-08-13',
      pipelineStatus: 'not_selected' as const,
      note: '메모',
      uploadCount: 2,
      lastUpload: '2026-12-01',
    }
    const aoa = buildInfluencerProfileExportAoa([profile])
    expect(aoa[0]?.[1]).toBe('ชื่ออินฟลู / ชื่อช่อง')
    expect(aoa[1]?.[18]).toBe(INFLUENCER_PIPELINE_SHEET_LABEL.not_selected)

    const parsed = parseInfluencerSheetRows(aoa, STORES)
    expect(parsed.profiles).toHaveLength(1)
    const a = parsed.profiles[0]!
    expect(a.displayName).toBe(profile.displayName)
    expect(a.tiktokHandle).toBe('goodbyemoney')
    expect(a.tiktokFollowers).toBe(138600)
    expect(a.instagramHandle).toBe('goodbyemoney_official')
    expect(a.contact).toBe(profile.contact)
    expect(a.rateMinThb).toBe(28000)
    expect(a.preferredStore).toBe('CM Ekkamai')
    expect(a.rateInquiredAt).toBe('2026-08-13')
    expect(a.pipelineStatus).toBe('not_selected')
    expect(a.note).toBe('메모')
    expect(a.contentCategories).toEqual(['อาหาร', 'รีวิว'])
  })

  it('파일명에 방콕 날짜를 붙인다', () => {
    expect(influencerRosterExportFilename('2026-12-21')).toBe('influencer-roster-20261221.xlsx')
  })
})
