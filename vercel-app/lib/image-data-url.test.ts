import { describe, expect, it } from 'vitest'
import { canDisplayImageSrc, normalizeFallbackImageDataUrl } from './image-data-url'

describe('normalizeFallbackImageDataUrl', () => {
  it('JPEG·PNG data URL 은 그대로 둔다', () => {
    expect(normalizeFallbackImageDataUrl('data:image/jpeg;base64,/9j/abc')).toBe(
      'data:image/jpeg;base64,/9j/abc'
    )
    expect(normalizeFallbackImageDataUrl('data:image/png;base64,iVBORw0KGgoAAA')).toBe(
      'data:image/png;base64,iVBORw0KGgoAAA'
    )
  })

  it('MIME이 비거나 octet-stream 이어도 JPEG 매직이면 image/jpeg 로 고친다', () => {
    expect(normalizeFallbackImageDataUrl('data:application/octet-stream;base64,/9j/4AAQ')).toBe(
      'data:image/jpeg;base64,/9j/4AAQ'
    )
    expect(normalizeFallbackImageDataUrl('data:;base64,/9j/4AAQ')).toBe('data:image/jpeg;base64,/9j/4AAQ')
  })

  it('HEIC data URL 은 저장하지 않는다', () => {
    expect(normalizeFallbackImageDataUrl('data:image/heic;base64,AAAAGGZ0eXBoZWlj')).toBeNull()
    expect(canDisplayImageSrc('data:image/heic;base64,AAAAGGZ0eXBoZWlj')).toBe(false)
  })

  it('http 주소는 브라우저에 맡긴다', () => {
    expect(canDisplayImageSrc('https://example.com/receipt.jpg')).toBe(true)
  })
})
