import type { RawDecodeInfo } from '@/types/film';

export interface DecodedRawBuffer {
  width: number;
  height: number;
  /** Packed RGBA16F (IEEE 754 half-float, 4 uint16 values per pixel). */
  halfBuffer: Uint16Array;
  info: RawDecodeInfo;
}

export interface RawWorkerRequest {
  id: number;
  file: Blob;
  fileName: string;
  halfSize: boolean;
}

export type RawWorkerResponse =
  | {
      id: number;
      ok: true;
      width: number;
      height: number;
      halfBuffer: ArrayBuffer;
      info: RawDecodeInfo;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };
