'use client'

import * as React from 'react'
import {
  qrGuestHardwareBackKey,
  qrGuestShouldTrapHardwareBack,
  resolveQrGuestBackAction,
  type QrGuestBackAction,
  type QrGuestBackSnapshot,
} from '@/lib/qr-table-guest-hardware-back'

const HISTORY_FLAG = '__cmQrGuestBack'

/**
 * 시스템 뒤로가기 → resolveQrGuestBackAction 한 단계.
 * 트랩이 필요한 동안 history 항목 1개를 유지하고, 첫 화면에서는 제거해 이탈을 허용한다.
 */
export function useQrGuestHardwareBack(
  enabled: boolean,
  snapshot: QrGuestBackSnapshot,
  apply: (action: QrGuestBackAction) => void
): void {
  const snapshotRef = React.useRef(snapshot)
  snapshotRef.current = snapshot
  const applyRef = React.useRef(apply)
  applyRef.current = apply
  const trapArmedRef = React.useRef(false)
  const ignorePopRef = React.useRef(false)
  const key = qrGuestHardwareBackKey(snapshot)
  const shouldTrap = enabled && qrGuestShouldTrapHardwareBack(snapshot)

  React.useEffect(() => {
    if (!enabled || typeof window === 'undefined') return

    const onPopState = () => {
      if (ignorePopRef.current) {
        ignorePopRef.current = false
        return
      }
      trapArmedRef.current = false
      const action = resolveQrGuestBackAction(snapshotRef.current)
      if (action) applyRef.current(action)
    }

    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [enabled])

  React.useEffect(() => {
    if (!enabled || typeof window === 'undefined') return

    if (shouldTrap && !trapArmedRef.current) {
      window.history.pushState({ [HISTORY_FLAG]: 1 }, '')
      trapArmedRef.current = true
      return
    }

    if (!shouldTrap && trapArmedRef.current) {
      // 앱 내 ← 등으로 첫 화면이 됨 → 남은 트랩 엔트리 제거 (이탈은 다음 뒤로가기)
      ignorePopRef.current = true
      trapArmedRef.current = false
      window.history.back()
    }
  }, [enabled, shouldTrap, key])
}
