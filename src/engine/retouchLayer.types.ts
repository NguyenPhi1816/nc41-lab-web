import type { RemovalStroke } from '@/utils/retouchMaskGeometry';

export interface RetouchLayerBuffer {
  width: number;
  height: number;
  /** Straight (non-premultiplied) RGBA8 sRGB pixels aligned to srcUv (uncropped, unrotated). */
  data: Uint8Array;
}

export interface RetouchPatch {
  id: string;
  /** Top-left X in imageWidth coordinates */
  x: number;
  /** Top-left Y in imageHeight coordinates */
  y: number;
  width: number;
  height: number;
  imageWidth: number;
  imageHeight: number;
  /** Straight (non-premultiplied) RGBA8 sRGB pixels of size width * height * 4 */
  rgba: Uint8Array;
}

export type RetouchHistoryEntry =
  | { kind: 'patch'; patch: RetouchPatch }
  | { kind: 'restore'; stroke: RemovalStroke };

export interface InpaintResult {
  patch: RetouchPatch;
  inpaintMs: number;
}
