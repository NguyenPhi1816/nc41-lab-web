import { useEffect, useRef } from 'react';

import type { DisplayImageRect } from './SubjectMaskOverlay';
import { computeFrameGeometry } from '@/engine/webglFilmRenderer';
import {
  createDefaultLightroomAdjustments,
  type FilmParams,
} from '@/types/film';
import {
  sourceUvToFrameUv,
  type RemovalStroke,
} from '@/utils/retouchMaskGeometry';

interface ObjectRemovalOverlayProps {
  containerWidth: number;
  containerHeight: number;
  imageWidth: number;
  imageHeight: number;
  imageRect: DisplayImageRect | null;
  params: FilmParams;
  strokes: RemovalStroke[];
}

export function ObjectRemovalOverlay({
  containerWidth,
  containerHeight,
  imageWidth,
  imageHeight,
  imageRect,
  params,
  strokes,
}: ObjectRemovalOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imageRect || imageWidth <= 0 || imageHeight <= 0) return;

    const width = Math.max(1, Math.round(imageRect.w * containerWidth));
    const height = Math.max(1, Math.round(imageRect.h * containerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxW = Math.max(1, Math.round(width * dpr));
    const pxH = Math.max(1, Math.round(height * dpr));

    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (strokes.length === 0) return;

    const geom = computeFrameGeometry(imageWidth, imageHeight, params, false);
    const lr = params.lightroom ?? createDefaultLightroomAdjustments();
    const flipH = Boolean(lr.flipH);
    const flipV = Boolean(lr.flipV);
    const srcLongest = Math.max(imageWidth, imageHeight);
    const frameScale =
      geom.effWidth > 0 ? width / Math.max(1, geom.effWidth) : 1;

    ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
    ctx.fillStyle = 'rgba(244, 63, 94, 0.55)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of strokes) {
      if (stroke.points.length === 0) continue;
      const radiusPx = Math.max(
        3,
        stroke.radiusNorm * srcLongest * Math.max(frameScale, 0.01)
      );

      if (stroke.points.length === 1) {
        const mapped = sourceUvToFrameUv(
          stroke.points[0].x,
          stroke.points[0].y,
          geom,
          flipH,
          flipV
        );
        ctx.beginPath();
        ctx.arc(mapped.x * width, mapped.y * height, radiusPx, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.lineWidth = radiusPx * 2;
        ctx.beginPath();
        const first = sourceUvToFrameUv(
          stroke.points[0].x,
          stroke.points[0].y,
          geom,
          flipH,
          flipV
        );
        ctx.moveTo(first.x * width, first.y * height);
        for (let i = 1; i < stroke.points.length; i++) {
          const mapped = sourceUvToFrameUv(
            stroke.points[i].x,
            stroke.points[i].y,
            geom,
            flipH,
            flipV
          );
          ctx.lineTo(mapped.x * width, mapped.y * height);
        }
        ctx.stroke();
      }
    }
  }, [
    containerWidth,
    containerHeight,
    imageWidth,
    imageHeight,
    imageRect,
    params,
    strokes,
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

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-label="Lớp tô vùng xóa vật thể"
    >
      <canvas
        ref={canvasRef}
        style={{
          left: `${imageRect.x * containerWidth}px`,
          top: `${imageRect.y * containerHeight}px`,
          width: `${imageRect.w * containerWidth}px`,
          height: `${imageRect.h * containerHeight}px`,
        }}
        className="pointer-events-none absolute"
      />
    </div>
  );
}
