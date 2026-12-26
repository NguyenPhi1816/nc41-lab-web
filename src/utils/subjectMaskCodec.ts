import type { SubjectBoundingBox } from '@/engine/subjectMask.types';
import {
  clampNormalizedCropRect,
  createDefaultLightroomAdjustments,
  type FilmParams,
} from '@/types/film';

export interface DecodedSubjectMask {
  width: number;
  height: number;
  mask: Uint8Array;
  bbox: SubjectBoundingBox | null;
}

export function subjectMaskStorageKey(photoId: string): string {
  return `subject_mask_${photoId}.png`;
}

export function computeSubjectGeometryKey(params: FilmParams): string {
  const lr = params.lightroom ?? createDefaultLightroomAdjustments();
  const crop = clampNormalizedCropRect({
    cropX: lr.cropX ?? 0,
    cropY: lr.cropY ?? 0,
    cropW: lr.cropW ?? 1,
    cropH: lr.cropH ?? 1,
  });
  return [
    Math.round(lr.rotation ?? 0),
    (lr.straighten ?? 0).toFixed(2),
    lr.flipH ? 1 : 0,
    lr.flipV ? 1 : 0,
    lr.cropAspect,
    crop.cropX.toFixed(4),
    crop.cropY.toFixed(4),
    crop.cropW.toFixed(4),
    crop.cropH.toFixed(4),
  ].join('|');
}

export function computeMaskBbox(
  mask: Uint8Array,
  width: number,
  height: number
): SubjectBoundingBox | null {
  if (width <= 0 || height <= 0 || mask.length < width * height) {
    return null;
  }
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[rowOffset + x] >= 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }
  return {
    x: minX / width,
    y: minY / height,
    w: (maxX - minX + 1) / width,
    h: (maxY - minY + 1) / height,
  };
}

export function base64ToPngBlob(base64: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/png' });
}

export async function decodeMaskPngBlob(
  blob: Blob
): Promise<DecodedSubjectMask | null> {
  if (!blob || blob.size === 0) return null;
  let bitmap: ImageBitmap | null = null;
  const canvas = document.createElement('canvas');
  try {
    bitmap = await createImageBitmap(blob);
    const width = bitmap.width;
    const height = bitmap.height;
    if (width <= 0 || height <= 0) return null;

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(bitmap, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    const rgba = imgData.data;
    const pixelCount = width * height;
    const mask = new Uint8Array(pixelCount);

    for (let i = 0; i < pixelCount; i++) {
      mask[i] = rgba[i * 4];
    }

    return {
      width,
      height,
      mask,
      bbox: computeMaskBbox(mask, width, height),
    };
  } catch {
    return null;
  } finally {
    bitmap?.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function decodeMaskPngBase64(base64: string): Promise<
  DecodedSubjectMask & { pngBlob: Blob }
> {
  const pngBlob = base64ToPngBlob(base64);
  const decoded = await decodeMaskPngBlob(pngBlob);
  if (!decoded) {
    throw new Error('Không thể giải mã mask từ máy chủ AI.');
  }
  return { ...decoded, pngBlob };
}

export async function encodeMaskToPngBlob(
  mask: Uint8Array,
  width: number,
  height: number
): Promise<Blob | null> {
  if (width <= 0 || height <= 0 || mask.length < width * height) {
    return null;
  }
  const canvas = document.createElement('canvas');
  try {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const pixelCount = width * height;
    const imgData = ctx.createImageData(width, height);
    const rgba = imgData.data;
    for (let i = 0; i < pixelCount; i++) {
      const v = mask[i];
      const offset = i * 4;
      rgba[offset] = v;
      rgba[offset + 1] = v;
      rgba[offset + 2] = v;
      rgba[offset + 3] = 255;
    }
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
