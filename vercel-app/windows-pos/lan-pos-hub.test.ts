import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const hub = require('./lan-pos-hub.js') as {
  syntheticHubOrderId: (localOrderNo: string, createdAt: number) => number
  lanIPv4Addresses: () => string[]
}

describe('lan-pos-hub', () => {
  it('makes a stable negative id for a local order', () => {
    const a = hub.syntheticHubOrderId('pos-abc', 1000)
    const b = hub.syntheticHubOrderId('pos-abc', 1000)
    expect(a).toBe(b)
    expect(a).toBeLessThan(0)
  })
})
