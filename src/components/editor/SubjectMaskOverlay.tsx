import { useEffect, useRef } from 'react';

import type {
  SubjectMaskResult,
  SubjectPromptPoint,
} from '@/engine/subjectMask.types';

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
  imageRect: DisplayImageRect | null;
  maskResult: SubjectMaskResult | null;
  points: SubjectPromptPoint[];
  showMask: boolean;
  invertMask: boolean;
}

export function SubjectMaskOverlay({
  containerWidth,
  containerHeight,
  imageRect,
  maskResult,
  points,
  showMask,
  invertMask,
}: SubjectMaskOverlayProps) {
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!maskResult || !showMask) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    canvas.width = maskResult.width;
    canvas.height = maskResult.height;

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
  }, [maskResult, showMask, invertMask]);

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
        className="pointer-events-none absolute"
      >
        <canvas
          ref={maskCanvasRef}
          className="pointer-events-none h-full w-full"
        />

        {/* Click prompt pins (hidden together with mask while previewing exposure) */}
        {showMask && points.map((pt, idx) => (
          <span
            key={`${idx}-${pt.x.toFixed(3)}-${pt.y.toFixed(3)}`}
            style={{
              left: `${pt.x * 100}%`,
              top: `${pt.y * 100}%`,
            }}
            className={`pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md ${
              pt.label === 1 ? 'bg-emerald-400' : 'bg-rose-500'
            }`}
          />
        ))}
      </div>
    </div>
  );
}
