'use client'

import { useRouter } from 'next/navigation'
import { ArrowLeft, Home } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLang } from '@/lib/lang-context'
import { useT } from '@/lib/i18n'
import { navigatePosOfflineAware } from '@/lib/pos-offline-nav'

/** POS 관리 화면 공통: 뒤로가기 + 홈. 상단 바를 숨겨도 페이지에서 이동할 수 있다. */
export function PosManageNavButtons({ className }: { className?: string }) {
  const router = useRouter()
  const t = useT(useLang().lang)

  const goBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back()
      return
    }
    navigatePosOfflineAware('/pos', (p) => router.push(p))
  }

  return (
    <div className={className ?? 'flex shrink-0 items-center gap-2'}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 gap-1.5"
        title={t('posBack') || '뒤로가기'}
        onClick={goBack}
      >
        <ArrowLeft className="h-4 w-4" />
        <span className="hidden sm:inline">{t('posBack') || '뒤로가기'}</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 gap-1.5"
        title={t('posHome') || '포스 첫 화면'}
        onClick={() => navigatePosOfflineAware('/pos', (p) => router.push(p))}
      >
        <Home className="h-4 w-4" />
        <span className="hidden sm:inline">{t('posHome') || '홈'}</span>
      </Button>
    </div>
  )
}
