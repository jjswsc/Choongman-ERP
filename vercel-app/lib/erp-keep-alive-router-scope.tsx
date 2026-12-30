"use client"

import * as React from "react"
import { useParams } from "next/navigation"
import {
  createDevToolsInstrumentedPromise,
  NavigationPromisesContext,
  PathnameContext,
  ReadonlyURLSearchParams,
  SearchParamsContext,
  type NavigationPromises,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime"

/**
 * keep-alive 슬롯마다 usePathname/useSearchParams를 그 화면의 주소로 고정한다.
 *
 * Next 훅은 레이아웃 전역 주소를 본다. 숨긴 화면도 방금 연 메뉴의 쿼리를 받아
 * 탭·필터·조회 결과를 지운다. 슬롯 fullHref가 같으면 SearchParams 객체도 유지해
 * effect가 다시 돌지 않게 한다.
 *
 * 개발 모드에서 Next는 NavigationPromisesContext의 fulfilled promise를 use()한다.
 * 컨텍스트를 null로 비우면 페이지 InnerLayoutRouter가 `{ ...null }`로 중첩 promise를
 * 다시 만들고 searchParams가 빠져 `use(): undefined`로 화면이 죽는다.
 * 슬롯 주소로 이미 완료된 promise를 넣어 숨긴 화면이 전역 내비게이션 Suspense에
 * 묶이지 않게 한다.
 */
export function ErpKeepAliveRouterScope({
  fullHref,
  children,
}: {
  fullHref: string
  children: React.ReactNode
}) {
  const liveParams = useParams()
  const route = React.useMemo(() => {
    const q = fullHref.indexOf("?")
    const pathname = (q >= 0 ? fullHref.slice(0, q) : fullHref) || "/"
    const search = q >= 0 ? fullHref.slice(q + 1) : ""
    return {
      pathname,
      searchParams: new URLSearchParams(search),
    }
  }, [fullHref])

  const navigationPromises = React.useMemo<NavigationPromises>(() => {
    const readonlySearchParams = new ReadonlyURLSearchParams(route.searchParams)
    return {
      pathname: createDevToolsInstrumentedPromise("usePathname", route.pathname),
      searchParams: createDevToolsInstrumentedPromise("useSearchParams", readonlySearchParams),
      params: createDevToolsInstrumentedPromise("useParams", liveParams ?? {}),
    }
  }, [route, liveParams])

  return (
    <NavigationPromisesContext.Provider value={navigationPromises}>
      <PathnameContext.Provider value={route.pathname}>
        <SearchParamsContext.Provider value={route.searchParams}>
          {children}
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </NavigationPromisesContext.Provider>
  )
}
