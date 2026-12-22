/// <reference lib="webworker" />

import mozjpegEncFactory, {
  type EncodeOptions,
  type MozJPEGModule,
} from '@jsquash/jpeg/codec/enc/mozjpeg_enc.js';
import mozjpegWasmUrl from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?url';

export interface JpegEncoderWorkerRequest {
  id: number;
  rgba: ArrayBuffer;
  width: number;
  height: number;
  quality: number;
}

export type JpegEncoderWorkerResponse =
  | {
      id: number;
      ok: true;
      jpeg: ArrayBuffer;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

let modulePromise: Promise<MozJPEGModule> | null = null;

function getEncoderModule(): Promise<MozJPEGModule> {
  if (modulePromise) return modulePromise;
  const p = mozjpegEncFactory({
    noInitialRun: true,
    locateFile: () => mozjpegWasmUrl,
  });
  modulePromise = p;
  return p;
}

self.onmessage = async (event: MessageEvent<JpegEncoderWorkerRequest>) => {
  const { id, rgba, width, height, quality } = event.data;
  try {
    const mod = await getEncoderModule();
    const clampedQuality = Math.max(1, Math.min(100, Math.round(quality * 100)));

    // Highest fidelity settings with streaming baseline encoding to keep
    // WASM heap usage low on memory-constrained mobile devices (e.g. iPhone 11).
    const options: EncodeOptions = {
      quality: clampedQuality,
      baseline: true,
      arithmetic: false,
      progressive: false,
      optimize_coding: false,
      smoothing: 0,
      color_space: 3 as EncodeOptions['color_space'], // YCbCr
      quant_table: 0, // Standard Annex K table (all 1s at quality 100)
      trellis_multipass: false,
      trellis_opt_zero: false,
      trellis_opt_table: false,
      trellis_loops: 1,
      auto_subsample: false,
      chroma_subsample: 1, // 4:4:4 full chroma resolution
      separate_chroma_quality: false,
      chroma_quality: clampedQuality,
    };

    const input = new Uint8Array(rgba);
    const encoded = mod.encode(input, width, height, options);

    const isExactStandalone =
      encoded.byteOffset === 0 &&
      encoded.byteLength === encoded.buffer.byteLength &&
      encoded.buffer instanceof ArrayBuffer;
    const jpegBuffer = isExactStandalone
      ? (encoded.buffer as ArrayBuffer)
      : encoded.slice().buffer;

    const msg: JpegEncoderWorkerResponse = {
      id,
      ok: true,
      jpeg: jpegBuffer,
    };
    self.postMessage(msg, [jpegBuffer]);
  } catch (err) {
    const msg: JpegEncoderWorkerResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(msg);
  }
};
