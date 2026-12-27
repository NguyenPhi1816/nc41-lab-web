import {
  createDefaultLocalMaskAdjustments,
  getActiveLocalMasks,
  MAX_LOCAL_MASKS,
  type BrushMaskComponent,
  type BrushStroke,
  type ColorRangeComponent,
  type LinearGradientComponent,
  type LocalMaskComponent,
  type LocalMaskLayer,
  type LocalMaskOperation,
  type LuminanceRangeComponent,
  type PackedLocalMasksBuffer,
  type PolygonMaskComponent,
  type RadialGradientComponent,
} from '@/types/localMask';
import { applyFeatherToMask } from '@/utils/subjectMaskRaster';

export interface MaskSampleSource {
  width: number;
  height: number;
  /** Straight RGBA8 sRGB pixels aligned to uncropped srcUv space */
  rgba: Uint8ClampedArray;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-6) {
    return x >= edge1 ? 1 : 0;
  }
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function computeLocalMaskResolution(
  imageWidth: number,
  imageHeight: number,
  maxEdge = 512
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
 * Samples an averaged 5x5 sRGB color patch at normalized srcUv [0..1]
 * for stable, noise-free Lightroom-style Color Range eyedropper picking.
 */
export function sampleColorAtSourceUv(
  sample: MaskSampleSource | null,
  u: number,
  v: number
): { r: number; g: number; b: number } {
  if (!sample || sample.width <= 0 || sample.height <= 0) {
    return { r: 0.5, g: 0.5, b: 0.5 };
  }
  const cx = Math.round(clamp(u, 0, 1) * (sample.width - 1));
  const cy = Math.round(clamp(v, 0, 1) * (sample.height - 1));
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  for (let dy = -2; dy <= 2; dy++) {
    const py = clamp(cy + dy, 0, sample.height - 1);
    for (let dx = -2; dx <= 2; dx++) {
      const px = clamp(cx + dx, 0, sample.width - 1);
      const off = (py * sample.width + px) * 4;
      sumR += sample.rgba[off];
      sumG += sample.rgba[off + 1];
      sumB += sample.rgba[off + 2];
      count += 1;
    }
  }
  const inv = 1 / Math.max(1, count * 255);
  return {
    r: sumR * inv,
    g: sumG * inv,
    b: sumB * inv,
  };
}

function rasterizeLinearComponent(
  comp: LinearGradientComponent,
  width: number,
  height: number
): Uint8Array {
  const out = new Uint8Array(width * height);
  const aspect = width / Math.max(1, height);
  const x1 = comp.x1 * aspect;
  const y1 = comp.y1;
  const x2 = comp.x2 * aspect;
  const y2 = comp.y2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;

  if (lenSq < 1e-8) {
    out.fill(255);
    return out;
  }

  const invLenSq = 1 / lenSq;
  const invW = width > 1 ? 1 / (width - 1) : 0;
  const invH = height > 1 ? 1 / (height - 1) : 0;

  for (let y = 0; y < height; y++) {
    const v = y * invH;
    const vy = (v - y1) * dy;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const u = x * invW * aspect;
      const t = ((u - x1) * dx + vy) * invLenSq;
      const alpha = 1 - smoothstep(0, 1, t);
      out[row + x] = Math.round(alpha * 255);
    }
  }
  return out;
}

function rasterizeRadialComponent(
  comp: RadialGradientComponent,
  width: number,
  height: number
): Uint8Array {
  const out = new Uint8Array(width * height);
  const rx = Math.max(0.005, comp.rx);
  const ry = Math.max(0.005, comp.ry);
  const cosR = Math.cos(-comp.rotation);
  const sinR = Math.sin(-comp.rotation);
  const aspect = width / Math.max(1, height);
  const invRx = 1 / (rx * aspect);
  const invRy = 1 / ry;
  const featherRatio = clamp(comp.feather / 100, 0, 1);
  const innerEdge = Math.max(0, 1 - featherRatio);
  const invW = width > 1 ? 1 / (width - 1) : 0;
  const invH = height > 1 ? 1 / (height - 1) : 0;

  for (let y = 0; y < height; y++) {
    const dy = y * invH - comp.cy;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const dx = (x * invW - comp.cx) * aspect;
      const lx = (dx * cosR - dy * sinR) * invRx;
      const ly = (dx * sinR + dy * cosR) * invRy;
      const dist = Math.hypot(lx, ly);
      let alpha: number;
      if (dist <= innerEdge) {
        alpha = 1;
      } else if (dist >= 1) {
        alpha = 0;
      } else {
        alpha = 1 - smoothstep(innerEdge, 1, dist);
      }
      out[row + x] = Math.round(alpha * 255);
    }
  }
  return out;
}

