import { describe, expect, it } from 'vitest'
import { resolvePosOwnStoreCode } from '@/lib/pos-own-store-code'

describe('resolvePosOwnStoreCode', () => {
  it('uses the logged-in store when request store is empty', () => {
    expect(resolvePosOwnStoreCode({ requested: '', authStore: 'CM Silom' })).toEqual({
      storeCode: 'CM Silom',
    })
  })

  it('accepts the same store even with tenant prefix or different case', () => {
    expect(
      resolvePosOwnStoreCode({ requested: 'cm silom', authStore: 'CM Silom' })
    ).toEqual({ storeCode: 'CM Silom' })
  })

  it('rejects another store', () => {
    expect(
      resolvePosOwnStoreCode({ requested: 'CM Other', authStore: 'CM Silom' })
    ).toEqual({
      error: '자기 매장의 메뉴만 변경할 수 있습니다.',
      status: 403,
    })
  })

  it('requires a logged-in store', () => {
    expect(resolvePosOwnStoreCode({ requested: 'CM Silom', authStore: '' })).toEqual({
      error: 'storeCode required',
      status: 400,
    })
  })

  it('lets HQ pick a real store', () => {
    expect(
      resolvePosOwnStoreCode({
        requested: 'CM Silom',
        authStore: 'CM Office',
        role: 'officer',
      })
    ).toEqual({ storeCode: 'CM Silom' })
  })

  it('asks HQ to pick a store instead of using CM Office', () => {
    expect(
      resolvePosOwnStoreCode({
        requested: '',
        authStore: 'CM Office',
        role: 'officer',
      })
    ).toEqual({
      error: '매장을 먼저 선택해 주세요.',
      status: 400,
    })
  })
})
