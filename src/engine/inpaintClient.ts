import type { InpaintResult, RetouchPatch } from './retouchLayer.types';
import { nc41ApiClient } from '@/services/nc41ApiClient';
import type { VisionInpaintMode } from '@/types/api';
import { generateUuid } from '@/utils/formatters';
import { decodeRetouchPatchBase64 } from '@/utils/retouchLayerCodec';

export interface RunInpaintOptions {
  mode?: VisionInpaintMode;
  dilatePx?: number;
  featherPx?: number;
  prompt?: string;
  signal?: AbortSignal;
}

export function warmupGenerativeInpaint(signal?: AbortSignal): Promise<void> {
  return nc41ApiClient.warmupFluxFill(signal).then(() => undefined);
}

export async function runObjectInpaint(
  cleanSourceBlob: Blob,
  maskPngBlob: Blob,
  options?: RunInpaintOptions
): Promise<InpaintResult> {
  const mode: VisionInpaintMode = options?.mode ?? 'generative';
  const defaultDilate = mode === 'generative' ? 10 : 6;
  const response = await nc41ApiClient.inpaintObject(
    cleanSourceBlob,
    maskPngBlob,
    {
      mode,
      dilatePx: options?.dilatePx ?? defaultDilate,
      featherPx: options?.featherPx ?? 8,
      ...(options?.prompt ? { prompt: options.prompt } : {}),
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
