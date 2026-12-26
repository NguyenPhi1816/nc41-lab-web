export type SubjectPointLabel = 0 | 1; // 1 = positive (include), 0 = negative (exclude)

export interface SubjectPromptPoint {
  /** Normalized X coordinate in [0, 1] relative to the displayed image */
  x: number;
  /** Normalized Y coordinate in [0, 1] relative to the displayed image */
  y: number;
  label: SubjectPointLabel;
}

export interface SubjectBoundingBox {
  /** Normalized coordinates in [0, 1] */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SubjectMaskBuffer {
  data: Uint8Array;
  width: number;
  height: number;
}

export interface SubjectMaskResult {
  width: number;
  height: number;
  /** Single-channel mask [0..255], length = width * height */
  mask: Uint8Array;
  /** IoU / foreground confidence score in [0, 1] */
  score: number;
  /** Tight bounding box around the active mask in normalized [0, 1] coords */
  bbox: SubjectBoundingBox | null;
  /** Decoder latency in milliseconds */
  decodeMs: number;
  /** Optional 8-bit grayscale PNG blob for instant IndexedDB caching */
  pngBlob?: Blob;
  /** True when this mask came directly from the BiRefNet/RMBG-2.0 auto-mask pass */
  usedAutoMask?: boolean;
}

export interface SubjectProgressEvent {
  stage: 'loading_model' | 'encoding';
  /** 0..100 when known, null when indeterminate */
  progress: number | null;
  message: string;
}
