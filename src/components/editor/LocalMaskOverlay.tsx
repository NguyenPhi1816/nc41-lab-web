import { useEffect, useRef } from 'react';

import { computeFrameGeometry } from '@/engine/webglFilmRenderer';
import {
  createDefaultLightroomAdjustments,
  type FilmParams,
} from '@/types/film';
import type { LocalMaskComponent, MaskPoint } from '@/types/localMask';
import { sourceUvToFrameUv } from '@/utils/retouchMaskGeometry';

export interface DisplayImageRect {
  /** Normalized coordinates in [0..1] relative to the editor container */
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ActiveMaskHandle =
  | { kind: 'linear-start'; componentId: string }
  | { kind: 'linear-end'; componentId: string }
  | { kind: 'linear-center'; componentId: string }
  | { kind: 'radial-center'; componentId: string }
  | { kind: 'radial-rx-pos'; componentId: string }
  | { kind: 'radial-rx-neg'; componentId: string }
  | { kind: 'radial-ry-pos'; componentId: string }
  | { kind: 'radial-ry-neg'; componentId: string }
  | { kind: 'radial-rotate'; componentId: string }
  | { kind: 'polygon-draft'; pointIndex: number }
  | { kind: 'polygon-vertex'; componentId: string; pointIndex: number }
  | { kind: 'color-sample'; componentId: string };

interface LocalMaskOverlayProps {
  containerWidth: number;
  containerHeight: number;
  imageWidth: number;
  imageHeight: number;
  imageRect: DisplayImageRect | null;
  params: FilmParams;
  activeMaskAlpha: Uint8Array | null;
  maskWidth: number;
  maskHeight: number;
  activeComponent: LocalMaskComponent | null;
  brushDraftCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  showBrushDraft?: boolean;
  draftPolygonPoints?: MaskPoint[];
  hoverPoint?: MaskPoint | null;
  activeHandle?: ActiveMaskHandle | null;
  showOverlay: boolean;
  showHandles: boolean;
}

export function LocalMaskOverlay({
  containerWidth,
  containerHeight,
  imageWidth,
  imageHeight,
  imageRect,
  params,
  activeMaskAlpha,
  maskWidth,
  maskHeight,
  activeComponent,
  brushDraftCanvasRef,
  showBrushDraft = false,
  draftPolygonPoints = [],
  hoverPoint = null,
  activeHandle = null,
  showOverlay,
  showHandles,
}: LocalMaskOverlayProps) {
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);
  const guideCanvasRef = useRef<HTMLCanvasElement>(null);
  const tintCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Rasterize ruby-red Lightroom mask tint once in srcUv space
  useEffect(() => {
    if (
      !activeMaskAlpha ||
      !showOverlay ||
      maskWidth <= 0 ||
      maskHeight <= 0 ||
      activeMaskAlpha.length < maskWidth * maskHeight
    ) {
      tintCanvasRef.current = null;
      return;
    }

    const tintCanvas = tintCanvasRef.current ?? document.createElement('canvas');
    tintCanvas.width = maskWidth;
    tintCanvas.height = maskHeight;
    const ctx = tintCanvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(maskWidth, maskHeight);
    const out = imgData.data;
    const len = maskWidth * maskHeight;

    // Classic Lightroom ruby-red overlay (#EF4444)
    for (let i = 0; i < len; i++) {
      const a = activeMaskAlpha[i];
      const off = i * 4;
      if (a > 0) {
        out[off] = 239;
        out[off + 1] = 68;
        out[off + 2] = 68;
        out[off + 3] = Math.round((a / 255) * 125);
      } else {
        out[off + 3] = 0;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    tintCanvasRef.current = tintCanvas;
  }, [activeMaskAlpha, maskWidth, maskHeight, showOverlay]);

  // Project srcUv mask tint into displayed frame
  useEffect(() => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (
      !imageRect ||
      containerWidth <= 0 ||
      containerHeight <= 0 ||
      imageRect.w <= 0 ||
      imageRect.h <= 0 ||
      imageWidth <= 0 ||
      imageHeight <= 0
    ) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const width = Math.max(1, Math.round(imageRect.w * containerWidth));
    const height = Math.max(1, Math.round(imageRect.h * containerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.max(1, Math.round(width * dpr));
    const pxH = Math.max(1, Math.round(height * dpr));

    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pxW, pxH);

    const tintCanvas = tintCanvasRef.current;
    if (!tintCanvas || !showOverlay) return;

    const geom = computeFrameGeometry(imageWidth, imageHeight, params, false);
    const lr = params.lightroom ?? createDefaultLightroomAdjustments();
    const flipH = Boolean(lr.flipH);
    const flipV = Boolean(lr.flipV);

    const o = sourceUvToFrameUv(0, 0, geom, flipH, flipV);
    const px = sourceUvToFrameUv(1, 0, geom, flipH, flipV);
    const py = sourceUvToFrameUv(0, 1, geom, flipH, flipV);

    const mw = Math.max(1, tintCanvas.width);
    const mh = Math.max(1, tintCanvas.height);

    const a = (((px.x - o.x) * width) / mw) * dpr;
    const b = (((px.y - o.y) * height) / mw) * dpr;
    const c = (((py.x - o.x) * width) / mh) * dpr;
    const d = (((py.y - o.y) * height) / mh) * dpr;
    const e = o.x * width * dpr;
    const f = o.y * height * dpr;

    ctx.imageSmoothingEnabled = true;
    ctx.setTransform(a, b, c, d, e, f);
    ctx.drawImage(tintCanvas, 0, 0);
  }, [
    containerWidth,
    containerHeight,
    imageWidth,
    imageHeight,
    imageRect,
    params,
    activeMaskAlpha,
    maskWidth,
    maskHeight,
    showOverlay,
  ]);

  // Draw interactive component guides (Linear, Radial, Polygon, Color Eyedropper)
  useEffect(() => {
    const canvas = guideCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (
      !imageRect ||
      containerWidth <= 0 ||
      containerHeight <= 0 ||
      imageRect.w <= 0 ||
      imageRect.h <= 0 ||
      imageWidth <= 0 ||
      imageHeight <= 0
    ) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const width = Math.max(1, Math.round(imageRect.w * containerWidth));
    const height = Math.max(1, Math.round(imageRect.h * containerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.max(1, Math.round(width * dpr));
    const pxH = Math.max(1, Math.round(height * dpr));

    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const hasDraft = draftPolygonPoints.length > 0;
    if (!showHandles && !hasDraft) return;

    const geom = computeFrameGeometry(imageWidth, imageHeight, params, false);
    const lr = params.lightroom ?? createDefaultLightroomAdjustments();
    const flipH = Boolean(lr.flipH);
    const flipV = Boolean(lr.flipV);

    const project = (pt: MaskPoint) => {
      const mapped = sourceUvToFrameUv(pt.x, pt.y, geom, flipH, flipV);
      return { x: mapped.x * width, y: mapped.y * height };
    };

    const drawPin = (
      x: number,
      y: number,
      radius: number,
      active: boolean,
      fill = '#FFFFFF',
      stroke = '#E5A93C'
    ) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, active ? radius + 2 : radius, 0, Math.PI * 2);
      ctx.fillStyle = active ? '#E5A93C' : fill;
      ctx.fill();
      ctx.lineWidth = active ? 2.5 : 2;
      ctx.strokeStyle = active ? '#FFFFFF' : stroke;
      ctx.stroke();
      ctx.restore();
    };

    if (showHandles && activeComponent) {
      if (activeComponent.type === 'linear') {
        const p1 = project({ x: activeComponent.x1, y: activeComponent.y1 });
        const p2 = project({ x: activeComponent.x2, y: activeComponent.y2 });
        const mid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const perpX = (-dy / len) * Math.max(width, height) * 1.5;
        const perpY = (dx / len) * Math.max(width, height) * 1.5;

        const drawGuideLine = (
          pt: { x: number; y: number },
          dashed: boolean,
          alpha: number
        ) => {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(pt.x - perpX, pt.y - perpY);
          ctx.lineTo(pt.x + perpX, pt.y + perpY);
          if (dashed) ctx.setLineDash([6, 5]);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
          ctx.stroke();
          ctx.restore();
        };

        drawGuideLine(p1, false, 0.85);
        drawGuideLine(mid, true, 0.55);
        drawGuideLine(p2, true, 0.85);

        // Spine connecting start -> end
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = 'rgba(229, 169, 60, 0.75)';
        ctx.stroke();
        ctx.restore();

        drawPin(
          p1.x,
          p1.y,
          5.5,
          activeHandle?.kind === 'linear-start'
        );
        drawPin(
          p2.x,
          p2.y,
          5.5,
          activeHandle?.kind === 'linear-end'
        );
        drawPin(
          mid.x,
          mid.y,
          7.5,
          activeHandle?.kind === 'linear-center',
          '#181818',
          '#FFFFFF'
        );
      } else if (activeComponent.type === 'radial') {
        const aspect = imageWidth / Math.max(1, imageHeight);
        const cosR = Math.cos(activeComponent.rotation);
        const sinR = Math.sin(activeComponent.rotation);

        const ellipsePoint = (angle: number, scale = 1): MaskPoint => {
          const lx = Math.cos(angle) * activeComponent.rx * scale * aspect;
          const ly = Math.sin(angle) * activeComponent.ry * scale;
          const wx = lx * cosR - ly * sinR;
          const wy = lx * sinR + ly * cosR;
          return {
            x: activeComponent.cx + wx / aspect,
            y: activeComponent.cy + wy,
          };
        };

        const traceEllipse = (scale: number, dashed: boolean, alpha: number) => {
          const steps = 64;
          ctx.save();
          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const pt = project(ellipsePoint((i / steps) * Math.PI * 2, scale));
            if (i === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
          ctx.closePath();
          if (dashed) ctx.setLineDash([5, 4]);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
          ctx.stroke();
          ctx.restore();
        };

        // Outer boundary + inner feather boundary
        traceEllipse(1, false, 0.9);
        const innerScale = Math.max(0.05, 1 - activeComponent.feather / 100);
        if (innerScale < 0.96 && innerScale > 0.06) {
          traceEllipse(innerScale, true, 0.5);
        }

        const center = project({
          x: activeComponent.cx,
          y: activeComponent.cy,
        });
        const rxPos = project(ellipsePoint(0));
        const rxNeg = project(ellipsePoint(Math.PI));
        const ryPos = project(ellipsePoint(Math.PI * 0.5));
        const ryNeg = project(ellipsePoint(-Math.PI * 0.5));

        // Rotation handle extending slightly outside ryNeg
        const dirX = ryNeg.x - center.x;
        const dirY = ryNeg.y - center.y;
        const dirLen = Math.max(1, Math.hypot(dirX, dirY));
        const rotHandle = {
          x: ryNeg.x + (dirX / dirLen) * 26,
          y: ryNeg.y + (dirY / dirLen) * 26,
        };

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ryNeg.x, ryNeg.y);
        ctx.lineTo(rotHandle.x, rotHandle.y);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.stroke();
        ctx.restore();

        drawPin(rxPos.x, rxPos.y, 5, activeHandle?.kind === 'radial-rx-pos');
        drawPin(rxNeg.x, rxNeg.y, 5, activeHandle?.kind === 'radial-rx-neg');
        drawPin(ryPos.x, ryPos.y, 5, activeHandle?.kind === 'radial-ry-pos');
        drawPin(ryNeg.x, ryNeg.y, 5, activeHandle?.kind === 'radial-ry-neg');
        drawPin(
          rotHandle.x,
          rotHandle.y,
          5.5,
          activeHandle?.kind === 'radial-rotate',
          '#E5A93C',
          '#FFFFFF'
        );
        drawPin(
          center.x,
          center.y,
          7,
          activeHandle?.kind === 'radial-center',
          '#181818',
          '#FFFFFF'
        );
      } else if (
        activeComponent.type === 'polygon' &&
        activeComponent.points.length >= 3
      ) {
        const projected = activeComponent.points.map(project);
        const accent =
          activeComponent.op === 'subtract' ? '#F43F5E' : '#E5A93C';

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(projected[0].x, projected[0].y);
        for (let i = 1; i < projected.length; i++) {
          ctx.lineTo(projected[i].x, projected[i].y);
        }
        ctx.closePath();
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.stroke();
        ctx.restore();

        for (let i = 0; i < projected.length; i++) {
          const isAct =
            activeHandle?.kind === 'polygon-vertex' &&
            activeHandle.componentId === activeComponent.id &&
            activeHandle.pointIndex === i;
          drawPin(projected[i].x, projected[i].y, 4.5, isAct, '#FFFFFF', accent);
        }
      } else if (activeComponent.type === 'color') {
        const p = project({
          x: activeComponent.sampleX,
          y: activeComponent.sampleY,
        });
        const r = Math.round(activeComponent.targetR * 255);
        const g = Math.round(activeComponent.targetG * 255);
        const b = Math.round(activeComponent.targetB * 255);
        const isAct = activeHandle?.kind === 'color-sample';

        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, isAct ? 14 : 11, 0, Math.PI * 2);
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, isAct ? 15.5 : 12.5, 0, Math.PI * 2);
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = 'rgba(0,0,0,0.65)';
        ctx.stroke();
        ctx.restore();
      }
    }

    // Draft polygon lasso overlay
    if (hasDraft) {
      const projected = draftPolygonPoints.map(project);
      const previewEnd = hoverPoint ? project(hoverPoint) : null;

      ctx.save();
      if (projected.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(projected[0].x, projected[0].y);
        for (let i = 1; i < projected.length; i++) {
          ctx.lineTo(projected[i].x, projected[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
        ctx.fill();
      }

      ctx.beginPath();
      ctx.moveTo(projected[0].x, projected[0].y);
      for (let i = 1; i < projected.length; i++) {
        ctx.lineTo(projected[i].x, projected[i].y);
      }
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.stroke();

      if (previewEnd) {
        const last = projected[projected.length - 1];
        ctx.beginPath();
        ctx.moveTo(last.x, last.y);
        ctx.lineTo(previewEnd.x, previewEnd.y);
        ctx.setLineDash([3, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.stroke();
      }
      ctx.restore();

      for (let i = 0; i < projected.length; i++) {
        const isFirstClosable = i === 0 && projected.length >= 3;
        const isAct =
          activeHandle?.kind === 'polygon-draft' &&
          activeHandle.pointIndex === i;
        drawPin(
          projected[i].x,
          projected[i].y,
          isFirstClosable ? 7 : 5,
          isAct,
          isFirstClosable ? '#E5A93C' : '#FFFFFF',
          isFirstClosable ? '#FFFFFF' : '#E5A93C'
        );
      }
    }
  }, [
    containerWidth,
    containerHeight,
    imageWidth,
    imageHeight,
    imageRect,
    params,
    activeComponent,
    draftPolygonPoints,
    hoverPoint,
    activeHandle,
    showHandles,
  ]);

  if (
    !imageRect ||
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    imageRect.w <= 0 ||
    imageRect.h <= 0
  ) {
    return null;
  }

  const left = imageRect.x * containerWidth;
  const top = imageRect.y * containerHeight;
  const width = imageRect.w * containerWidth;
  const height = imageRect.h * containerHeight;

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-label="Lớp mặt nạ Mask"
    >
      <div
        style={{
          left: `${left}px`,
          top: `${top}px`,
          width: `${width}px`,
          height: `${height}px`,
        }}
        className="pointer-events-none absolute overflow-hidden"
      >
        <canvas
          ref={maskCanvasRef}
          className={`pointer-events-none h-full w-full ${
            showBrushDraft ? 'invisible' : ''
          }`}
        />
        <canvas
          ref={brushDraftCanvasRef}
          className={`pointer-events-none absolute inset-0 h-full w-full opacity-50 ${
            showBrushDraft ? '' : 'hidden'
          }`}
        />
        <canvas
          ref={guideCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
      </div>
    </div>
  );
}
