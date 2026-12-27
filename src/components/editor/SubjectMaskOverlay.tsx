import { useEffect, useRef } from 'react';

import type {
  SubjectMaskResult,
  SubjectPromptPoint,
} from '@/engine/subjectMask.types';
import { computeFrameGeometry } from '@/engine/webglFilmRenderer';
import {
  createDefaultLightroomAdjustments,
  type FilmParams,
} from '@/types/film';
import { sourceUvToFrameUv } from '@/utils/retouchMaskGeometry';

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
  points: SubjectPromptPoint[];
  showMask: boolean;
  invertMask: boolean;
}

export function SubjectMaskOverlay({
  containerWidth,
  containerHeight,
  imageWidth,
  imageHeight,
  imageRect,
  params,
  maskResult,
  points,
  showMask,
  invertMask,
}: SubjectMaskOverlayProps) {
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);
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

    // Warm amber highlight (#E5A93C) using soft anti-aliased mask alpha
    for (let i = 0; i < len; i++) {
      const rawAlpha = invertMask ? 255 - src[i] : src[i];
      const offset = i * 4;
      if (rawAlpha > 0) {
        out[offset] = 229;
        out[offset + 1] = 169;
        out[offset + 2] = 60;
        out[offset + 3] = Math.round((rawAlpha / 255) * 115);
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

  const hasValidGeom = imageWidth > 0 && imageHeight > 0;
  const geom = hasValidGeom
    ? computeFrameGeometry(imageWidth, imageHeight, params, false)
    : null;
  const lr = params.lightroom ?? createDefaultLightroomAdjustments();
  const flipH = Boolean(lr.flipH);
  const flipV = Boolean(lr.flipV);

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

        {/* Click prompt pins projected from srcUv (hidden while previewing exposure) */}
        {showMask &&
          geom &&
          points.map((pt, idx) => {
            const mapped = sourceUvToFrameUv(pt.x, pt.y, geom, flipH, flipV);
            return (
              <span
                key={`${idx}-${pt.x.toFixed(3)}-${pt.y.toFixed(3)}`}
                style={{
                  left: `${mapped.x * 100}%`,
                  top: `${mapped.y * 100}%`,
                }}
                className={`pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md ${
                  pt.label === 1 ? 'bg-emerald-400' : 'bg-rose-500'
                }`}
              />
            );
          })}
      </div>
    </div>
  );
}
