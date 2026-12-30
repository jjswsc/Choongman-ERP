// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { useSearchParams } from "next/navigation"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { NavigationPromisesContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime"
import { ErpKeepAliveRouterScope } from "@/lib/erp-keep-alive-router-scope"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Next InnerLayoutRouter처럼 부모 NavigationPromises를 펼쳐 다시 제공한다 */
function NestedLayoutPromises({ children }: { children: React.ReactNode }) {
  const parent = React.useContext(NavigationPromisesContext)
  const nested = React.useMemo(() => {
    if (!parent) {
      return { selectedLayoutSegmentPromises: new Map() } as never
    }
    return { ...parent }
  }, [parent])
  return React.createElement(NavigationPromisesContext.Provider, { value: nested }, children)
}

function SearchParamsProbe() {
  const searchParams = useSearchParams()
  const tab = searchParams.get("tab") || ""
  return React.createElement("span", { "data-tab": tab }, tab || "none")
}

describe("ErpKeepAliveRouterScope", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it("페이지 InnerLayoutRouter가 promise를 다시 펼쳐도 useSearchParams가 슬롯 쿼리를 읽는다", () => {
    act(() => {
      root.render(
        React.createElement(
          ErpKeepAliveRouterScope,
          { fullHref: "/admin/employees?tab=new-hire" },
          React.createElement(NestedLayoutPromises, null, React.createElement(SearchParamsProbe))
        )
      )
    })
    expect(container.querySelector("[data-tab]")?.getAttribute("data-tab")).toBe("new-hire")
  })
})