const BRUSH_TIP_SIZE = 128;
const brushTipCache = new Map<string, HTMLCanvasElement>();
let reusableBrushCanvas: HTMLCanvasElement | null = null;
let reusableStrokeCanvas: HTMLCanvasElement | null = null;

function getScratchCanvas(
  existing: HTMLCanvasElement | null,
  width: number,
  height: number
): HTMLCanvasElement {
  const c = existing ?? document.createElement('canvas');
  if (c.width !== width) c.width = width;
  if (c.height !== height) c.height = height;
  return c;
}

/**
 * Returns a cached 128x128 white soft-edged radial brush tip sprite for a
 * given feather value (quantized to 5% steps). Using drawImage() with cached
 * sprites is dramatically faster than per-dab gradients or full-image blur.
 */
export function getBrushTipSprite(
  feather: number,
  colorRgb = '255,255,255'
): HTMLCanvasElement {
  const q = Math.round(clamp(feather, 0, 100) / 5) * 5;
  const key = `${colorRgb}:${q}`;
  const cached = brushTipCache.get(key);
  if (cached) return cached;

  const c = document.createElement('canvas');
  c.width = BRUSH_TIP_SIZE;
  c.height = BRUSH_TIP_SIZE;
  const ctx = c.getContext('2d');
  if (ctx) {
    const half = BRUSH_TIP_SIZE * 0.5;
    const f = q / 100;
    const innerR = half * (1 - f * 0.92);
    const midR = innerR + (half - innerR) * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    if (f <= 0.01) {
      grad.addColorStop(0, `rgba(${colorRgb},1)`);
      grad.addColorStop(0.95, `rgba(${colorRgb},1)`);
      grad.addColorStop(1, `rgba(${colorRgb},0)`);
    } else {
      grad.addColorStop(0, `rgba(${colorRgb},1)`);
      grad.addColorStop(clamp(innerR / half, 0, 0.98), `rgba(${colorRgb},1)`);
      grad.addColorStop(clamp(midR / half, 0, 0.99), `rgba(${colorRgb},0.48)`);
      grad.addColorStop(1, `rgba(${colorRgb},0)`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, BRUSH_TIP_SIZE, BRUSH_TIP_SIZE);
  }
  brushTipCache.set(key, c);
  return c;
}

/**
 * Normalizes a BrushMaskComponent into its ordered array of strokes,
 * supporting both grouped `strokes` and legacy single-stroke `points`.
 */
export function getBrushStrokes(comp: BrushMaskComponent): BrushStroke[] {
  if (Array.isArray(comp.strokes) && comp.strokes.length > 0) {
    return comp.strokes;
  }
  if (Array.isArray(comp.points) && comp.points.length > 0) {
    return [
      {
        points: comp.points,
        radiusNorm: comp.radiusNorm,
        feather: comp.feather,
        flow: comp.flow,
      },
    ];
  }
  return [];
}

export function stampBrushStroke(
  ctx: CanvasRenderingContext2D,
  stroke: BrushStroke,
  width: number,
  height: number,
  colorRgb = '255,255,255'
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  const longest = Math.max(width, height);
  const radiusPx = Math.max(2, stroke.radiusNorm * longest);
  const diameter = radiusPx * 2;
  const step = Math.max(1.5, radiusPx * 0.24);
  const tip = getBrushTipSprite(stroke.feather, colorRgb);

  if (pts.length === 1) {
    ctx.drawImage(
      tip,
      pts[0].x * width - radiusPx,
      pts[0].y * height - radiusPx,
      diameter,
      diameter
    );
    return;
  }

  let prevX = pts[0].x * width;
  let prevY = pts[0].y * height;
  ctx.drawImage(tip, prevX - radiusPx, prevY - radiusPx, diameter, diameter);

  for (let i = 1; i < pts.length; i++) {
    const curX = pts[i].x * width;
    const curY = pts[i].y * height;
    const dx = curX - prevX;
    const dy = curY - prevY;
    const dist = Math.hypot(dx, dy);
    if (dist < step * 0.5) continue;

    const steps = Math.max(1, Math.ceil(dist / step));
    const invSteps = 1 / steps;
    for (let s = 1; s <= steps; s++) {
      const t = s * invSteps;
      const x = prevX + dx * t;
      const y = prevY + dy * t;
      ctx.drawImage(tip, x - radiusPx, y - radiusPx, diameter, diameter);
    }
    prevX = curX;
    prevY = curY;
  }
}

function rasterizeBrushComponent(
  comp: BrushMaskComponent,
  width: number,
  height: number
): Uint8Array {
  const len = width * height;
  const strokes = getBrushStrokes(comp);
  if (strokes.length === 0 || len === 0) return new Uint8Array(len);

  reusableBrushCanvas = getScratchCanvas(reusableBrushCanvas, width, height);
  const ctx = reusableBrushCanvas.getContext('2d', {
    willReadFrequently: true,
  });
  if (!ctx) return new Uint8Array(len);

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, width, height);

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    const flowAlpha = clamp(stroke.flow / 100, 0.05, 1);
    const isErase = stroke.op === 'subtract';
    const prevOp: GlobalCompositeOperation = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = isErase ? 'destination-out' : 'source-over';

    if (flowAlpha >= 0.99) {
      ctx.globalAlpha = 1;
      stampBrushStroke(ctx, stroke, width, height);
    } else {
      // Composite low-flow stroke uniformly so overlapping dabs don't double-darken
      reusableStrokeCanvas = getScratchCanvas(
        reusableStrokeCanvas,
        width,
        height
      );
      const sCtx = reusableStrokeCanvas.getContext('2d');
      if (sCtx) {
        sCtx.globalCompositeOperation = 'source-over';
        sCtx.globalAlpha = 1;
        sCtx.clearRect(0, 0, width, height);
        stampBrushStroke(sCtx, stroke, width, height);
        ctx.globalAlpha = flowAlpha;
        ctx.drawImage(reusableStrokeCanvas, 0, 0);
        ctx.globalAlpha = 1;
      }
    }
    ctx.globalCompositeOperation = prevOp;
  }

  // Read alpha channel directly (cleared canvas has alpha=0 outside strokes)
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = rgba[i * 4 + 3];
  }
  return out;
}

