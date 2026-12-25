/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  isAppleMobilePrintBrowser,
  openBrowserPrintWindow,
  shouldAutoPrintBrowserWindow,
  wrapHtmlForBrowserPrint,
  writeHtmlToPrintWindow,
} from "@/lib/print-html-browser-window"

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe("isAppleMobilePrintBrowser", () => {
  it("detects iPhone, iPad, and iPadOS desktop UA", () => {
    expect(isAppleMobilePrintBrowser({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" })).toBe(true)
    expect(isAppleMobilePrintBrowser({ userAgent: "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)" })).toBe(true)
    expect(
      isAppleMobilePrintBrowser({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        platform: "MacIntel",
        maxTouchPoints: 5,
      })
    ).toBe(true)
  })

  it("does not treat desktop Mac, Windows, or Android as Apple mobile", () => {
    expect(
      isAppleMobilePrintBrowser({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        platform: "MacIntel",
        maxTouchPoints: 0,
      })
    ).toBe(false)
    expect(isAppleMobilePrintBrowser({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" })).toBe(false)
    expect(isAppleMobilePrintBrowser({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)" })).toBe(false)
  })
})

describe("shouldAutoPrintBrowserWindow", () => {
  it("skips auto print on iPad so the preview stays open for a tap", () => {
    expect(shouldAutoPrintBrowserWindow({ userAgent: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)" })).toBe(false)
    expect(shouldAutoPrintBrowserWindow({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" })).toBe(true)
  })
})

describe("wrapHtmlForBrowserPrint", () => {
  it("injects a Print button and keeps the packing list body", () => {
    const wrapped = wrapHtmlForBrowserPrint(
      "<!DOCTYPE html><html><head><title>Packing List</title></head><body><h2>Packing List - Store</h2></body></html>",
      { print: "Print", close: "Close", hint: "Tap Print" }
    )
    expect(wrapped).toContain('id="cm-browser-print-btn"')
    expect(wrapped).toContain(">Print</button>")
    expect(wrapped).toContain("Packing List - Store")
    expect(wrapped).toContain("viewport")
    expect(wrapped).toContain("window.print()")
  })

  it("escapes toolbar labels", () => {
    const wrapped = wrapHtmlForBrowserPrint("<html><head></head><body>x</body></html>", {
      print: '<Print>',
      close: "Close & Exit",
    })
    expect(wrapped).toContain("&lt;Print&gt;")
    expect(wrapped).toContain("Close &amp; Exit")
  })
})

describe("openBrowserPrintWindow", () => {
  it("opens about:blank without closing it", () => {
    const fake = { closed: false } as unknown as Window
    const open = vi.spyOn(window, "open").mockReturnValue(fake)
    expect(openBrowserPrintWindow()).toBe(fake)
    expect(open).toHaveBeenCalledWith("about:blank", "_blank")
  })

  it("returns null when the popup is blocked", () => {
    vi.spyOn(window, "open").mockReturnValue(null)
    expect(openBrowserPrintWindow()).toBeNull()
  })
})

describe("writeHtmlToPrintWindow", () => {
  function makePrintWindow() {
    const doc = {
      open: vi.fn(),
      write: vi.fn(),
      close: vi.fn(),
    }
    const printWindow = {
      closed: false,
      document: doc,
      focus: vi.fn(),
      print: vi.fn(),
      close: vi.fn(),
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    }
    return printWindow as unknown as Window & {
      document: typeof doc
      print: ReturnType<typeof vi.fn>
      close: ReturnType<typeof vi.fn>
    }
  }

  it("writes HTML and does not close the window after print", () => {
    vi.useFakeTimers()
    const printWindow = makePrintWindow()
    expect(writeHtmlToPrintWindow(printWindow, "<html><body>list</body></html>", { autoPrint: true, autoPrintDelayMs: 250 })).toBe(
      true
    )
    expect(printWindow.document.write).toHaveBeenCalledWith("<html><body>list</body></html>")
    expect(printWindow.close).not.toHaveBeenCalled()
    vi.advanceTimersByTime(250)
    expect(printWindow.print).toHaveBeenCalledTimes(1)
    expect(printWindow.close).not.toHaveBeenCalled()
  })

  it("does not auto print on iPad-style preview", () => {
    vi.useFakeTimers()
    const printWindow = makePrintWindow()
    writeHtmlToPrintWindow(printWindow, "<html><body>list</body></html>", { autoPrint: false })
    vi.advanceTimersByTime(1000)
    expect(printWindow.print).not.toHaveBeenCalled()
    expect(printWindow.close).not.toHaveBeenCalled()
  })
})
