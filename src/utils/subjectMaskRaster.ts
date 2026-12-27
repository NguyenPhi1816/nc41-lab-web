import type { SubjectMaskBuffer } from '@/engine/subjectMask.types';

export type SubjectMaskShapeTool = 'polygon' | 'brush';
export type SubjectMaskStrokeMode = 'add' | 'erase';

export interface SubjectMaskStroke {
  kind: SubjectMaskShapeTool;
  mode: SubjectMaskStrokeMode;
  /** Points normalized to uncropped, unrotated source image UV [0..1]. */
  points: Array<{ x: number; y: number }>;
  /** Brush radius normalized to the source image's longest edge (0 for polygons). */
  radiusNorm: number;
}

export const DEFAULT_SUBJECT_MASK_MAX_EDGE = 768;
export const DEFAULT_SUBJECT_FEATHER_AMOUNT = 25;

export function computeSubjectMaskDimensions(
  imageWidth: number,
  imageHeight: number,
  maxEdge = DEFAULT_SUBJECT_MASK_MAX_EDGE
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(imageWidth));
  const safeH = Math.max(1, Math.round(imageHeight));
  const longest = Math.max(safeW, safeH);
  if (longest <= maxEdge) {
    return { width: safeW, height: safeH };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

/**
 * Separable box blur pass along horizontal then vertical axis using O(W*H)
 * sliding sums. 3 passes closely approximate a true Gaussian blur and work
 * identically across all browsers (including iOS Safari WebViews).
 */
function boxBlurHorizontal(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number
): void {
  const iarr = 1 / (radius + radius + 1);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const first = src[row];
    const last = src[row + width - 1];
    let val = (radius + 1) * first;
    let ti = row;
    let li = row;
    let ri = row + Math.min(radius, width - 1);

    for (let j = 0; j < radius; j++) {
      val += src[row + Math.min(j, width - 1)];
    }
    for (let j = 0; j <= radius; j++) {
      if (j >= width) break;
      const rightIdx = row + Math.min(j + radius, width - 1);
      val += src[rightIdx] - first;
      dst[ti++] = val * iarr;
      ri = rightIdx + 1;
    }
    for (let j = radius + 1; j < width - radius; j++) {
      val += src[ri++] - src[li++];
      dst[ti++] = val * iarr;
    }
    while (ti < row + width) {
      val += last - src[Math.min(li++, row + width - 1)];
      dst[ti++] = val * iarr;
    }
  }
}

function boxBlurVertical(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  radius: number
): void {
  const iarr = 1 / (radius + radius + 1);
  for (let x = 0; x < width; x++) {
    const first = src[x];
    const last = src[(height - 1) * width + x];
    let val = (radius + 1) * first;
    let ti = x;
    let li = x;
    let ri = Math.min(radius, height - 1) * width + x;

    for (let j = 0; j < radius; j++) {
      val += src[Math.min(j, height - 1) * width + x];
    }
    for (let j = 0; j <= radius; j++) {
      if (j >= height) break;
      const bottomIdx = Math.min(j + radius, height - 1) * width + x;
      val += src[bottomIdx] - first;
      dst[ti] = val * iarr;
      ti += width;
      ri = bottomIdx + width;
    }
    for (let j = radius + 1; j < height - radius; j++) {
      val += src[ri] - src[li];
      dst[ti] = val * iarr;
      li += width;
      ri += width;
      ti += width;
    }
    while (ti < height * width) {
      val += last - src[Math.min(li, (height - 1) * width + x)];
      dst[ti] = val * iarr;
      li += width;
      ti += width;
    }
  }
}

/**
 * Computes 3 box-blur radii whose combined variance approximates a Gaussian
 * with standard deviation `sigma`.
 */
function boxesForGauss(sigma: number, n: number): number[] {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl -= 1;
  wl = Math.max(1, wl);
  const wu = wl + 2;

  const mIdeal =
    (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) /
    (-4 * wl - 4);
  const m = Math.round(mIdeal);

  const radii: number[] = [];
  for (let i = 0; i < n; i++) {
    const size = i < m ? wl : wu;
    radii.push(Math.max(0, (size - 1) >> 1));
  }
  return radii;
}

