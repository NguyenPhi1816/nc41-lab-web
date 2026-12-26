import type {
  RetouchHistoryEntry,
  RetouchLayerBuffer,
  RetouchPatch,
} from '@/engine/retouchLayer.types';
import { base64ToPngBlob } from '@/utils/subjectMaskCodec';
import type { RemovalStroke } from '@/utils/retouchMaskGeometry';

export function retouchLayerStorageKey(photoId: string): string {
  return `retouch_layer_${photoId}.png`;
}

/**
 * Decodes an 8-bit RGBA PNG into straight (non-premultiplied) RGBA8 pixels
 * without browser color-space conversion so sRGB patch values stay exact.
 */
export async function decodeRgbaPngBlob(
  blob: Blob
): Promise<{ width: number; height: number; rgba: Uint8Array } | null> {
  if (!blob || blob.size === 0) return null;
  let bitmap: ImageBitmap | null = null;
  const canvas = document.createElement('canvas');
  try {
    try {
      bitmap = await createImageBitmap(blob, {
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
    } catch {
      bitmap = await createImageBitmap(blob);
    }

    const width = bitmap.width;
    const height = bitmap.height;
    if (width <= 0 || height <= 0) return null;

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    return {
      width,
      height,
      rgba: new Uint8Array(imgData.data),
    };
  } catch {
    return null;
  } finally {
    bitmap?.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function decodeRetouchPatchBase64(
  base64: string
): Promise<{ width: number; height: number; rgba: Uint8Array }> {
  const blob = base64ToPngBlob(base64);
  const decoded = await decodeRgbaPngBlob(blob);
  if (!decoded) {
    throw new Error('Không thể giải mã vùng ảnh tái tạo từ máy chủ AI.');
  }
  return decoded;
}

/**
 * Composites an ordered stack of straight-RGBA patches into a single RGBA8 layer
 * aligned to the uncropped, unrotated source UV space.
 */
export function compositeRetouchPatches(
  patches: RetouchPatch[],
  baseLayer: RetouchLayerBuffer | null = null
): RetouchLayerBuffer | null {
  if (patches.length === 0) {
    return baseLayer;
  }

  const width = baseLayer?.width ?? patches[0].imageWidth;
  const height = baseLayer?.height ?? patches[0].imageHeight;
  if (width <= 0 || height <= 0) return null;

  const out = new Uint8Array(width * height * 4);
  if (baseLayer && baseLayer.width === width && baseLayer.height === height) {
    out.set(baseLayer.data);
  }

  for (const patch of patches) {
    const scaleX = width / Math.max(1, patch.imageWidth);
    const scaleY = height / Math.max(1, patch.imageHeight);
    const sameSize =
      Math.abs(scaleX - 1) < 1e-4 && Math.abs(scaleY - 1) < 1e-4;

    const dstX0 = Math.max(0, Math.floor(patch.x * scaleX));
    const dstY0 = Math.max(0, Math.floor(patch.y * scaleY));
    const dstX1 = Math.min(width, Math.ceil((patch.x + patch.width) * scaleX));
    const dstY1 = Math.min(
      height,
      Math.ceil((patch.y + patch.height) * scaleY)
    );

    for (let dy = dstY0; dy < dstY1; dy++) {
      const sy = sameSize
        ? dy - patch.y
        : Math.min(
            patch.height - 1,
            Math.max(0, Math.floor(dy / scaleY - patch.y))
          );
      if (sy < 0 || sy >= patch.height) continue;

      for (let dx = dstX0; dx < dstX1; dx++) {
        const sx = sameSize
          ? dx - patch.x
          : Math.min(
              patch.width - 1,
              Math.max(0, Math.floor(dx / scaleX - patch.x))
            );
        if (sx < 0 || sx >= patch.width) continue;

        const si = (sy * patch.width + sx) * 4;
        const sa = patch.rgba[si + 3] / 255;
        if (sa <= 0) continue;

        const di = (dy * width + dx) * 4;
        const da = out[di + 3] / 255;
        const outA = sa + da * (1 - sa);
        if (outA <= 0) continue;

        const invOutA = 1 / outA;
        out[di] = Math.round(
          (patch.rgba[si] * sa + out[di] * da * (1 - sa)) * invOutA
        );
        out[di + 1] = Math.round(
          (patch.rgba[si + 1] * sa + out[di + 1] * da * (1 - sa)) * invOutA
        );
        out[di + 2] = Math.round(
          (patch.rgba[si + 2] * sa + out[di + 2] * da * (1 - sa)) * invOutA
        );
        out[di + 3] = Math.round(outA * 255);
      }
    }
  }

  return { width, height, data: out };
}

function stampSoftEraseSegment(
  out: Uint8Array,
  snap: Uint8Array,
  width: number,
  height: number,
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  radiusPx: number
): boolean {
  const x0 = p0.x * width;
  const y0 = p0.y * height;
  const x1 = p1.x * width;
  const y1 = p1.y * height;
  const distSeg = Math.hypot(x1 - x0, y1 - y0);
  const step = Math.max(1, radiusPx * 0.25);
  const count = Math.max(1, Math.ceil(distSeg / step));
  const inner = radiusPx * 0.45;
  const featherSpan = Math.max(1e-4, radiusPx - inner);
  const rSq = radiusPx * radiusPx;
  let changed = false;

  for (let s = 0; s <= count; s++) {
    const u = count === 0 ? 0 : s / count;
    const cx = x0 + (x1 - x0) * u;
    const cy = y0 + (y1 - y0) * u;
    const minX = Math.max(0, Math.floor(cx - radiusPx));
    const maxX = Math.min(width - 1, Math.ceil(cx + radiusPx));
    const minY = Math.max(0, Math.floor(cy - radiusPx));
    const maxY = Math.min(height - 1, Math.ceil(cy + radiusPx));

    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      const dySq = dy * dy;
      const rowOffset = y * width;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const dSq = dx * dx + dySq;
        if (dSq >= rSq) continue;

        const alphaIdx = (rowOffset + x) * 4 + 3;
        const snapA = snap[alphaIdx];
        if (snapA === 0) continue;

        const dist = Math.sqrt(dSq);
        const t = dist <= inner ? 1 : (radiusPx - dist) / featherSpan;
        const falloff = t * t * (3 - 2 * t);
        const targetA = Math.round(snapA * (1 - falloff));
        if (targetA < out[alphaIdx]) {
          out[alphaIdx] = targetA;
          changed = true;
        }
      }
    }
  }

  return changed;
}

/**
 * Applies a single restore-brush segment in place against a pre-stroke alpha snapshot
 * so dragging repeatedly over the same spot keeps a smooth feathered edge.
 */
export function applyRestoreSegmentInPlace(
  out: Uint8Array,
  snap: Uint8Array,
  width: number,
  height: number,
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  radiusNorm: number
): boolean {
  if (width <= 0 || height <= 0 || radiusNorm <= 0) return false;
  const radiusPx = Math.max(2, radiusNorm * Math.max(width, height));
  return stampSoftEraseSegment(out, snap, width, height, p0, p1, radiusPx);
}

/**
 * Softly erases alpha on a RetouchLayerBuffer along one srcUv brush stroke,
 * revealing the original unretouched pixels underneath.
 */
export function eraseRetouchLayerWithStroke(
  layer: RetouchLayerBuffer,
  stroke: RemovalStroke
): RetouchLayerBuffer {
  if (stroke.points.length === 0 || stroke.radiusNorm <= 0) {
    return layer;
  }
  const snap = layer.data;
  const out = new Uint8Array(snap);
  const radiusPx = Math.max(
    2,
    stroke.radiusNorm * Math.max(layer.width, layer.height)
  );
  if (stroke.points.length === 1) {
    stampSoftEraseSegment(
      out,
      snap,
      layer.width,
      layer.height,
      stroke.points[0],
      stroke.points[0],
      radiusPx
    );
  } else {
    for (let i = 1; i < stroke.points.length; i++) {
      stampSoftEraseSegment(
        out,
        snap,
        layer.width,
        layer.height,
        stroke.points[i - 1],
        stroke.points[i],
        radiusPx
      );
    }
  }
  return { width: layer.width, height: layer.height, data: out };
}

/**
 * Replays an ordered mix of AI removal patches and local restore strokes
 * on top of an optional base retouch layer.
 */
export function compositeRetouchHistory(
  entries: RetouchHistoryEntry[],
  baseLayer: RetouchLayerBuffer | null = null
): RetouchLayerBuffer | null {
  if (entries.length === 0) {
    return baseLayer;
  }
  let current = baseLayer;
  for (const entry of entries) {
    if (entry.kind === 'patch') {
      current = compositeRetouchPatches([entry.patch], current);
    } else if (current) {
      current = eraseRetouchLayerWithStroke(current, entry.stroke);
    }
  }
  return current;
}

export async function encodeRetouchLayerToPngBlob(
  layer: RetouchLayerBuffer
): Promise<Blob | null> {
  if (
    layer.width <= 0 ||
    layer.height <= 0 ||
    layer.data.length < layer.width * layer.height * 4
  ) {
    return null;
  }
  const canvas = document.createElement('canvas');
  try {
    canvas.width = layer.width;
    canvas.height = layer.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const imgData = ctx.createImageData(layer.width, layer.height);
    imgData.data.set(layer.data.subarray(0, layer.width * layer.height * 4));
    ctx.putImageData(imgData, 0, 0);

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

export async function decodeRetouchLayerPngBlob(
  blob: Blob
): Promise<RetouchLayerBuffer | null> {
  const decoded = await decodeRgbaPngBlob(blob);
  if (!decoded) return null;
  return {
    width: decoded.width,
    height: decoded.height,
    data: decoded.rgba,
  };
}
