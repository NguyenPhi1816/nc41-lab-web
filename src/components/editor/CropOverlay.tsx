import { useRef, useState } from 'react';

import {
  CropAspectRatio,
  clampNormalizedCropRect,
  getCropAspectNumericRatio,
  type LightroomAdjustments,
  type NormalizedCropRect,
} from '@/types/film';

type DragHandle =
  | 'move'
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se'
  | 'n'
  | 's'
  | 'w'
  | 'e';

interface CropOverlayProps {
  containerWidth: number;
  containerHeight: number;
  imageWidth: number;
  imageHeight: number;
  lr: LightroomAdjustments;
  onPreviewCrop: (patch: Partial<LightroomAdjustments>) => void;
  onCommitCrop: (patch: Partial<LightroomAdjustments>) => void;
}

const MIN_CROP_FRAC = 0.1;
const CROP_PREVIEW_PAD = 0.88;

export function CropOverlay({
  containerWidth,
  containerHeight,
  imageWidth,
  imageHeight,
  lr,
  onPreviewCrop,
  onCommitCrop,
}: CropOverlayProps) {
  const [dragRect, setDragRect] = useState<NormalizedCropRect | null>(null);
  const dragRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    startRect: NormalizedCropRect;
    latestRect: NormalizedCropRect;
  } | null>(null);

  if (
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    return null;
  }

  const rawRot = Math.round((lr.rotation ?? 0) / 90);
  const rotCode = ((rawRot % 4) + 4) % 4;
  const isRotated90 = rotCode === 1 || rotCode === 3;
  const orientedW = isRotated90 ? imageHeight : imageWidth;
  const orientedH = isRotated90 ? imageWidth : imageHeight;
  const orientedAspect = orientedW / orientedH;
  const viewAspect = containerWidth / containerHeight;

  const fitX =
    orientedAspect > viewAspect
      ? CROP_PREVIEW_PAD
      : (orientedAspect / viewAspect) * CROP_PREVIEW_PAD;
  const fitY =
    orientedAspect > viewAspect
      ? (viewAspect / orientedAspect) * CROP_PREVIEW_PAD
      : CROP_PREVIEW_PAD;

  const imgW = containerWidth * fitX;
  const imgH = containerHeight * fitY;
  const imgLeft = (containerWidth - imgW) * 0.5;
  const imgTop = (containerHeight - imgH) * 0.5;

  const currentRect =
    dragRect ??
    clampNormalizedCropRect({
      cropX: lr.cropX ?? 0,
      cropY: lr.cropY ?? 0,
      cropW: lr.cropW ?? 1,
      cropH: lr.cropH ?? 1,
    });

  const aspect = lr.cropAspect ?? CropAspectRatio.ORIGINAL;
  const isFree = aspect === CropAspectRatio.FREE;
  const lockedPixelRatio =
    aspect === CropAspectRatio.ORIGINAL
      ? orientedAspect
      : getCropAspectNumericRatio(aspect) ?? orientedAspect;
  // In normalized [0..1] image coords: (cropW / cropH) * orientedAspect = lockedPixelRatio
  const lockedNormRatio = lockedPixelRatio / orientedAspect;

  const computeNextRect = (
    handle: DragHandle,
    dxPx: number,
    dyPx: number,
    start: NormalizedCropRect
  ): NormalizedCropRect => {
    const dx = dxPx / Math.max(imgW, 1);
    const dy = dyPx / Math.max(imgH, 1);

    if (handle === 'move') {
      return {
        cropX: Math.max(0, Math.min(1 - start.cropW, start.cropX + dx)),
        cropY: Math.max(0, Math.min(1 - start.cropH, start.cropY + dy)),
        cropW: start.cropW,
        cropH: start.cropH,
      };
    }

    if (isFree) {
      let left = start.cropX;
      let top = start.cropY;
      let right = start.cropX + start.cropW;
      let bottom = start.cropY + start.cropH;

      if (handle.includes('w')) {
        left = Math.max(0, Math.min(right - MIN_CROP_FRAC, left + dx));
      }
      if (handle.includes('e')) {
        right = Math.min(1, Math.max(left + MIN_CROP_FRAC, right + dx));
      }
      if (handle.includes('n')) {
        top = Math.max(0, Math.min(bottom - MIN_CROP_FRAC, top + dy));
      }
      if (handle.includes('s')) {
        bottom = Math.min(1, Math.max(top + MIN_CROP_FRAC, bottom + dy));
      }

      return clampNormalizedCropRect({
        cropX: left,
        cropY: top,
        cropW: right - left,
        cropH: bottom - top,
      });
    }

    // Aspect-locked resize
    const startRight = start.cropX + start.cropW;
    const startBottom = start.cropY + start.cropH;
    const minW = Math.max(MIN_CROP_FRAC, MIN_CROP_FRAC * lockedNormRatio);

    if (handle === 'n' || handle === 's') {
      const anchorY = handle === 'n' ? startBottom : start.cropY;
      const candH =
        handle === 'n' ? start.cropH - dy : start.cropH + dy;
      const maxHFromY = handle === 'n' ? anchorY : 1 - anchorY;
      const centerX = start.cropX + start.cropW * 0.5;
      const maxHalfX = Math.min(centerX, 1 - centerX);
      const maxHFromX = (maxHalfX * 2) / lockedNormRatio;
      const minH = Math.max(MIN_CROP_FRAC, MIN_CROP_FRAC / lockedNormRatio);
      const maxH = Math.max(minH, Math.min(maxHFromY, maxHFromX));
      const h = Math.max(minH, Math.min(maxH, candH));
      const w = h * lockedNormRatio;
      return clampNormalizedCropRect({
        cropX: centerX - w * 0.5,
        cropY: handle === 'n' ? anchorY - h : anchorY,
        cropW: w,
        cropH: h,
      });
    }

    if (handle === 'w' || handle === 'e') {
      const anchorX = handle === 'w' ? startRight : start.cropX;
      const candW =
        handle === 'w' ? start.cropW - dx : start.cropW + dx;
      const maxWFromX = handle === 'w' ? anchorX : 1 - anchorX;
      const centerY = start.cropY + start.cropH * 0.5;
      const maxHalfY = Math.min(centerY, 1 - centerY);
      const maxWFromY = maxHalfY * 2 * lockedNormRatio;
      const maxW = Math.max(minW, Math.min(maxWFromX, maxWFromY));
      const w = Math.max(minW, Math.min(maxW, candW));
      const h = w / lockedNormRatio;
      return clampNormalizedCropRect({
        cropX: handle === 'w' ? anchorX - w : anchorX,
        cropY: centerY - h * 0.5,
        cropW: w,
        cropH: h,
      });
    }

    // Corner handles: nw, ne, sw, se
    const isLeft = handle.includes('w');
    const isTop = handle.includes('n');
    const anchorX = isLeft ? startRight : start.cropX;
    const anchorY = isTop ? startBottom : start.cropY;
    const candW = isLeft ? start.cropW - dx : start.cropW + dx;
    const candH = isTop ? start.cropH - dy : start.cropH + dy;

    const maxWFromX = isLeft ? anchorX : 1 - anchorX;
    const maxHFromY = isTop ? anchorY : 1 - anchorY;
    const maxW = Math.max(
      minW,
      Math.min(maxWFromX, maxHFromY * lockedNormRatio)
    );

    const rawW =
      Math.abs(dx) >= Math.abs(dy) ? candW : candH * lockedNormRatio;
    const w = Math.max(minW, Math.min(maxW, rawW));
    const h = w / lockedNormRatio;

    return clampNormalizedCropRect({
      cropX: isLeft ? anchorX - w : anchorX,
      cropY: isTop ? anchorY - h : anchorY,
      cropW: w,
      cropH: h,
    });
  };

  const startDrag = (
    handle: DragHandle,
    e: React.PointerEvent<HTMLElement>
  ) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startRect: currentRect,
      latestRect: currentRect,
    };
    setDragRect(currentRect);
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    const next = computeNextRect(
      d.handle,
      e.clientX - d.startX,
      e.clientY - d.startY,
      d.startRect
    );
    d.latestRect = next;
    setDragRect(next);
    onPreviewCrop(next);
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    dragRef.current = null;
    setDragRect(null);
    onCommitCrop(d.latestRect);
  };

  const boxLeft = imgLeft + currentRect.cropX * imgW;
  const boxTop = imgTop + currentRect.cropY * imgH;
  const boxW = currentRect.cropW * imgW;
  const boxH = currentRect.cropH * imgH;

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-label="Khung cắt ảnh"
    >
      <div
        onPointerDown={(e) => startDrag('move', e)}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        style={{
          left: `${boxLeft}px`,
          top: `${boxTop}px`,
          width: `${boxW}px`,
          height: `${boxH}px`,
          boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.68)',
        }}
        className="pointer-events-auto absolute cursor-move touch-none border border-white/85"
      >
        {/* Rule of Thirds Grid */}
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/25" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/25" />
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/25" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/25" />
        </div>

        {/* Edge Handles */}
        <div
          onPointerDown={(e) => startDrag('n', e)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="absolute -top-2.5 left-1/2 flex h-5 w-10 -translate-x-1/2 cursor-ns-resize items-center justify-center"
        >
          <span className="h-[3px] w-6 rounded-full bg-white shadow" />
        </div>
        <div
          onPointerDown={(e) => startDrag('s', e)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="absolute -bottom-2.5 left-1/2 flex h-5 w-10 -translate-x-1/2 cursor-ns-resize items-center justify-center"
        >
          <span className="h-[3px] w-6 rounded-full bg-white shadow" />
        </div>
        <div
          onPointerDown={(e) => startDrag('w', e)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="absolute -left-2.5 top-1/2 flex h-10 w-5 -translate-y-1/2 cursor-ew-resize items-center justify-center"
        >
          <span className="h-6 w-[3px] rounded-full bg-white shadow" />
        </div>
        <div
          onPointerDown={(e) => startDrag('e', e)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="absolute -right-2.5 top-1/2 flex h-10 w-5 -translate-y-1/2 cursor-ew-resize items-center justify-center"
        >
          <span className="h-6 w-[3px] rounded-full bg-white shadow" />
        </div>

        {/* Corner Handles */}
        <div
          onPointerDown={(e) => startDrag('nw', e)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="absolute -left-3 -top-3 h-7 w-7 cursor-nwse-resize"
        >
          <span className="absolute left-2.5 top-2.5 h-3.5 w-3.5 border-l-[3px] border-t-[3px] border-white" />
        </div>
        <div
          onPointerDown={(e) => startDrag('ne', e)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="absolute -right-3 -top-3 h-7 w-7 cursor-nesw-resize"
        >
          <span className="absolute right-2.5 top-2.5 h-3.5 w-3.5 border-r-[3px] border-t-[3px] border-white" />
        </div>
        <div
          onPointerDown={(e) => startDrag('sw', e)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="absolute -bottom-3 -left-3 h-7 w-7 cursor-nesw-resize"
        >
          <span className="absolute bottom-2.5 left-2.5 h-3.5 w-3.5 border-b-[3px] border-l-[3px] border-white" />
        </div>
        <div
          onPointerDown={(e) => startDrag('se', e)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="absolute -bottom-3 -right-3 h-7 w-7 cursor-nwse-resize"
        >
          <span className="absolute bottom-2.5 right-2.5 h-3.5 w-3.5 border-b-[3px] border-r-[3px] border-white" />
        </div>
      </div>
    </div>
  );
}
