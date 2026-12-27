import { useEffect, useRef } from 'react';

import type { ActivePolygonVertex } from './ObjectRemovalOverlay';
import type { SubjectMaskResult } from '@/engine/subjectMask.types';
import { computeFrameGeometry } from '@/engine/webglFilmRenderer';
import {
  createDefaultLightroomAdjustments,
  type FilmParams,
} from '@/types/film';
import { sourceUvToFrameUv } from '@/utils/retouchMaskGeometry';
import type { SubjectMaskStroke } from '@/utils/subjectMaskRaster';

export interface DisplayImageRect {
  /** Normalized coordinates in [0..1] relative to the editor container */
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SubjectMaskOverlayProps {
  containerWidth: number;
  containerHeight: number;
  imageWidth: number;
  imageHeight: number;
  imageRect: DisplayImageRect | null;
  params: FilmParams;
  maskResult: SubjectMaskResult | null;
  strokes: SubjectMaskStroke[];
  draftPolygonPoints?: Array<{ x: number; y: number }>;
  hoverPoint?: { x: number; y: number } | null;
  activeVertex?: ActivePolygonVertex | null;
  showMask: boolean;
  invertMask: boolean;
  showGuides?: boolean;
}

export function SubjectMaskOverlay({
  containerWidth,
  containerHeight,
  imageWidth,
  imageHeight,
  imageRect,
  params,
  maskResult,
  strokes,
  draftPolygonPoints = [],
  hoverPoint = null,
  activeVertex = null,
  showMask,
  invertMask,
  showGuides = true,
}: SubjectMaskOverlayProps) {
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);
  const guideCanvasRef = useRef<HTMLCanvasElement>(null);
  const tintCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Rasterize amber tint mask once in srcUv space whenever mask or visibility changes
  useEffect(() => {
    if (!maskResult || !showMask) {
      tintCanvasRef.current = null;
      return;
    }

    const tintCanvas = tintCanvasRef.current ?? document.createElement('canvas');
    tintCanvas.width = maskResult.width;
    tintCanvas.height = maskResult.height;
    const ctx = tintCanvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(maskResult.width, maskResult.height);
    const out = imgData.data;
    const src = maskResult.mask;
    const len = src.length;

    // Warm amber highlight (#E5A93C) using soft anti-aliased feathered alpha
    for (let i = 0; i < len; i++) {
      const rawAlpha = invertMask ? 255 - src[i] : src[i];
      const offset = i * 4;
      if (rawAlpha > 0) {
        out[offset] = 229;
        out[offset + 1] = 169;
        out[offset + 2] = 60;
        out[offset + 3] = Math.round((rawAlpha / 255) * 120);
      } else {
        out[offset + 3] = 0;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    tintCanvasRef.current = tintCanvas;
  }, [maskResult, showMask, invertMask]);

  // Project srcUv mask into the displayed (cropped/rotated/straightened/flipped) frame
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
    if (!tintCanvas || !maskResult || !showMask) {
      return;
    }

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
    maskResult,
    showMask,
    invertMask,
  ]);

  // Draw editable polygon outlines, vertex handles, and draft rubber-band line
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
    if (!showGuides && !hasDraft) {
      return;
    }

    const geom = computeFrameGeometry(imageWidth, imageHeight, params, false);
    const lr = params.lightroom ?? createDefaultLightroomAdjustments();
    const flipH = Boolean(lr.flipH);
    const flipV = Boolean(lr.flipV);

    const project = (pt: { x: number; y: number }) => {
      const mapped = sourceUvToFrameUv(pt.x, pt.y, geom, flipH, flipV);
      return { x: mapped.x * width, y: mapped.y * height };
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (showGuides) {
      for (let sIdx = 0; sIdx < strokes.length; sIdx++) {
        const stroke = strokes[sIdx];
        if (stroke.kind !== 'polygon' || stroke.points.length < 3) continue;

        const isErase = stroke.mode === 'erase';
        const accent = isErase ? '#F43F5E' : '#E5A93C';
        const projected = stroke.points.map(project);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(projected[0].x, projected[0].y);
        for (let i = 1; i < projected.length; i++) {
          ctx.lineTo(projected[i].x, projected[i].y);
        }
        ctx.closePath();
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = isErase
          ? 'rgba(244, 63, 94, 0.9)'
          : 'rgba(255, 255, 255, 0.85)';
        ctx.stroke();

        // Draggable vertex handles
        ctx.setLineDash([]);
        for (let i = 0; i < projected.length; i++) {
          const p = projected[i];
          const isActive =
            activeVertex?.kind === 'stroke' &&
            activeVertex.strokeIndex === sIdx &&
            activeVertex.pointIndex === i;
          ctx.beginPath();
          ctx.arc(p.x, p.y, isActive ? 7 : 4.5, 0, Math.PI * 2);
          ctx.fillStyle = isActive ? accent : '#FFFFFF';
          ctx.fill();
          ctx.lineWidth = isActive ? 2.5 : 1.75;
          ctx.strokeStyle = isActive ? '#FFFFFF' : accent;
          ctx.stroke();
        }
        ctx.restore();
      }
    }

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
        ctx.fillStyle = 'rgba(229, 169, 60, 0.2)';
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

      ctx.setLineDash([]);
      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        const isFirstClosable = i === 0 && projected.length >= 3;
        const isActive =
          activeVertex?.kind === 'draft' && activeVertex.pointIndex === i;
        ctx.beginPath();
        ctx.arc(
          p.x,
          p.y,
          isActive || isFirstClosable ? 7 : 5,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = isActive
          ? '#E5A93C'
          : isFirstClosable
            ? '#E5A93C'
            : '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = isActive ? 2.5 : isFirstClosable ? 2 : 1.75;
        ctx.strokeStyle = isActive || isFirstClosable ? '#FFFFFF' : '#E5A93C';
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [
    containerWidth,
    containerHeight,
    imageWidth,
    imageHeight,
    imageRect,
    params,
    strokes,
    draftPolygonPoints,
    hoverPoint,
    activeVertex,
    showGuides,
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
      aria-label="Lớp chọn chủ thể"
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
          className="pointer-events-none h-full w-full"
        />
        <canvas
          ref={guideCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
      </div>
    </div>
  );
}
