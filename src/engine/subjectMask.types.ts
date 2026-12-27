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
  /** Tight bounding box around the active mask in normalized [0, 1] coords */
  bbox: SubjectBoundingBox | null;
  /** Optional 8-bit grayscale PNG blob for instant IndexedDB/Drive caching */
  pngBlob?: Blob;
}