function rasterizePolygonComponent(
  comp: PolygonMaskComponent,
  width: number,
  height: number
): Uint8Array {
  const len = width * height;
  if (comp.points.length < 3 || len === 0) return new Uint8Array(len);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return new Uint8Array(len);

  try {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(comp.points[0].x * width, comp.points[0].y * height);
    for (let i = 1; i < comp.points.length; i++) {
      ctx.lineTo(comp.points[i].x * width, comp.points[i].y * height);
    }
    ctx.closePath();
    ctx.fill();

    const rgba = ctx.getImageData(0, 0, width, height).data;
    const hard = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      hard[i] = rgba[i * 4];
    }
    return comp.feather >= 0.5
      ? applyFeatherToMask(hard, width, height, comp.feather)
      : hard;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function rasterizeLuminanceComponent(
  comp: LuminanceRangeComponent,
  width: number,
  height: number,
  sample: MaskSampleSource | null
): Uint8Array {
  const out = new Uint8Array(width * height);
  if (!sample || sample.width <= 0 || sample.height <= 0) {
    return out;
  }

  const minL = clamp(Math.min(comp.minLuma, comp.maxLuma), 0, 1);
  const maxL = clamp(Math.max(comp.minLuma, comp.maxLuma), 0, 1);
  const soft = Math.max(0.015, (clamp(comp.feather, 0, 100) / 100) * 0.25);
  const sW = sample.width;
  const sH = sample.height;
  const rgba = sample.rgba;
  const scaleX = sW / Math.max(1, width);
  const scaleY = sH / Math.max(1, height);

  for (let y = 0; y < height; y++) {
    const sy = Math.min(sH - 1, Math.floor(y * scaleY));
    const sRow = sy * sW;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const sx = Math.min(sW - 1, Math.floor(x * scaleX));
      const off = (sRow + sx) * 4;
      const luma =
        (0.2126 * rgba[off] + 0.7152 * rgba[off + 1] + 0.0722 * rgba[off + 2]) /
        255;
      const loPass = smoothstep(minL - soft, minL + soft * 0.15, luma);
      const hiPass = 1 - smoothstep(maxL - soft * 0.15, maxL + soft, luma);
      out[row + x] = Math.round(clamp(loPass * hiPass, 0, 1) * 255);
    }
  }
  return out;
}

