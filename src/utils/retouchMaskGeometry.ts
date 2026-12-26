import type { ComputedFrameGeometry } from '@/engine/webglFilmRenderer';

export interface RemovalStroke {
  /** 'brush' draws thick rounded strokes; 'polygon' fills a closed polygonal lasso shape. */
  kind?: 'brush' | 'polygon';
  /** Points normalized to uncropped, unrotated source image UV [0..1]. */
  points: Array<{ x: number; y: number }>;
  /** Brush radius normalized to the source image's longest edge (0 for polygons). */
  radiusNorm: number;
}

/**
 * Mirrors transformFrameUvToSource() in filmShaders.ts so brush coordinates
 * always land in uncropped, unrotated srcUv space regardless of crop/rotate/flip.
 */
export function frameUvToSourceUv(
  frameX: number,
  frameY: number,
  geom: ComputedFrameGeometry,
  flipH: boolean,
  flipV: boolean
): { x: number; y: number } {
  let u = geom.cropUvOffsetX + frameX * geom.cropUvScaleX;
  let v = geom.cropUvOffsetY + frameY * geom.cropUvScaleY;

  if (flipH) u = 1 - u;
  if (flipV) v = 1 - v;

  if (Math.abs(geom.straightenRad) > 0.0005) {
    const px = u - 0.5;
    const py = v - 0.5;
    const qx = px * geom.orientedAspect;
    const qy = py;
    const c = Math.cos(-geom.straightenRad);
    const s = Math.sin(-geom.straightenRad);
    const rx = (qx * c - qy * s) / Math.max(geom.straightenScale, 1);
    const ry = (qx * s + qy * c) / Math.max(geom.straightenScale, 1);
    u = rx / Math.max(geom.orientedAspect, 0.001) + 0.5;
    v = ry + 0.5;
  }

  if (geom.rotCode === 1) {
    return { x: v, y: 1 - u };
  }
  if (geom.rotCode === 2) {
    return { x: 1 - u, y: 1 - v };
  }
  if (geom.rotCode === 3) {
    return { x: 1 - v, y: u };
  }
  return { x: u, y: v };
}

/**
 * Exact inverse of frameUvToSourceUv() for projecting stored srcUv brush
 * strokes back into the current cropped/rotated display canvas.
 */
export function sourceUvToFrameUv(
  srcX: number,
  srcY: number,
  geom: ComputedFrameGeometry,
  flipH: boolean,
  flipV: boolean
): { x: number; y: number } {
  let u = srcX;
  let v = srcY;

  if (geom.rotCode === 1) {
    const tmpU = 1 - srcY;
    const tmpV = srcX;
    u = tmpU;
    v = tmpV;
  } else if (geom.rotCode === 2) {
    u = 1 - srcX;
    v = 1 - srcY;
  } else if (geom.rotCode === 3) {
    const tmpU = srcY;
    const tmpV = 1 - srcX;
    u = tmpU;
    v = tmpV;
  }

  if (Math.abs(geom.straightenRad) > 0.0005) {
    const px = u - 0.5;
    const py = v - 0.5;
    const rx = px * geom.orientedAspect * Math.max(geom.straightenScale, 1);
    const ry = py * Math.max(geom.straightenScale, 1);
    const c = Math.cos(geom.straightenRad);
    const s = Math.sin(geom.straightenRad);
    const qx = rx * c - ry * s;
    const qy = rx * s + ry * c;
    u = qx / Math.max(geom.orientedAspect, 0.001) + 0.5;
    v = qy + 0.5;
  }

  if (flipH) u = 1 - u;
  if (flipV) v = 1 - v;

  return {
    x: (u - geom.cropUvOffsetX) / Math.max(geom.cropUvScaleX, 1e-4),
    y: (v - geom.cropUvOffsetY) / Math.max(geom.cropUvScaleY, 1e-4),
  };
}

/**
 * Renders stored srcUv brush strokes into a binary grayscale PNG Blob
 * (white = remove, black = keep) aligned to the clean source image dimensions.
 */
export async function renderStrokesToMaskPngBlob(
  strokes: RemovalStroke[],
  width: number,
  height: number
): Promise<Blob | null> {
  if (strokes.length === 0 || width <= 0 || height <= 0) return null;

  const canvas = document.createElement('canvas');
  try {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#FFFFFF';
    ctx.fillStyle = '#FFFFFF';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const longest = Math.max(width, height);
    for (const stroke of strokes) {
      if (stroke.points.length === 0) continue;
      if (stroke.kind === 'polygon' && stroke.points.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(
          stroke.points[0].x * width,
          stroke.points[0].y * height
        );
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(
            stroke.points[i].x * width,
            stroke.points[i].y * height
          );
        }
        ctx.closePath();
        ctx.fill();
        continue;
      }

      const radiusPx = Math.max(2, stroke.radiusNorm * longest);
      if (stroke.points.length === 1) {
        const pt = stroke.points[0];
        ctx.beginPath();
        ctx.arc(pt.x * width, pt.y * height, radiusPx, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.lineWidth = radiusPx * 2;
        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x * width, stroke.points[0].y * height);
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x * width, stroke.points[i].y * height);
        }
        ctx.stroke();
      }
    }

    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (blob) => resolve(blob && blob.size > 0 ? blob : null),
        'image/png'
      );
    });
  } catch {
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
