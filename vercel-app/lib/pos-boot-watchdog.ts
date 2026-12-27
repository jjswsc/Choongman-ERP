/**
 * POS HTML은 받았는데 JS 청크가 안 떠서 SSR 스피너(「POS에 들어가는 중…」)만 남는 경우용.
 * React가 안 돌면 PosLayoutClient의 스피너 복구도, 셸의 흰 화면 감지(글자가 있어서 통과)도 못 잡는다.
 * 그래서 청크와 무관한 인라인 스크립트가 직접 본다.
 */

/** PosLayoutClient 마운트 시 true. 인라인 스크립트가 이 값으로 부팅 성공을 판단한다. */
export const POS_CLIENT_BOOTED_FLAG = "__cmPosClientBooted"

/** 매장 Wi-Fi에서 첫 진입 청크를 받는 시간보다 넉넉하게 */
export const POS_BOOT_WATCHDOG_MS = 30_000

/** 복구 후에도 안 뜨면 반복 새로고침하지 않는다(앱 재시작에도 유지되게 localStorage). */
export const POS_BOOT_WATCHDOG_COOLDOWN_MS = 10 * 60_000

export const POS_BOOT_WATCHDOG_LAST_AT_KEY = "cm_pos_boot_watchdog_at"

export function markPosClientBooted(): void {
  if (typeof window === "undefined") return
  ;(window as unknown as Record<string, unknown>)[POS_CLIENT_BOOTED_FLAG] = true
}

export function shouldRunPosBootWatchdogRecovery(opts: {
  booted: boolean
  navigatorOnLine: boolean | null
  lastRecoveryAt: number
  now: number
}): boolean {
  if (opts.booted) return false
  if (opts.navigatorOnLine === false) return false
  const last = Number(opts.lastRecoveryAt) || 0
  if (last > 0 && opts.now - last < POS_BOOT_WATCHDOG_COOLDOWN_MS) return false
  return true
}

/** SW 프리캐시·POS 문서 캐시·정적 청크 캐시 — 옛 HTML이 옛 청크를 가리키는 조합을 걷어 낸다. */
export function isPosBootStaleCacheName(cacheName: string): boolean {
  return /serwist|workbox|precache|next-static|start-url|pos-login-document|pos-terminal-document/i.test(
    String(cacheName || "")
  )
}

/**
 * 하이브리드: 셸 `resetCacheAndReload({ silent: true })` — 직원 Ctrl+Shift+R과 같음(HTTP 캐시까지).
 *   셸이 오프라인이면 스스로 캐시 재열기만 하므로 웹 쪽에서 더 지우지 않는다.
 * 그 외(PWA·Android): `/api/online-probe`가 응답할 때만 SW 해제·캐시 삭제 후 새로고침.
 *   인터넷이 없는데 SW를 지우면 오프라인 셸까지 잃는다.
 */
export function posBootWatchdogInlineScript(): string {
  const flag = JSON.stringify(POS_CLIENT_BOOTED_FLAG)
  const key = JSON.stringify(POS_BOOT_WATCHDOG_LAST_AT_KEY)
  return `(function(){try{var F=${flag},K=${key},C=${POS_BOOT_WATCHDOG_COOLDOWN_MS};var web=function(){var done=function(){location.reload()};var ctrl=typeof AbortController==="function"?new AbortController():null;var t=setTimeout(function(){if(ctrl)ctrl.abort()},5000);fetch("/api/online-probe?t="+Date.now(),{cache:"no-store",signal:ctrl?ctrl.signal:undefined}).then(function(r){clearTimeout(t);if(!r||!r.ok)return;var sw=navigator.serviceWorker;var jobs=[];if(sw&&sw.getRegistrations)jobs.push(sw.getRegistrations().then(function(rs){return Promise.all(rs.map(function(x){return x.unregister()}))}));if(self.caches&&caches.keys)jobs.push(caches.keys().then(function(ks){return Promise.all(ks.filter(function(n){return /serwist|workbox|precache|next-static|start-url|pos-login-document|pos-terminal-document/i.test(n)}).map(function(n){return caches.delete(n)}))}));return Promise.all(jobs).then(done,done)},function(){clearTimeout(t)})};setTimeout(function(){try{if(window[F])return;if(navigator.onLine===false)return;var now=Date.now(),last=0;try{last=Number(localStorage.getItem(K))||0}catch(e){}if(last>0&&now-last<C)return;try{localStorage.setItem(K,String(now))}catch(e){}var s=window.cmPosShell;if(s&&typeof s.resetCacheAndReload==="function"){Promise.resolve().then(function(){return s.resetCacheAndReload({silent:true})}).then(function(r){if(!r)web()},web);return}web()}catch(e){}},${POS_BOOT_WATCHDOG_MS})}catch(e){}})();`
}
