import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TRAIN_DUE_DAYS,
  DEFAULT_VERIFY_DUE_DAYS,
  deriveOnboardingStatus,
  isJoinedWithinOnboardingWindow,
  isOnboardingHqAttention,
  onboardingDueDates,
  onboardingOverdueFlags,
  onboardingTrackFromJob,
  requiredTrainComplete,
  requiredVerifyPassed,
  shouldListOnboardingEmployee,
  trainProgress,
  type OnboardingCheckLike,
  type OnboardingItemLike,
} from '@/lib/employee-onboarding'

const kitchenItems: OnboardingItemLike[] = [
  { id: 1, track: 'kitchen', phase: 'train', required: true, useFlag: true },
  { id: 2, track: 'kitchen', phase: 'train', required: true, useFlag: true },
  { id: 3, track: 'kitchen', phase: 'verify', required: true, useFlag: true },
  { id: 4, track: 'service', phase: 'train', required: true, useFlag: true },
]

describe('onboardingTrackFromJob', () => {
  it('Kitchen / Service 만 트랙으로 본다', () => {
    expect(onboardingTrackFromJob('Kitchen')).toBe('kitchen')
    expect(onboardingTrackFromJob('service')).toBe('service')
    expect(onboardingTrackFromJob('Officer')).toBeNull()
  })
})

describe('isJoinedWithinOnboardingWindow', () => {
  it('입사 3개월 미만만 true', () => {
    expect(isJoinedWithinOnboardingWindow('2026-10-01', '2026-12-29')).toBe(true)
    expect(isJoinedWithinOnboardingWindow('2026-09-29', '2026-12-29')).toBe(false)
    expect(isJoinedWithinOnboardingWindow('2026-12-30', '2026-12-29')).toBe(false)
  })
})

describe('onboardingDueDates', () => {
  it('입사일 + 기본 기한(방콕 달력)', () => {
    expect(
      onboardingDueDates('2026-12-01', {
        trainDueDays: DEFAULT_TRAIN_DUE_DAYS,
        verifyDueDays: DEFAULT_VERIFY_DUE_DAYS,
      })
    ).toEqual({ trainDue: '2026-12-15', verifyDue: '2026-12-31' })
  })
})

describe('train / verify completion', () => {
  it('필수 교육은 done 또는 na 이면 완료', () => {
    const checks: OnboardingCheckLike[] = [
      { itemId: 1, result: 'done' },
      { itemId: 2, result: 'na' },
    ]
    expect(requiredTrainComplete(kitchenItems, checks, 'kitchen')).toBe(true)
    expect(trainProgress(kitchenItems, checks, 'kitchen')).toEqual({ done: 2, total: 2, pct: 100 })
  })

  it('확인 항목이 모두 done 이어야 합격', () => {
    expect(requiredVerifyPassed(kitchenItems, [{ itemId: 3, result: 'done' }], 'kitchen')).toBe(true)
    expect(requiredVerifyPassed(kitchenItems, [{ itemId: 3, result: 'fail' }], 'kitchen')).toBe(false)
  })
})

describe('deriveOnboardingStatus', () => {
  it('케이스 없으면 미시작', () => {
    expect(
      deriveOnboardingStatus({
        items: kitchenItems,
        checks: [],
        track: 'kitchen',
        hasCase: false,
      })
    ).toBe('not_started')
  })

  it('교육 완료 후 확인대기, 확인 실패면 재교육', () => {
    const trained: OnboardingCheckLike[] = [
      { itemId: 1, result: 'done' },
      { itemId: 2, result: 'done' },
    ]
    expect(
      deriveOnboardingStatus({
        items: kitchenItems,
        checks: trained,
        track: 'kitchen',
        hasCase: true,
      })
    ).toBe('pending_verify')
    expect(
      deriveOnboardingStatus({
        items: kitchenItems,
        checks: [...trained, { itemId: 3, result: 'fail' }],
        track: 'kitchen',
        hasCase: true,
      })
    ).toBe('retraining')
  })

  it('저장된 passed 는 유지', () => {
    expect(
      deriveOnboardingStatus({
        storedStatus: 'passed',
        items: kitchenItems,
        checks: [],
        track: 'kitchen',
        hasCase: true,
      })
    ).toBe('passed')
  })
})

describe('overdue and listing', () => {
  const settings = { trainDueDays: 14, verifyDueDays: 30 }

  it('교육 기한 다음날부터 교육 지연', () => {
    expect(
      onboardingOverdueFlags({
        status: 'in_training',
        joinYmd: '2026-12-01',
        todayYmd: '2026-12-16',
        settings,
      })
    ).toEqual({ trainOverdue: true, verifyOverdue: false })
    expect(
      onboardingOverdueFlags({
        status: 'pending_verify',
        joinYmd: '2026-12-01',
        todayYmd: '2026-12-16',
        settings,
      })
    ).toEqual({ trainOverdue: false, verifyOverdue: false })
  })

  it('확인대기 + 확인 기한 경과면 확인 지연', () => {
    expect(
      onboardingOverdueFlags({
        status: 'pending_verify',
        joinYmd: '2026-12-01',
        todayYmd: '2027-01-01',
        settings,
      }).verifyOverdue
    ).toBe(true)
  })

  it('본사 관심: 미시작·확인대기·재교육·지연', () => {
    expect(isOnboardingHqAttention({ status: 'not_started', trainOverdue: false, verifyOverdue: false })).toBe(
      true
    )
    expect(isOnboardingHqAttention({ status: 'in_training', trainOverdue: false, verifyOverdue: false })).toBe(
      false
    )
    expect(isOnboardingHqAttention({ status: 'in_training', trainOverdue: true, verifyOverdue: false })).toBe(true)
    expect(isOnboardingHqAttention({ status: 'passed', trainOverdue: false, verifyOverdue: false })).toBe(false)
  })

  it('3개월 지나도 미합격이면 목록에 남김', () => {
    expect(
      shouldListOnboardingEmployee({
        employmentActive: true,
        job: 'Kitchen',
        joinYmd: '2026-06-01',
        todayYmd: '2026-12-29',
        caseStatus: 'retraining',
      })
    ).toBe(true)
    expect(
      shouldListOnboardingEmployee({
        employmentActive: true,
        job: 'Kitchen',
        joinYmd: '2026-06-01',
        todayYmd: '2026-12-29',
        caseStatus: 'passed',
      })
    ).toBe(false)
  })
})
