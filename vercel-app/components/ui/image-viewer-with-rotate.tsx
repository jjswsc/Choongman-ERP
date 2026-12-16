"use client"

import * as React from "react"
import { RotateCcw, RotateCw, ZoomIn, ZoomOut } from "lucide-react"
import { canDisplayImageSrc } from "@/lib/image-data-url"
import { Button } from "./button"

/** 확대축소 3단계: 1x, 2x, 3x */
const ZOOM_LEVELS = [1, 2, 3] as const

export interface ImageViewerWithRotateProps {
  src: string
  alt?: string
  className?: string
  imgClassName?: string
  onError?: () => void
  onLoad?: () => void
  referrerPolicy?: React.ImgHTMLAttributes<HTMLImageElement>["referrerPolicy"]
  rotateLeftLabel?: string
  rotateRightLabel?: string
  zoomInLabel?: string
  zoomOutLabel?: string
  /** 디코드 실패·HEIC 등 브라우저가 못 그리는 파일 */
  loadErrorLabel?: string
}

/**
 * 이미지 + 회전·확대축소 버튼. 사진 보기 모달 내부에서 사용.
 * 크기는 뷰포트 기준으로 잡는다. `max-width: 100%`를 쓰면
 * 부모 너비가 사진에 따라 정해지는 창에서 세로로 긴 영수증이 가로 0으로 접힌다.
 */
export function ImageViewerWithRotate({
  src,
  alt = "",
  className = "",
  imgClassName = "rounded-lg object-contain",
  onError,
  onLoad,
  referrerPolicy,
  rotateLeftLabel = "반시계",
  rotateRightLabel = "시계",
  zoomInLabel = "확대",
  zoomOutLabel = "축소",
  loadErrorLabel = "이미지를 불러올 수 없습니다.",
}: ImageViewerWithRotateProps) {
  const [rotateDeg, setRotateDeg] = React.useState(0)
  const [zoomIdx, setZoomIdx] = React.useState(0)
  const [failed, setFailed] = React.useState(false)
  const scale = ZOOM_LEVELS[zoomIdx]
  const blocked = failed || !canDisplayImageSrc(src)

  React.useEffect(() => {
    setFailed(false)
    setRotateDeg(0)
    setZoomIdx(0)
  }, [src])

  const handleRotateLeft = () => setRotateDeg((d) => (d - 90) % 360)
  const handleRotateRight = () => setRotateDeg((d) => (d + 90) % 360)
  const handleZoomIn = () => setZoomIdx((i) => Math.min(ZOOM_LEVELS.length - 1, i + 1))
  const handleZoomOut = () => setZoomIdx((i) => Math.max(0, i - 1))

  const isZoomed = scale > 1
  return (
    <div className={`flex w-max max-w-[92vw] flex-col ${className || "relative"}`}>
      {/* 확대 시 items-start로 상단부터 보이게 하여 위아래 스크롤 모두 가능. 1x일 때는 items-center로 중앙 배치 */}
      <div
        className={`flex min-h-[160px] max-h-[82vh] w-max max-w-[92vw] flex-1 justify-center overflow-auto ${isZoomed ? "items-start" : "items-center"}`}
      >
        {blocked ? (
          <div className="flex min-h-[160px] min-w-[min(92vw,280px)] items-center justify-center rounded-lg bg-white px-6 py-8 text-center text-sm text-neutral-800">
            {loadErrorLabel}
          </div>
        ) : (
          <div style={{ zoom: scale }} className="inline-block shrink-0">
            <img
              src={src}
              alt={alt}
              className={imgClassName}
              style={{
                transform: `rotate(${rotateDeg}deg)`,
                width: "auto",
                height: "auto",
                maxWidth: "min(92vw, 1200px)",
                maxHeight: "78vh",
              }}
              onError={() => {
                setFailed(true)
                onError?.()
              }}
              onLoad={onLoad}
              referrerPolicy={referrerPolicy}
            />
          </div>
        )}
      </div>
      <div className="mt-2 flex shrink-0 flex-wrap items-center justify-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleZoomOut}
          disabled={zoomIdx <= 0 || blocked}
          className="h-8 gap-1 px-2 text-xs"
        >
          <ZoomOut className="h-3.5 w-3.5" />
          {zoomOutLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleZoomIn}
          disabled={zoomIdx >= ZOOM_LEVELS.length - 1 || blocked}
          className="h-8 gap-1 px-2 text-xs"
        >
          <ZoomIn className="h-3.5 w-3.5" />
          {zoomInLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRotateLeft}
          disabled={blocked}
          className="h-8 gap-1 px-2 text-xs"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {rotateLeftLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRotateRight}
          disabled={blocked}
          className="h-8 gap-1 px-2 text-xs"
        >
          <RotateCw className="h-3.5 w-3.5" />
          {rotateRightLabel}
        </Button>
      </div>
    </div>
  )
}