function rasterizeColorComponent(
  comp: ColorRangeComponent,
  width: number,
  height: number,
  sample: MaskSampleSource | null
): Uint8Array {
  const out = new Uint8Array(width * height);
  if (!sample || sample.width <= 0 || sample.height <= 0) {
    return out;
  }

  const tr = clamp(comp.targetR, 0, 1);
  const tg = clamp(comp.targetG, 0, 1);
  const tb = clamp(comp.targetB, 0, 1);
  // Tolerance maps [5..100] -> color distance radius [0.05..0.68]
  const radius = 0.03 + (clamp(comp.tolerance, 5, 100) / 100) * 0.62;
  const soft = Math.max(0.02, (clamp(comp.feather, 0, 100) / 100) * radius * 0.9);
  const inner = Math.max(0, radius - soft * 0.5);
  const outer = radius + soft * 0.5;

  const sW = sample.width;
  const sH = sample.height;
  const rgba = sample.rgba;
  const scaleX = sW / Math.max(1, width);
  const scaleY = sH / Math.max(1, height);

  for (let y = 0; y < height; y++) {
    const sy = Math.min(sH - 1, Math.floor(y * scaleY));
    const sRow = sy * sW;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const sx = Math.min(sW - 1, Math.floor(x * scaleX));
      const off = (sRow + sx) * 4;
      const r = rgba[off] / 255;
      const g = rgba[off + 1] / 255;
      const b = rgba[off + 2] / 255;
      // Perceptually weighted sRGB distance (redmean-inspired)
      const rMean = 0.5 * (r + tr);
      const dr = r - tr;
      const dg = g - tg;
      const db = b - tb;
      const dist = Math.sqrt(
        (2 + rMean) * dr * dr + 4 * dg * dg + (3 - rMean) * db * db
      ) * 0.35;
      const alpha = 1 - smoothstep(inner, outer, dist);
      out[row + x] = Math.round(alpha * 255);
    }
  }
  return out;
}

function rasterizeComponent(
  comp: LocalMaskComponent,
  width: number,
  height: number,
  sample: MaskSampleSource | null
): Uint8Array {
  switch (comp.type) {
    case 'linear':
      return rasterizeLinearComponent(comp, width, height);
    case 'radial':
      return rasterizeRadialComponent(comp, width, height);
    case 'brush':
      return rasterizeBrushComponent(comp, width, height);
    case 'polygon':
      return rasterizePolygonComponent(comp, width, height);
    case 'luminance':
      return rasterizeLuminanceComponent(comp, width, height, sample);
    case 'color':
      return rasterizeColorComponent(comp, width, height, sample);
  }
}

export function rasterizeLocalMaskLayer(
  layer: LocalMaskLayer,
  width: number,
  height: number,
  sample: MaskSampleSource | null
): Uint8Array {
  const len = Math.max(0, width * height);
  const acc = new Uint8Array(len);
  if (len === 0 || layer.components.length === 0) {
    return acc;
  }

  for (const comp of layer.components) {
    const part = rasterizeComponent(comp, width, height, sample);
    if (comp.op === 'subtract') {
      for (let i = 0; i < len; i++) {
        const next = acc[i] - part[i];
        acc[i] = next > 0 ? next : 0;
      }
    } else if (comp.type === 'brush') {
      // Additive build-up for brush strokes (respects flow)
      for (let i = 0; i < len; i++) {
        const next = acc[i] + part[i];
        acc[i] = next < 255 ? next : 255;
      }
    } else {
      // Screen blend for gradients, polygons, and range masks
      for (let i = 0; i < len; i++) {
        const a = acc[i];
        const b = part[i];
        if (b > 0) {
          acc[i] = a === 0 ? b : Math.round(a + b - (a * b) / 255);
        }
      }
    }
  }

  if (layer.inverted) {
    for (let i = 0; i < len; i++) {
      acc[i] = 255 - acc[i];
    }
  }

  return acc;
}

