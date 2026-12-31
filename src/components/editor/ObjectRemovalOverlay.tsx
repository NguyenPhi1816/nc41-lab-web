import { useEffect, useRef } from 'react';

import type { DisplayImageRect } from './LocalMaskOverlay';
import { computeFrameGeometry } from '@/engine/webglFilmRenderer';
import {
  createDefaultLightroomAdjustments,
  type FilmParams,
} from '@/types/film';
import {
  sourceUvToFrameUv,
  type RemovalStroke,
} from '@/utils/retouchMaskGeometry';

export type ActivePolygonVertex =
  | { kind: 'draft'; pointIndex: number }
  | { kind: 'stroke'; strokeIndex: number; pointIndex: number };

interface ObjectRemovalOverlayProps {
  containerWidth: number;
  containerHeight: number;
  imageWidth: number;
  imageHeight: number;
  imageRect: DisplayImageRect | null;
  params: FilmParams;
  strokes: RemovalStroke[];
  draftPolygonPoints?: Array<{ x: number; y: number }>;
  hoverPoint?: { x: number; y: number } | null;
  spotHoverCursor?: {
    point: { x: number; y: number };
    radiusNorm: number;
  } | null;
  smoothPreviewStroke?: {
    points: Array<{ x: number; y: number }>;
    radiusNorm: number;
  } | null;
  activeVertex?: ActivePolygonVertex | null;
}

export function ObjectRemovalOverlay({
  containerWidth,
  containerHeight,
  imageWidth,
  imageHeight,
  imageRect,
  params,
  strokes,
  draftPolygonPoints = [],
  hoverPoint = null,
  spotHoverCursor = null,
  smoothPreviewStroke = null,
  activeVertex = null,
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

    if (
      strokes.length === 0 &&
      draftPolygonPoints.length === 0 &&
      !spotHoverCursor &&
      !smoothPreviewStroke
    ) {
      return;
    }

    const geom = computeFrameGeometry(imageWidth, imageHeight, params, false);
    const lr = params.lightroom ?? createDefaultLightroomAdjustments();
    const flipH = Boolean(lr.flipH);
    const flipV = Boolean(lr.flipV);
    const srcLongest = Math.max(imageWidth, imageHeight);
    const frameScale =
      geom.effWidth > 0 ? width / Math.max(1, geom.effWidth) : 1;

    const project = (pt: { x: number; y: number }) => {
      const mapped = sourceUvToFrameUv(pt.x, pt.y, geom, flipH, flipV);
      return { x: mapped.x * width, y: mapped.y * height };
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let sIdx = 0; sIdx < strokes.length; sIdx++) {
      const stroke = strokes[sIdx];
      if (stroke.points.length === 0) continue;

      if (stroke.kind === 'polygon' && stroke.points.length >= 3) {
        const projected = stroke.points.map(project);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(projected[0].x, projected[0].y);
        for (let i = 1; i < projected.length; i++) {
          ctx.lineTo(projected[i].x, projected[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(244, 63, 94, 0.42)';
        ctx.fill();
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.stroke();

        // Draggable vertex handles for closed polygons
        ctx.setLineDash([]);
        for (let i = 0; i < projected.length; i++) {
          const p = projected[i];
          const isActive =
            activeVertex?.kind === 'stroke' &&
            activeVertex.strokeIndex === sIdx &&
            activeVertex.pointIndex === i;
          ctx.beginPath();
          ctx.arc(p.x, p.y, isActive ? 7 : 5, 0, Math.PI * 2);
          ctx.fillStyle = isActive ? '#E5A93C' : '#FFFFFF';
          ctx.fill();
          ctx.lineWidth = isActive ? 2.5 : 1.75;
          ctx.strokeStyle = isActive ? '#FFFFFF' : '#F43F5E';
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }

      ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
      ctx.fillStyle = 'rgba(244, 63, 94, 0.55)';
      const radiusPx = Math.max(
        3,
        stroke.radiusNorm * srcLongest * Math.max(frameScale, 0.01)
      );

      if (stroke.points.length === 1) {
        const p = project(stroke.points[0]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, radiusPx, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.lineWidth = radiusPx * 2;
        ctx.beginPath();
        const first = project(stroke.points[0]);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < stroke.points.length; i++) {
          const p = project(stroke.points[i]);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
    }

    // Draw active polygonal lasso draft
    if (draftPolygonPoints.length > 0) {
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
        ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
        ctx.fill();
      }

      // Main polyline
      ctx.beginPath();
      ctx.moveTo(projected[0].x, projected[0].y);
      for (let i = 1; i < projected.length; i++) {
        ctx.lineTo(projected[i].x, projected[i].y);
      }
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.stroke();

      // Rubber-band line to cursor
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

      // Vertex handles (highlight first point when polygon can be closed or dragged vertex)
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
            ? '#F43F5E'
            : '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = isActive ? 2.5 : isFirstClosable ? 2 : 1.75;
        ctx.strokeStyle = isActive || isFirstClosable ? '#FFFFFF' : '#F43F5E';
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw live translucent trail while dragging Frequency Separation smooth brush
    if (smoothPreviewStroke && smoothPreviewStroke.points.length > 0) {
      const radiusPx = Math.max(
        3,
        smoothPreviewStroke.radiusNorm * srcLongest * Math.max(frameScale, 0.01)
      );
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(229, 169, 60, 0.30)';
      ctx.fillStyle = 'rgba(229, 169, 60, 0.30)';
      if (smoothPreviewStroke.points.length === 1) {
        const p = project(smoothPreviewStroke.points[0]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, radiusPx, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.lineWidth = radiusPx * 2;
        ctx.beginPath();
        const first = project(smoothPreviewStroke.points[0]);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < smoothPreviewStroke.points.length; i++) {
          const p = project(smoothPreviewStroke.points[i]);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw Spot Healing circular brush reticle on hover
    if (spotHoverCursor) {
      const center = project(spotHoverCursor.point);
      const radiusPx = Math.max(
        4,
        spotHoverCursor.radiusNorm * srcLongest * Math.max(frameScale, 0.01)
      );
      ctx.save();
      ctx.beginPath();
      ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(center.x, center.y, 1.75, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.fill();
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
    spotHoverCursor,
    smoothPreviewStroke,
    activeVertex,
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
