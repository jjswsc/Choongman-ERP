/**
 * A4 문서(패킹리스트 등) 브라우저 인쇄.
 * iOS/iPadOS Safari는 print()가 바로 반환되고, 이어서 창을 닫으면 인쇄 시트가 사라진다.
 * 미리보기 창을 유지하고, 사용자가 Print를 누를 수 있게 한다.
 */

export type BrowserPrintNavigator = {
  userAgent?: string
  platform?: string
  maxTouchPoints?: number
}

export type BrowserPrintToolbarLabels = {
  print: string
  close: string
  hint?: string
}

export type WriteHtmlToPrintWindowOptions = {
  /** false면 자동 print()를 호출하지 않고 미리보기+Print 버튼만 둔다. 기본: Apple 모바일이 아니면 true */
  autoPrint?: boolean
  autoPrintDelayMs?: number
}

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/** iPhone/iPad 및 iPadOS(데스크톱 UA + 터치) */
export function isAppleMobilePrintBrowser(
  nav: BrowserPrintNavigator | null | undefined = typeof navigator === "undefined" ? null : navigator
): boolean {
  if (!nav) return false
  const ua = String(nav.userAgent || "")
  if (/iPad|iPhone|iPod/i.test(ua)) return true
  const platform = String(nav.platform || "")
  const touchPoints = Number(nav.maxTouchPoints || 0)
  return platform === "MacIntel" && touchPoints > 1
}

export function shouldAutoPrintBrowserWindow(
  nav: BrowserPrintNavigator | null | undefined = typeof navigator === "undefined" ? null : navigator
): boolean {
  return !isAppleMobilePrintBrowser(nav)
}

/** 클릭 핸들러에서 await 전에 호출. 사용자 제스처로 미리보기 창을 연다. */
export function openBrowserPrintWindow(): Window | null {
  if (typeof window === "undefined") return null
  try {
    const printWindow = window.open("about:blank", "_blank")
    return printWindow && !printWindow.closed ? printWindow : null
  } catch {
    return null
  }
}

export function wrapHtmlForBrowserPrint(
  fullDocumentHtml: string,
  labels: BrowserPrintToolbarLabels
): string {
  const printLabel = escapeHtml(labels.print || "Print")
  const closeLabel = escapeHtml(labels.close || "Close")
  const hint = labels.hint ? escapeHtml(labels.hint) : ""
  const toolbar = `
<div id="cm-browser-print-toolbar" class="cm-browser-print-toolbar no-print">
  <button type="button" id="cm-browser-print-btn">${printLabel}</button>
  <button type="button" id="cm-browser-print-close">${closeLabel}</button>
  ${hint ? `<span class="cm-browser-print-hint">${hint}</span>` : ""}
</div>`
  const style = `
<style id="cm-browser-print-style">
  .cm-browser-print-toolbar{
    position:sticky;top:0;z-index:9999;display:flex;flex-wrap:wrap;align-items:center;gap:8px;
    padding:10px 12px;margin:0 0 12px 0;background:#0f172a;color:#fff;
    font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
  }
  .cm-browser-print-toolbar button{
    appearance:none;border:0;border-radius:8px;padding:10px 16px;font-size:16px;font-weight:600;
    min-height:44px;cursor:pointer;
  }
  #cm-browser-print-btn{background:#2563eb;color:#fff;}
  #cm-browser-print-close{background:#e2e8f0;color:#0f172a;}
  .cm-browser-print-hint{font-size:13px;line-height:1.4;color:#e2e8f0;}
  @media print{
    .cm-browser-print-toolbar,.no-print{display:none!important;}
  }
</style>`
  const script = `
<script id="cm-browser-print-script">
  (function () {
    var printBtn = document.getElementById("cm-browser-print-btn");
    var closeBtn = document.getElementById("cm-browser-print-close");
    if (printBtn) printBtn.addEventListener("click", function () { window.print(); });
    if (closeBtn) closeBtn.addEventListener("click", function () { window.close(); });
  })();
</script>`

  let html = String(fullDocumentHtml || "")
  if (!/<meta[^>]+name=["']viewport["']/i.test(html)) {
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (open) => `${open}<meta name="viewport" content="width=device-width, initial-scale=1"/>`)
    } else {
      html = `<meta name="viewport" content="width=device-width, initial-scale=1"/>${html}`
    }
  }
  if (/<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, `${style}</head>`)
  } else {
    html = `${style}${html}`
  }
  if (/<body[^>]*>/i.test(html)) {
    html = html.replace(/<body[^>]*>/i, (open) => `${open}${toolbar}`)
  } else {
    html = `${toolbar}${html}`
  }
  if (/<\/body>/i.test(html)) {
    html = html.replace(/<\/body>/i, `${script}</body>`)
  } else {
    html = `${html}${script}`
  }
  return html
}

export function writeHtmlToPrintWindow(
  printWindow: Window,
  fullDocumentHtml: string,
  opts?: WriteHtmlToPrintWindowOptions
): boolean {
  try {
    if (printWindow.closed) return false
  } catch {
    return false
  }
  try {
    printWindow.document.open()
    printWindow.document.write(fullDocumentHtml)
    printWindow.document.close()
  } catch {
    return false
  }

  const autoPrint = opts?.autoPrint ?? shouldAutoPrintBrowserWindow()
  if (!autoPrint) {
    try {
      printWindow.focus()
    } catch {
      /* ignore */
    }
    return true
  }

  const delayMs = opts?.autoPrintDelayMs ?? 250
  const triggerPrint = () => {
    try {
      if (printWindow.closed) return
      printWindow.focus()
      printWindow.print()
    } catch {
      /* 미리보기 창의 Print 버튼으로 다시 시도할 수 있다 */
    }
  }
  try {
    printWindow.setTimeout(triggerPrint, delayMs)
  } catch {
    setTimeout(triggerPrint, delayMs)
  }
  return true
}