export function rasterizeAllLocalMasks(
  masks: LocalMaskLayer[] | undefined,
  width: number,
  height: number,
  sample: MaskSampleSource | null
): PackedLocalMasksBuffer | null {
  const active = getActiveLocalMasks(masks);
  if (active.length === 0 || width <= 0 || height <= 0) {
    return null;
  }

  const count = Math.min(active.length, MAX_LOCAL_MASKS);
  const pxCount = width * height;
  const pack0 = new Uint8Array(pxCount * 4);
  const pack1 = count > 4 ? new Uint8Array(pxCount * 4) : null;
  const perMaskAlpha: Uint8Array[] = [];
  const maskIds: string[] = [];

  for (let m = 0; m < count; m++) {
    const layer = active[m];
    const alpha = rasterizeLocalMaskLayer(layer, width, height, sample);
    perMaskAlpha.push(alpha);
    maskIds.push(layer.id);

    const targetPack = m < 4 ? pack0 : pack1;
    const channel = m % 4;
    if (targetPack) {
      for (let i = 0; i < pxCount; i++) {
        targetPack[i * 4 + channel] = alpha[i];
      }
    }
  }

  return {
    width,
    height,
    count,
    pack0,
    pack1,
    perMaskAlpha,
    maskIds,
  };
}

/**
 * Runtime validator / sanitizer for persisted LocalMaskLayer JSON arrays.
 */
