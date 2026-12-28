import { describe, expect, it } from 'vitest'
import { newPosWriteIdempotencyKey, readIdempotencyKeyFromHeaders } from '@/lib/pos-write-idempotency'
import { isPosLocalClientOrderNo, isPosSyntheticQueueOrderId } from '@/lib/pos-order-server-id'

describe('pos write idempotency', () => {
  it('makes a unique key per call', () => {
    const a = newPosWriteIdempotencyKey('upd-12')
    const b = newPosWriteIdempotencyKey('upd-12')
    expect(a.startsWith('upd-12-')).toBe(true)
    expect(a).not.toBe(b)
  })

  it('reads the idempotency header', () => {
    expect(readIdempotencyKeyFromHeaders({ 'X-Idempotency-Key': 'abc' })).toBe('abc')
  })
})

describe('offline dine-in order ids', () => {
  it('treats queued local order numbers and synthetic ids as local', () => {
    expect(isPosLocalClientOrderNo('pos-123')).toBe(true)
    expect(isPosLocalClientOrderNo('LOCAL-9')).toBe(true)
    expect(isPosSyntheticQueueOrderId(-1000000123)).toBe(true)
    expect(isPosSyntheticQueueOrderId(88)).toBe(false)
  })
})
