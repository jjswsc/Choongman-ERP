/** POS 수정·상태 변경 라이브 호출용 멱등 키. 큐 재전송은 저장된 헤더를 그대로 쓴다. */

export function newPosWriteIdempotencyKey(prefix: string): string {
  const p = String(prefix || 'pos-write').trim() || 'pos-write'
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${p}-${crypto.randomUUID()}`
    }
  } catch {
    /* ignore */
  }
  return `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}

export function readIdempotencyKeyFromHeaders(headers: HeadersInit | undefined): string {
  if (!headers) return ''
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return String(headers.get('X-Idempotency-Key') || headers.get('x-idempotency-key') || '').trim()
  }
  if (Array.isArray(headers)) {
    for (const [k, v] of headers) {
      if (String(k).toLowerCase() === 'x-idempotency-key') return String(v || '').trim()
    }
    return ''
  }
  const o = headers as Record<string, string>
  for (const key of Object.keys(o)) {
    if (key.toLowerCase() === 'x-idempotency-key') return String(o[key] || '').trim()
  }
  return ''
}
