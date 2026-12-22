import type {
  JpegEncoderWorkerRequest,
  JpegEncoderWorkerResponse,
} from './jpegEncoderWorker';

let nextRequestId = 1;

/**
 * Encodes a tightly packed top-down RGBA8 buffer to JPEG using a one-shot
 * MozJPEG WebAssembly Worker. The worker is terminated immediately after
 * encoding so its WASM heap is released right away on iOS Safari.
 */
export function encodeRgbaToJpegWasm(
  rgba: Uint8Array,
  width: number,
  height: number,
  quality = 1
): Promise<Blob> {
  const id = nextRequestId++;
  const worker = new Worker(
    new URL('./jpegEncoderWorker.ts', import.meta.url),
    { type: 'module' }
  );

  const isExactStandalone =
    rgba.byteOffset === 0 &&
    rgba.byteLength === rgba.buffer.byteLength &&
    rgba.buffer instanceof ArrayBuffer;
  const rgbaBuffer = isExactStandalone
    ? (rgba.buffer as ArrayBuffer)
    : rgba.slice().buffer;

  return new Promise<Blob>((resolve, reject) => {
    let settled = false;

    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      worker.terminate();
      cb();
    };

    worker.onmessage = (event: MessageEvent<JpegEncoderWorkerResponse>) => {
      const msg = event.data;
      if (msg.id !== id) return;
      if (msg.ok) {
        finish(() => resolve(new Blob([msg.jpeg], { type: 'image/jpeg' })));
      } else {
        finish(() => reject(new Error(`MozJPEG WASM encode failed: ${msg.error}`)));
      }
    };

    worker.onerror = (err) => {
      finish(() =>
        reject(new Error(err.message || 'MozJPEG WASM worker crashed'))
      );
    };

    const req: JpegEncoderWorkerRequest = {
      id,
      rgba: rgbaBuffer,
      width,
      height,
      quality,
    };
    worker.postMessage(req, [rgbaBuffer]);
  });
}
