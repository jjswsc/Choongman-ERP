import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  POS_BOOT_WATCHDOG_COOLDOWN_MS,
  POS_BOOT_WATCHDOG_LAST_AT_KEY,
  POS_BOOT_WATCHDOG_MS,
  POS_CLIENT_BOOTED_FLAG,
  isPosBootStaleCacheName,
  posBootWatchdogInlineScript,
  shouldRunPosBootWatchdogRecovery,
} from '@/lib/pos-boot-watchdog'

const now = 1_800_000_000_000

describe('shouldRunPosBootWatchdogRecovery', () => {
  it('recovers when the client never booted and the device is online', () => {
    expect(
      shouldRunPosBootWatchdogRecovery({ booted: false, navigatorOnLine: true, lastRecoveryAt: 0, now })
    ).toBe(true)
  })

  it('does nothing once PosLayoutClient mounted', () => {
    expect(
      shouldRunPosBootWatchdogRecovery({ booted: true, navigatorOnLine: true, lastRecoveryAt: 0, now })
    ).toBe(false)
  })

  it('keeps the offline shell when the browser reports offline', () => {
    expect(
      shouldRunPosBootWatchdogRecovery({ booted: false, navigatorOnLine: false, lastRecoveryAt: 0, now })
    ).toBe(false)
  })

  it('does not loop within the cooldown window', () => {
    expect(
      shouldRunPosBootWatchdogRecovery({
        booted: false,
        navigatorOnLine: true,
        lastRecoveryAt: now - POS_BOOT_WATCHDOG_COOLDOWN_MS + 1000,
        now,
      })
    ).toBe(false)
    expect(
      shouldRunPosBootWatchdogRecovery({
        booted: false,
        navigatorOnLine: true,
        lastRecoveryAt: now - POS_BOOT_WATCHDOG_COOLDOWN_MS - 1000,
        now,
      })
    ).toBe(true)
  })
})

describe('isPosBootStaleCacheName', () => {
  it('targets SW precache and POS document caches but keeps warm API caches', () => {
    expect(isPosBootStaleCacheName('serwist-precache-v2-https://choongman-erp.vercel.app/')).toBe(true)
    expect(isPosBootStaleCacheName('next-static-build-assets-v3')).toBe(true)
    expect(isPosBootStaleCacheName('pos-login-document')).toBe(true)
    expect(isPosBootStaleCacheName('pos-terminal-document')).toBe(true)
    expect(isPosBootStaleCacheName('pos-warm-get-apis')).toBe(false)
    expect(isPosBootStaleCacheName('erp-warm-get-apis')).toBe(false)
  })
})

describe('posBootWatchdogInlineScript', () => {
  const src = posBootWatchdogInlineScript()

  it('is valid standalone JavaScript without React', () => {
    expect(() => new Function(src)).not.toThrow()
    expect(src).not.toContain('React')
  })

  it('uses the shared flag, key and timing', () => {
    expect(src).toContain(JSON.stringify(POS_CLIENT_BOOTED_FLAG))
    expect(src).toContain(JSON.stringify(POS_BOOT_WATCHDOG_LAST_AT_KEY))
    expect(src).toContain(String(POS_BOOT_WATCHDOG_MS))
    expect(src).toContain(String(POS_BOOT_WATCHDOG_COOLDOWN_MS))
  })

  it('prefers the hybrid shell silent reset and probes the network before wiping the SW', () => {
    expect(src).toContain('resetCacheAndReload({silent:true})')
    expect(src).toContain('/api/online-probe')
    expect(src).toContain('unregister')
  })

  it('wipes the same cache names as isPosBootStaleCacheName', () => {
    expect(src).toContain('serwist|workbox|precache|next-static|start-url|pos-login-document|pos-terminal-document')
  })
})

describe('posBootWatchdogInlineScript runtime', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function setup(opts: { booted?: boolean; onLine?: boolean; lastAt?: string | null }) {
    vi.useFakeTimers()
    const store = new Map<string, string>()
    if (opts.lastAt != null) store.set(POS_BOOT_WATCHDOG_LAST_AT_KEY, opts.lastAt)
    const resetCacheAndReload = vi.fn(async () => ({ ok: true }))
    const win: Record<string, unknown> = { cmPosShell: { resetCacheAndReload } }
    if (opts.booted) win[POS_CLIENT_BOOTED_FLAG] = true
    vi.stubGlobal('window', win)
    vi.stubGlobal('navigator', { onLine: opts.onLine ?? true })
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    })
    new Function(posBootWatchdogInlineScript())()
    return { resetCacheAndReload, store }
  }

  it('asks the hybrid shell for a silent reset when the client never booted', async () => {
    const { resetCacheAndReload, store } = setup({})
    await vi.advanceTimersByTimeAsync(POS_BOOT_WATCHDOG_MS - 1)
    expect(resetCacheAndReload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(resetCacheAndReload).toHaveBeenCalledWith({ silent: true })
    expect(Number(store.get(POS_BOOT_WATCHDOG_LAST_AT_KEY))).toBeGreaterThan(0)
  })

  it('stays quiet when the client booted', async () => {
    const { resetCacheAndReload } = setup({ booted: true })
    await vi.advanceTimersByTimeAsync(POS_BOOT_WATCHDOG_MS + 1000)
    expect(resetCacheAndReload).not.toHaveBeenCalled()
  })

  it('stays quiet offline and inside the cooldown', async () => {
    const offline = setup({ onLine: false })
    await vi.advanceTimersByTimeAsync(POS_BOOT_WATCHDOG_MS + 1000)
    expect(offline.resetCacheAndReload).not.toHaveBeenCalled()
    vi.useRealTimers()
    vi.unstubAllGlobals()

    const recent = setup({ lastAt: String(Date.now()) })
    await vi.advanceTimersByTimeAsync(POS_BOOT_WATCHDOG_MS + 1000)
    expect(recent.resetCacheAndReload).not.toHaveBeenCalled()
  })
})
