import type { InpaintResult, RetouchPatch } from './retouchLayer.types';
import { nc41ApiClient } from '@/services/nc41ApiClient';
import { generateUuid } from '@/utils/formatters';
import { decodeRetouchPatchBase64 } from '@/utils/retouchLayerCodec';

export interface RunInpaintOptions {
  dilatePx?: number;
  featherPx?: number;
  signal?: AbortSignal;
}

export async function runObjectInpaint(
  cleanSourceBlob: Blob,
  maskPngBlob: Blob,
  options?: RunInpaintOptions
): Promise<InpaintResult> {
  const response = await nc41ApiClient.inpaintObject(
    cleanSourceBlob,
    maskPngBlob,
    {
      dilatePx: options?.dilatePx ?? 6,
      featherPx: options?.featherPx ?? 8,
    },
    options?.signal
  );

  const decoded = await decodeRetouchPatchBase64(response.patchPngBase64);
  const patch: RetouchPatch = {
    id: generateUuid(),
    x: response.x,
    y: response.y,
    width: decoded.width,
    height: decoded.height,
    imageWidth: response.imageWidth,
    imageHeight: response.imageHeight,
    rgba: decoded.rgba,
  };

  return {
    patch,
    inpaintMs: response.inpaintMs,
  };
}
