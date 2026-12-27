import { useEffect, useRef, useState } from 'react';

import {
  computeCropPreviewLayout,
  type CropPreviewLayout,
} from '@/engine/webglFilmRenderer';
import {
  CropAspectRatio,
  DEFAULT_FILM_PARAMS,
  clampNormalizedCropRect,
  computeCropRectForAspect,
  getCropAspectNumericRatio,
  type LightroomAdjustments,
  type NormalizedCropRect,
} from '@/types/film';

type DragHandle =
  | 'pan'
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

function clampPanRect(
  cropX: number,
  cropY: number,
  cropW: number,
  cropH: number
): NormalizedCropRect {
  const safeW = Math.max(MIN_CROP_FRAC, Math.min(1, cropW));
  const safeH = Math.max(MIN_CROP_FRAC, Math.min(1, cropH));
  return {
    cropX: Math.max(0, Math.min(1 - safeW, cropX)),
    cropY: Math.max(0, Math.min(1 - safeH, cropY)),
    cropW: safeW,
    cropH: safeH,
  };
}

export function CropOverlay({
  containerWidth,
  containerHeight,
  imageWidth,
  imageHeight,
  lr,
  onPreviewCrop,
  onCommitCrop,
}: CropOverlayProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [isInteracting, setIsInteracting] = useState(false);
  const [handlePreviewRect, setHandlePreviewRect] =
    useState<NormalizedCropRect | null>(null);
  const [frozenLayout, setFrozenLayout] = useState<CropPreviewLayout | null>(
    null
  );

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    startRect: NormalizedCropRect;
    latestRect: NormalizedCropRect;
    startLayout: CropPreviewLayout;
    lastTapAt: number;
    lastTapX: number;
    lastTapY: number;
    moved: boolean;
  } | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startMidX: number;
    startMidY: number;
    startRect: NormalizedCropRect;
    startLayout: CropPreviewLayout;
    latestRect: NormalizedCropRect;
  } | null>(null);
  const wheelCommitTimerRef = useRef<number | null>(null);
  const wheelLiveRectRef = useRef<NormalizedCropRect | null>(null);
  const lastTapRef = useRef({ at: 0, x: 0, y: 0 });

  const currentRect = clampNormalizedCropRect({
    cropX: lr.cropX ?? 0,
    cropY: lr.cropY ?? 0,
    cropW: lr.cropW ?? 1,
    cropH: lr.cropH ?? 1,
  });

  const liveLayout =
    containerWidth > 0 &&
    containerHeight > 0 &&
    imageWidth > 0 &&
    imageHeight > 0
      ? computeCropPreviewLayout(
          containerWidth,
          containerHeight,
          imageWidth,
          imageHeight,
          { ...DEFAULT_FILM_PARAMS, lightroom: { ...lr, ...currentRect } }
        )
      : null;

  const lrRef = useRef(lr);
  const currentRectRef = useRef(currentRect);
  const liveLayoutRef = useRef(liveLayout);
  const onPreviewRef = useRef(onPreviewCrop);
  const onCommitRef = useRef(onCommitCrop);

  useEffect(() => {
    lrRef.current = lr;
    currentRectRef.current = currentRect;
    liveLayoutRef.current = liveLayout;
    onPreviewRef.current = onPreviewCrop;
    onCommitRef.current = onCommitCrop;
  });

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      const layout = liveLayoutRef.current;
      if (!layout) return;
      e.preventDefault();
      e.stopPropagation();

      const base = wheelLiveRectRef.current ?? currentRectRef.current;
      const sensitivity = e.ctrlKey || e.metaKey ? 0.008 : 0.0022;
      const factor = Math.exp(-e.deltaY * sensitivity);
      const maxZoomOut = Math.min(1 / base.cropW, 1 / base.cropH);
      const maxZoomIn = Math.min(base.cropW / MIN_CROP_FRAC, base.cropH / MIN_CROP_FRAC);
      const clampedFactor = Math.max(1 / maxZoomOut, Math.min(maxZoomIn, factor));
      const nextW = base.cropW / clampedFactor;
      const nextH = base.cropH / clampedFactor;
      const cx = base.cropX + base.cropW * 0.5;
      const cy = base.cropY + base.cropH * 0.5;
      const next = clampPanRect(cx - nextW * 0.5, cy - nextH * 0.5, nextW, nextH);

      wheelLiveRectRef.current = next;
      setIsInteracting(true);
      onPreviewRef.current(next);

      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
      wheelCommitTimerRef.current = window.setTimeout(() => {
        wheelCommitTimerRef.current = null;
        const finalRect = wheelLiveRectRef.current;
        wheelLiveRectRef.current = null;
        setIsInteracting(false);
        if (finalRect) onCommitRef.current(finalRect);
      }, 120);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
    };
  }, []);

  if (!liveLayout) return null;

  const rawRot = Math.round((lr.rotation ?? 0) / 90);
  const rotCode = ((rawRot % 4) + 4) % 4;
  const isRotated90 = rotCode === 1 || rotCode === 3;
  const orientedW = isRotated90 ? imageHeight : imageWidth;
  const orientedH = isRotated90 ? imageWidth : imageHeight;
  const orientedAspect = orientedW / orientedH;

  const aspect = lr.cropAspect ?? CropAspectRatio.ORIGINAL;
  const isFree = aspect === CropAspectRatio.FREE;
  const lockedPixelRatio =
    aspect === CropAspectRatio.ORIGINAL
      ? orientedAspect
      : getCropAspectNumericRatio(aspect) ?? orientedAspect;
  const lockedNormRatio = lockedPixelRatio / orientedAspect;

  const computeHandleResizeRect = (
    handle: Exclude<DragHandle, 'pan'>,
    dxPx: number,
    dyPx: number,
    start: NormalizedCropRect,
    startLayout: CropPreviewLayout
  ): NormalizedCropRect => {
    const dx = dxPx / Math.max(startLayout.imgW, 1);
    const dy = dyPx / Math.max(startLayout.imgH, 1);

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

    const startRight = start.cropX + start.cropW;
    const startBottom = start.cropY + start.cropH;
    const minW = Math.max(MIN_CROP_FRAC, MIN_CROP_FRAC * lockedNormRatio);

    if (handle === 'n' || handle === 's') {
      const anchorY = handle === 'n' ? startBottom : start.cropY;
      const candH = handle === 'n' ? start.cropH - dy : start.cropH + dy;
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
      const candW = handle === 'w' ? start.cropW - dx : start.cropW + dx;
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

    const rawW = Math.abs(dx) >= Math.abs(dy) ? candW : candH * lockedNormRatio;
    const w = Math.max(minW, Math.min(maxW, rawW));
    const h = w / lockedNormRatio;

    return clampNormalizedCropRect({
      cropX: isLeft ? anchorX - w : anchorX,
      cropY: isTop ? anchorY - h : anchorY,
      cropW: w,
      cropH: h,
    });
  };

  const startHandleDrag = (
    handle: Exclude<DragHandle, 'pan'>,
    e: React.PointerEvent<HTMLElement>
  ) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setFrozenLayout(liveLayout);
    setHandlePreviewRect(currentRect);
    setIsInteracting(true);
    dragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startRect: currentRect,
      latestRect: currentRect,
      startLayout: liveLayout,
      lastTapAt: 0,
      lastTapX: 0,
      lastTapY: 0,
      moved: true,
    };
  };

  const moveHandleDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.handle === 'pan') return;
    e.stopPropagation();
    const next = computeHandleResizeRect(
      d.handle,
      e.clientX - d.startX,
      e.clientY - d.startY,
      d.startRect,
      d.startLayout
    );
    d.latestRect = next;
    setHandlePreviewRect(next);
  };

  const endHandleDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.handle === 'pan') return;
    e.stopPropagation();
    dragRef.current = null;
    setHandlePreviewRect(null);
    setFrozenLayout(null);
    setIsInteracting(false);
    onCommitCrop(d.latestRect);
  };

  const onCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      dragRef.current = {
        handle: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        startRect: currentRect,
        latestRect: currentRect,
        startLayout: liveLayout,
        lastTapAt: lastTapRef.current.at,
        lastTapX: lastTapRef.current.x,
        lastTapY: lastTapRef.current.y,
        moved: false,
      };
      pinchRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      dragRef.current = null;
      setIsInteracting(true);
      pinchRef.current = {
        startDist: dist,
        startMidX: (pts[0].x + pts[1].x) * 0.5,
        startMidY: (pts[0].y + pts[1].y) * 0.5,
        startRect: currentRect,
        startLayout: liveLayout,
        latestRect: currentRect,
      };
    }
  };

  const onCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size >= 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const scaleFactor = dist / pinch.startDist;
      const maxZoomOut = Math.min(1 / pinch.startRect.cropW, 1 / pinch.startRect.cropH);
      const maxZoomIn = Math.min(
        pinch.startRect.cropW / MIN_CROP_FRAC,
        pinch.startRect.cropH / MIN_CROP_FRAC
      );
      const clampedScale = Math.max(
        1 / maxZoomOut,
        Math.min(maxZoomIn, scaleFactor)
      );
      const nextW = pinch.startRect.cropW / clampedScale;
      const nextH = pinch.startRect.cropH / clampedScale;

      const curImgW = pinch.startLayout.imgW * clampedScale;
      const curImgH = pinch.startLayout.imgH * clampedScale;
      const dxNorm = (midX - pinch.startMidX) / Math.max(curImgW, 1);
      const dyNorm = (midY - pinch.startMidY) / Math.max(curImgH, 1);

      const startCenterX = pinch.startRect.cropX + pinch.startRect.cropW * 0.5;
      const startCenterY = pinch.startRect.cropY + pinch.startRect.cropH * 0.5;
      const next = clampPanRect(
        startCenterX - nextW * 0.5 - dxNorm,
        startCenterY - nextH * 0.5 - dyNorm,
        nextW,
        nextH
      );
      pinch.latestRect = next;
      onPreviewCrop(next);
      return;
    }

    const d = dragRef.current;
    if (d && d.handle === 'pan' && pointersRef.current.size === 1) {
      const dxPx = e.clientX - d.startX;
      const dyPx = e.clientY - d.startY;
      if (!d.moved && Math.hypot(dxPx, dyPx) > 4) {
        d.moved = true;
        setIsInteracting(true);
      }
      if (d.moved) {
        // Natural Lightroom feel: dragging photo right moves crop window left
        const next = clampPanRect(
          d.startRect.cropX - dxPx / Math.max(d.startLayout.imgW, 1),
          d.startRect.cropY - dyPx / Math.max(d.startLayout.imgH, 1),
          d.startRect.cropW,
          d.startRect.cropH
        );
        d.latestRect = next;
        onPreviewCrop(next);
      }
    }
  };

  const onCanvasPointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();
    pointersRef.current.delete(e.pointerId);

    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size < 2) {
      const finalRect = pinch.latestRect;
      pinchRef.current = null;
      setIsInteracting(false);
      onCommitCrop(finalRect);
      if (pointersRef.current.size === 1) {
        const rem = Array.from(pointersRef.current.values())[0];
        dragRef.current = {
          handle: 'pan',
          startX: rem.x,
          startY: rem.y,
          startRect: finalRect,
          latestRect: finalRect,
          startLayout: liveLayout,
          lastTapAt: 0,
          lastTapX: 0,
          lastTapY: 0,
          moved: true,
        };
      }
      return;
    }

    const d = dragRef.current;
    if (d && d.handle === 'pan' && pointersRef.current.size === 0) {
      dragRef.current = null;
      setIsInteracting(false);
      if (d.moved) {
        onCommitCrop(d.latestRect);
        return;
      }
      const now = Date.now();
      const tapDist = Math.hypot(e.clientX - d.lastTapX, e.clientY - d.lastTapY);
      if (e.type === 'pointerup' && now - d.lastTapAt < 280 && tapDist < 36) {
        lastTapRef.current = { at: 0, x: 0, y: 0 };
        // Double-tap resets crop zoom/pan to full fit for current aspect ratio
        const resetRect = computeCropRectForAspect(orientedW, orientedH, aspect);
        onCommitCrop(resetRect);
      } else {
        lastTapRef.current = { at: now, x: e.clientX, y: e.clientY };
      }
    }
  };

  // Frame coordinates: fixed centered crop window normally; moves under finger while resizing a handle
  const activeLayout = frozenLayout ?? liveLayout;
  const boxLeft = handlePreviewRect
    ? activeLayout.imgCenterX -
      activeLayout.imgW * 0.5 +
      handlePreviewRect.cropX * activeLayout.imgW
    : liveLayout.boxX;
  const boxTop = handlePreviewRect
    ? activeLayout.imgCenterY -
      activeLayout.imgH * 0.5 +
      handlePreviewRect.cropY * activeLayout.imgH
    : liveLayout.boxY;
  const boxW = handlePreviewRect
    ? handlePreviewRect.cropW * activeLayout.imgW
    : liveLayout.boxW;
  const boxH = handlePreviewRect
    ? handlePreviewRect.cropH * activeLayout.imgH
    : liveLayout.boxH;

  return (
    <div
      ref={rootRef}
      onPointerDown={onCanvasPointerDown}
      onPointerMove={onCanvasPointerMove}
      onPointerUp={onCanvasPointerUpOrCancel}
      onPointerCancel={onCanvasPointerUpOrCancel}
      className="absolute inset-0 cursor-grab touch-none select-none overflow-hidden active:cursor-grabbing"
      aria-label="Kéo và thu phóng ảnh trong khung cắt"
    >
      {/* Fixed Crop Frame with Dimmed Exterior */}
      <div
        style={{
          left: `${boxLeft}px`,
          top: `${boxTop}px`,
          width: `${boxW}px`,
          height: `${boxH}px`,
          boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.72)',
        }}
        className="pointer-events-none absolute border border-white/90"
      >
        {/* Rule of Thirds Grid (brighter while dragging/zooming) */}
        <div
          className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
            isInteracting ? 'opacity-100' : 'opacity-65'
          }`}
        >
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/35" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/35" />
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/35" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/35" />
        </div>

        {/* Edge Handles (generous hit area, pointer-events-auto) */}
        <div
          onPointerDown={(e) => startHandleDrag('n', e)}
          onPointerMove={moveHandleDrag}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
          className="pointer-events-auto absolute -top-4 left-1/2 flex h-8 w-14 -translate-x-1/2 cursor-ns-resize items-center justify-center"
        >
          <span className="h-[3px] w-7 rounded-full bg-white shadow" />
        </div>
        <div
          onPointerDown={(e) => startHandleDrag('s', e)}
          onPointerMove={moveHandleDrag}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
          className="pointer-events-auto absolute -bottom-4 left-1/2 flex h-8 w-14 -translate-x-1/2 cursor-ns-resize items-center justify-center"
        >
          <span className="h-[3px] w-7 rounded-full bg-white shadow" />
        </div>
        <div
          onPointerDown={(e) => startHandleDrag('w', e)}
          onPointerMove={moveHandleDrag}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
          className="pointer-events-auto absolute -left-4 top-1/2 flex h-14 w-8 -translate-y-1/2 cursor-ew-resize items-center justify-center"
        >
          <span className="h-7 w-[3px] rounded-full bg-white shadow" />
        </div>
        <div
          onPointerDown={(e) => startHandleDrag('e', e)}
          onPointerMove={moveHandleDrag}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
          className="pointer-events-auto absolute -right-4 top-1/2 flex h-14 w-8 -translate-y-1/2 cursor-ew-resize items-center justify-center"
        >
          <span className="h-7 w-[3px] rounded-full bg-white shadow" />
        </div>

        {/* Corner Handles (generous 40x40px touch area) */}
        <div
          onPointerDown={(e) => startHandleDrag('nw', e)}
          onPointerMove={moveHandleDrag}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
          className="pointer-events-auto absolute -left-4 -top-4 h-10 w-10 cursor-nwse-resize"
        >
          <span className="absolute left-3.5 top-3.5 h-4 w-4 border-l-[3px] border-t-[3px] border-white" />
        </div>
        <div
          onPointerDown={(e) => startHandleDrag('ne', e)}
          onPointerMove={moveHandleDrag}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
          className="pointer-events-auto absolute -right-4 -top-4 h-10 w-10 cursor-nesw-resize"
        >
          <span className="absolute right-3.5 top-3.5 h-4 w-4 border-r-[3px] border-t-[3px] border-white" />
        </div>
        <div
          onPointerDown={(e) => startHandleDrag('sw', e)}
          onPointerMove={moveHandleDrag}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
          className="pointer-events-auto absolute -bottom-4 -left-4 h-10 w-10 cursor-nesw-resize"
        >
          <span className="absolute bottom-3.5 left-3.5 h-4 w-4 border-b-[3px] border-l-[3px] border-white" />
        </div>
        <div
          onPointerDown={(e) => startHandleDrag('se', e)}
          onPointerMove={moveHandleDrag}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
          className="pointer-events-auto absolute -bottom-4 -right-4 h-10 w-10 cursor-nwse-resize"
        >
          <span className="absolute bottom-3.5 right-3.5 h-4 w-4 border-b-[3px] border-r-[3px] border-white" />
        </div>
      </div>
    </div>
  );
}
