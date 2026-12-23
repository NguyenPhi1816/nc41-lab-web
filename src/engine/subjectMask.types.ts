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

export interface SubjectMaskResult {
  width: number;
  height: number;
  /** Single-channel mask [0..255], length = width * height */
  mask: Uint8Array;
  /** IoU confidence score predicted by SAM in [0, 1] */
  score: number;
  /** Tight bounding box around the active mask in normalized [0, 1] coords */
  bbox: SubjectBoundingBox | null;
  /** Decoder latency in milliseconds */
  decodeMs: number;
}

export type SubjectDeviceBackend = 'webgpu' | 'wasm';

export interface SubjectEncodeResult {
  width: number;
  height: number;
  device: SubjectDeviceBackend;
  encodeMs: number;
}

export type SubjectWorkerRequest =
  | {
      type: 'encode';
      id: number;
      width: number;
      height: number;
      /** RGBA pixel buffer transferred from main thread */
      rgba: ArrayBuffer;
    }
  | {
      type: 'decode';
      id: number;
      points: SubjectPromptPoint[];
      /** When true (e.g. initial auto-scan), prefers the whole object mask over a small sub-part like just a face. */
      preferWholeObject?: boolean;
    }
  | {
      type: 'clear';
      id: number;
    };

export type SubjectWorkerProgressEvent = {
  type: 'progress';
  stage: 'loading_model' | 'encoding';
  /** 0..100 when known, null when indeterminate */
  progress: number | null;
  message: string;
};

export type SubjectWorkerResponse =
  | SubjectWorkerProgressEvent
  | {
      type: 'encode_ok';
      id: number;
      width: number;
      height: number;
      device: SubjectDeviceBackend;
      encodeMs: number;
    }
  | {
      type: 'decode_ok';
      id: number;
      width: number;
      height: number;
      mask: ArrayBuffer;
      score: number;
      bbox: SubjectBoundingBox | null;
      decodeMs: number;
    }
  | {
      type: 'clear_ok';
      id: number;
    }
  | {
      type: 'error';
      id: number;
      error: string;
    };
