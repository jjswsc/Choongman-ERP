/** 영수증 `<img>`가 그릴 수 있는 data URL만 저장한다. HEIC 원본을 그대로 넣으면 PC에서 깨진 아이콘만 보인다. */

export const UNSUPPORTED_IMAGE_ERROR = 'UNSUPPORTED_IMAGE'

const DISPLAYABLE_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'])

/** http(s)·blob 은 브라우저에 맡긴다. data URL 은 JPEG/PNG/GIF/WebP 만 허용. */
export function canDisplayImageSrc(src: string): boolean {
  const s = src.trim()
  if (!s.startsWith('data:')) return true
  return normalizeFallbackImageDataUrl(s) != null
}

/**
 * 디코드에 실패해 원본 data URL로 떨어질 때 호출.
 * MIME이 비어 있거나 octet-stream 이어도 JPEG/PNG/GIF/WebP 매직 바이트면 고친다.
 * HEIC 등 화면에서 못 여는 형식이면 null.
 */
export function normalizeFallbackImageDataUrl(dataUrl: string): string | null {
  const match = /^data:([^;,]*?)(;base64)?,([\s\S]*)$/i.exec(dataUrl.trim())
  if (!match || !match[2]) return null
  const mime = (match[1] || '').toLowerCase()
  const payload = (match[3] || '').replace(/\s/g, '')
  if (!payload) return null
  if (DISPLAYABLE_MIME.has(mime)) {
    return `data:${mime === 'image/jpg' ? 'image/jpeg' : mime};base64,${payload}`
  }
  const sniffed = sniffMimeFromBase64Prefix(payload)
  if (!sniffed) return null
  return `data:${sniffed};base64,${payload}`
}

function sniffMimeFromBase64Prefix(b64: string): string | null {
  const p = b64.slice(0, 24)
  if (p.startsWith('/9j/')) return 'image/jpeg'
  if (p.startsWith('iVBORw0KGgo')) return 'image/png'
  if (p.startsWith('R0lGOD')) return 'image/gif'
  if (p.startsWith('UklGR')) return 'image/webp'
  return null
}
