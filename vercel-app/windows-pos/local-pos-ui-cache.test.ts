import { createRequire } from 'module'
import fs from 'fs'
import os from 'os'
import path from 'path'

const require = createRequire(import.meta.url)
const cache = require('./local-pos-ui-cache.js') as {
  shouldCachePosUiRequest: (opts: { url: string; method?: string; origin: string }) => boolean
  shouldBypassToNetwork: (opts: { url: string; origin: string }) => boolean
  cacheRequestKey: (url: string, headers: Record<string, string>) => string
  readCachedResponseForRequest: (
    root: string,
    slot: string,
    url: string,
    headers: Record<string, string>
  ) => { body: Buffer } | null
  extractStaticAssetPaths: (html: string) => string[]
  writeCachedResponse: (
    root: string,
    slot: string,
    key: string,
    payload: { url: string; status: number; headers: Record<string, string>; body: Buffer }
  ) => void
  readCachedResponse: (root: string, slot: string, key: string) => { body: Buffer } | null
  slotHasLoginAndTerminal: (root: string, slot: string) => boolean
}

describe('local-pos-ui-cache', () => {
  const origin = 'https://choongman-erp.vercel.app'

  it('caches POS documents and static assets, not API', () => {
    expect(cache.shouldCachePosUiRequest({ url: `${origin}/pos/login`, origin })).toBe(true)
    expect(cache.shouldCachePosUiRequest({ url: `${origin}/_next/static/chunk.js`, origin })).toBe(true)
    expect(cache.shouldCachePosUiRequest({ url: `${origin}/api/savePosOrder`, origin })).toBe(false)
    expect(cache.shouldBypassToNetwork({ url: `${origin}/api/getPosOrders`, origin })).toBe(true)
    expect(cache.shouldBypassToNetwork({ url: `${origin}/admin/members`, origin })).toBe(true)
  })

  it('separates RSC cache keys from HTML keys', () => {
    const html = cache.cacheRequestKey(`${origin}/pos/terminal`, {})
    const rsc = cache.cacheRequestKey(`${origin}/pos/terminal`, { RSC: '1' })
    expect(html).not.toBe(rsc)
  })

  it('ignores boot and hub query params in cache keys', () => {
    const plain = cache.cacheRequestKey(`${origin}/pos/login`, {})
    const boot = cache.cacheRequestKey(`${origin}/pos/login?offlineBootV2=1`, {})
    const hub = cache.cacheRequestKey(`${origin}/pos/login?hubToken=abc`, {})
    expect(boot).toBe(plain)
    expect(hub).toBe(plain)
  })

  it('matches Next RSC navigations that add _rsc and next-url', () => {
    const warmed = cache.cacheRequestKey(`${origin}/pos/terminal`, { RSC: '1', Accept: 'text/x-component' })
    const nav = cache.cacheRequestKey(`${origin}/pos/terminal?_rsc=abc`, {
      RSC: '1',
      Accept: 'text/x-component',
      'Next-Url': '/pos/login',
    })
    expect(nav).toBe(warmed)
  })

  it('falls back by path without mixing other queries or RSC bodies', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-pos-ui-fb-'))
    const htmlKey = cache.cacheRequestKey(`${origin}/pos/order?table=A`, {})
    cache.writeCachedResponse(root, 'active', htmlKey, {
      url: `${origin}/pos/order?table=A`,
      status: 200,
      headers: { 'content-type': 'text/html' },
      body: Buffer.from('<html>A</html>'),
    })
    const rscKey = cache.cacheRequestKey(`${origin}/pos/order?table=A`, { RSC: '1', Accept: 'text/x-component' })
    cache.writeCachedResponse(root, 'active', rscKey, {
      url: `${origin}/pos/order?table=A`,
      status: 200,
      headers: { 'content-type': 'text/x-component' },
      body: Buffer.from('rsc-A'),
    })
    const htmlHit = cache.readCachedResponseForRequest(root, 'active', `${origin}/pos/order?table=A&offlineBootV2=1`, {})
    expect(htmlHit?.body.toString('utf8')).toBe('<html>A</html>')
    const otherTable = cache.readCachedResponseForRequest(root, 'active', `${origin}/pos/order?table=B`, {})
    expect(otherTable).toBeNull()
    const rscHit = cache.readCachedResponseForRequest(root, 'active', `${origin}/pos/order?table=A&_rsc=zz`, {
      RSC: '1',
      Accept: 'text/x-component',
    })
    expect(rscHit?.body.toString('utf8')).toBe('rsc-A')
    fs.rmSync(root, { recursive: true, force: true })
  })

  it('extracts hashed Next assets from HTML', () => {
    const paths = cache.extractStaticAssetPaths(
      '<script src="/_next/static/chunks/app.js"></script><link href="/_next/static/css/app.css"/>'
    )
    expect(paths).toContain('/_next/static/chunks/app.js')
    expect(paths).toContain('/_next/static/css/app.css')
  })

  it('round-trips a cached response on disk', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-pos-ui-'))
    const key = cache.cacheRequestKey(`${origin}/pos/login`, {})
    cache.writeCachedResponse(root, 'active', key, {
      url: `${origin}/pos/login`,
      status: 200,
      headers: { 'content-type': 'text/html' },
      body: Buffer.from('<html>login</html>'),
    })
    const hit = cache.readCachedResponse(root, 'active', key)
    expect(hit?.body.toString('utf8')).toBe('<html>login</html>')
    fs.rmSync(root, { recursive: true, force: true })
  })
})