/**
 * Applies smooth Gaussian-approximated feathering to a single-channel [0..255]
 * mask. `featherAmount` is in [0..100] and scales proportionally with the
 * mask's longest edge so softness feels consistent at any image resolution.
 */
export function applyFeatherToMask(
  sourceMask: Uint8Array,
  width: number,
  height: number,
  featherAmount: number
): Uint8Array {
  const len = width * height;
  if (len <= 0 || sourceMask.length < len) {
    return new Uint8Array(Math.max(0, len));
  }
  const clamped = Math.max(0, Math.min(100, featherAmount));
  if (clamped < 0.5) {
    return sourceMask.slice(0, len);
  }

  const longest = Math.max(width, height);
  const sigma = (clamped / 100) * longest * 0.035;
  if (sigma < 0.4) {
    return sourceMask.slice(0, len);
  }

  const radii = boxesForGauss(sigma, 3).filter((r) => r > 0);
  if (radii.length === 0) {
    return sourceMask.slice(0, len);
  }

  let bufA = new Float32Array(len);
  let bufB = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    bufA[i] = sourceMask[i];
  }

  for (const r of radii) {
    const clampedR = Math.min(r, Math.max(1, Math.min(width, height) - 1));
    boxBlurHorizontal(bufA, bufB, width, height, clampedR);
    boxBlurVertical(bufB, bufA, width, height, clampedR);
  }

  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const v = Math.round(bufA[i]);
    out[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  return out;
}

/**
 * Checks whether any pixel in a mask has meaningful foreground coverage.
 */
export function hasMaskCoverage(mask: Uint8Array): boolean {
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] > 2) return true;
  }
  return false;
}

/**
 * Rasterizes an optional restored base mask plus ordered user polygon/brush
 * strokes (add = white, erase = black) into an un-feathered single-channel
 * [0..255] mask aligned to uncropped srcUv space.
 */
export function rasterizeHardSubjectMask(
  width: number,
  height: number,
  strokes: SubjectMaskStroke[],
  baseMask: SubjectMaskBuffer | null
): Uint8Array {
  const len = Math.max(0, width * height);
  if (len === 0) return new Uint8Array(0);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return new Uint8Array(len);
  }

  try {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);

    if (
      baseMask &&
      baseMask.width > 0 &&
      baseMask.height > 0 &&
      baseMask.data.length >= baseMask.width * baseMask.height
    ) {
      const baseCanvas = document.createElement('canvas');
      baseCanvas.width = baseMask.width;
      baseCanvas.height = baseMask.height;
      const baseCtx = baseCanvas.getContext('2d');
      if (baseCtx) {
        const pxCount = baseMask.width * baseMask.height;
        const imgData = baseCtx.createImageData(baseMask.width, baseMask.height);
        const rgba = imgData.data;
        for (let i = 0; i < pxCount; i++) {
          const v = baseMask.data[i];
          const off = i * 4;
          rgba[off] = v;
          rgba[off + 1] = v;
          rgba[off + 2] = v;
          rgba[off + 3] = 255;
        }
        baseCtx.putImageData(imgData, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(baseCanvas, 0, 0, width, height);
      }
      baseCanvas.width = 0;
      baseCanvas.height = 0;
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const longest = Math.max(width, height);

    for (const stroke of strokes) {
      if (stroke.points.length === 0) continue;
      const color = stroke.mode === 'erase' ? '#000000' : '#FFFFFF';
      ctx.fillStyle = color;
      ctx.strokeStyle = color;

      if (stroke.kind === 'polygon' && stroke.points.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x * width, stroke.points[0].y * height);
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x * width, stroke.points[i].y * height);
        }
        ctx.closePath();
        ctx.fill();
        continue;
      }

      const radiusPx = Math.max(1.5, stroke.radiusNorm * longest);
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

    const rgba = ctx.getImageData(0, 0, width, height).data;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      out[i] = rgba[i * 4];
    }
    return out;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