export function sanitizeLocalMasks(raw: unknown): LocalMaskLayer[] {
  if (!Array.isArray(raw)) return [];
  const result: LocalMaskLayer[] = [];

  const num = (v: unknown, fallback: number, lo: number, hi: number): number => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? clamp(n, lo, hi) : fallback;
  };

  for (const item of raw.slice(0, MAX_LOCAL_MASKS)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim().slice(0, 64)
        : `mask_${result.length + 1}`;
    const name =
      typeof rec.name === 'string' && rec.name.trim()
        ? rec.name.trim().slice(0, 48)
        : `Mask ${result.length + 1}`;
    const enabled = rec.enabled !== false;
    const inverted = Boolean(rec.inverted);

    const components: LocalMaskComponent[] = [];
    if (Array.isArray(rec.components)) {
      for (const cRaw of rec.components.slice(0, 48)) {
        if (!cRaw || typeof cRaw !== 'object') continue;
        const c = cRaw as Record<string, unknown>;
        const cid =
          typeof c.id === 'string' && c.id.trim()
            ? c.id.trim().slice(0, 64)
            : `comp_${components.length + 1}`;
        const op: LocalMaskOperation =
          c.op === 'subtract' ? 'subtract' : 'add';

        if (c.type === 'linear') {
          components.push({
            id: cid,
            type: 'linear',
            op,
            x1: num(c.x1, 0.5, -0.5, 1.5),
            y1: num(c.y1, 0.2, -0.5, 1.5),
            x2: num(c.x2, 0.5, -0.5, 1.5),
            y2: num(c.y2, 0.7, -0.5, 1.5),
          });
        } else if (c.type === 'radial') {
          components.push({
            id: cid,
            type: 'radial',
            op,
            cx: num(c.cx, 0.5, -0.5, 1.5),
            cy: num(c.cy, 0.5, -0.5, 1.5),
            rx: num(c.rx, 0.25, 0.01, 1.5),
            ry: num(c.ry, 0.25, 0.01, 1.5),
            rotation: num(c.rotation, 0, -Math.PI * 2, Math.PI * 2),
            feather: num(c.feather, 50, 0, 100),
          });
        } else if (c.type === 'brush') {
          const sanitizePts = (rawPts: unknown) =>
            Array.isArray(rawPts)
              ? rawPts
                  .map((p) => {
                    if (!p || typeof p !== 'object') return null;
                    const pr = p as Record<string, unknown>;
                    const x = Number(pr.x);
                    const y = Number(pr.y);
                    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
                    return { x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
                  })
                  .filter((p): p is { x: number; y: number } => p !== null)
              : [];

          const parsedStrokes: BrushStroke[] = [];
          if (Array.isArray(c.strokes)) {
            for (const sRaw of c.strokes.slice(0, 200)) {
              if (!sRaw || typeof sRaw !== 'object') continue;
              const sr = sRaw as Record<string, unknown>;
              const sPts = sanitizePts(sr.points);
              if (sPts.length > 0) {
                parsedStrokes.push({
                  ...(sr.op === 'subtract' ? { op: 'subtract' as const } : {}),
                  points: sPts,
                  radiusNorm: num(sr.radiusNorm, 0.05, 0.003, 0.5),
                  feather: num(sr.feather, 50, 0, 100),
                  flow: num(sr.flow, 100, 5, 100),
                });
              }
            }
          }

          const legacyPts = sanitizePts(c.points);
          if (parsedStrokes.length > 0 || legacyPts.length > 0) {
            components.push({
              id: cid,
              type: 'brush',
              op,
              ...(parsedStrokes.length > 0 ? { strokes: parsedStrokes } : {}),
              points: legacyPts,
              radiusNorm: num(c.radiusNorm, 0.05, 0.003, 0.5),
              feather: num(c.feather, 50, 0, 100),
              flow: num(c.flow, 100, 5, 100),
            });
          }
        } else if (c.type === 'polygon' && Array.isArray(c.points)) {
          const pts = c.points
            .map((p) => {
              if (!p || typeof p !== 'object') return null;
              const pr = p as Record<string, unknown>;
              const x = Number(pr.x);
              const y = Number(pr.y);
              if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
              return { x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
            })
            .filter((p): p is { x: number; y: number } => p !== null);
          if (pts.length >= 3) {
            components.push({
              id: cid,
              type: 'polygon',
              op,
              points: pts,
              feather: num(c.feather, 25, 0, 100),
            });
          }
        } else if (c.type === 'luminance') {
          components.push({
            id: cid,
            type: 'luminance',
            op,
            minLuma: num(c.minLuma, 0.5, 0, 1),
            maxLuma: num(c.maxLuma, 1.0, 0, 1),
            feather: num(c.feather, 30, 0, 100),
          });
        } else if (c.type === 'color') {
          components.push({
            id: cid,
            type: 'color',
            op,
            sampleX: num(c.sampleX, 0.5, 0, 1),
            sampleY: num(c.sampleY, 0.5, 0, 1),
            targetR: num(c.targetR, 0.5, 0, 1),
            targetG: num(c.targetG, 0.5, 0, 1),
            targetB: num(c.targetB, 0.5, 0, 1),
            tolerance: num(c.tolerance, 35, 5, 100),
            feather: num(c.feather, 35, 0, 100),
          });
        }
      }
    }

    const adjRec =
      rec.adjustments && typeof rec.adjustments === 'object'
        ? (rec.adjustments as Record<string, unknown>)
        : {};
    const adjustments = createDefaultLocalMaskAdjustments({
      exposure: num(adjRec.exposure, 0, -4, 4),
      contrast: num(adjRec.contrast, 0, -100, 100),
      highlights: num(adjRec.highlights, 0, -100, 100),
      shadows: num(adjRec.shadows, 0, -100, 100),
      whites: num(adjRec.whites, 0, -100, 100),
      blacks: num(adjRec.blacks, 0, -100, 100),
      temp: num(adjRec.temp, 0, -100, 100),
      tint: num(adjRec.tint, 0, -100, 100),
      saturation: num(adjRec.saturation, 0, -100, 100),
      clarity: num(adjRec.clarity, 0, -100, 100),
      dehaze: num(adjRec.dehaze, 0, -100, 100),
      sharpness: num(adjRec.sharpness, 0, 0, 100),
    });

    result.push({
      id,
      name,
      enabled,
      inverted,
      components,
      adjustments,
    });
  }

  return result;
}
