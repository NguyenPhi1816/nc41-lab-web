import type {
  DecodedRawBuffer,
  RawWorkerRequest,
  RawWorkerResponse,
} from './rawDecoder.types';

class RawDecoderClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    {
      resolve: (value: DecodedRawBuffer) => void;
      reject: (reason: Error) => void;
    }
  >();

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./rawWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent<RawWorkerResponse>) => {
        const msg = event.data;
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);

        if (msg.ok) {
          entry.resolve({
            width: msg.width,
            height: msg.height,
            halfBuffer: new Uint16Array(msg.halfBuffer),
            info: msg.info,
          });
        } else {
          entry.reject(new Error(msg.error));
        }
      };
      this.worker.onerror = (err) => {
        const error = new Error(err.message || 'RAW decoder worker crashed');
        for (const [, entry] of this.pending) {
          entry.reject(error);
        }
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
    }
    return this.worker;
  }

  decodeFile(
    file: Blob,
    fileName: string,
    halfSize = true
  ): Promise<DecodedRawBuffer> {
    const id = this.nextId++;
    const worker = this.getWorker();
    return new Promise<DecodedRawBuffer>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const request: RawWorkerRequest = { id, file, fileName, halfSize };
      worker.postMessage(request);
    });
  }

  /**
   * Decodes in a dedicated worker and terminates it immediately afterward so
   * Emscripten's grown LibRaw WASM heap (often 400-700 MB for full RAW) is
   * freed before WebGL2 allocates export textures on iOS Safari.
   */
  decodeFileOneShot(
    file: Blob,
    fileName: string,
    halfSize = false
  ): Promise<DecodedRawBuffer> {
    const id = this.nextId++;
    const worker = new Worker(new URL('./rawWorker.ts', import.meta.url), {
      type: 'module',
    });

    return new Promise<DecodedRawBuffer>((resolve, reject) => {
      let settled = false;
      const finish = (cb: () => void) => {
        if (settled) return;
        settled = true;
        worker.terminate();
        cb();
      };

      worker.onmessage = (event: MessageEvent<RawWorkerResponse>) => {
        const msg = event.data;
        if (msg.id !== id) return;
        if (msg.ok) {
          finish(() =>
            resolve({
              width: msg.width,
              height: msg.height,
              halfBuffer: new Uint16Array(msg.halfBuffer),
              info: msg.info,
            })
          );
        } else {
          finish(() => reject(new Error(msg.error)));
        }
      };

      worker.onerror = (err) => {
        finish(() =>
          reject(new Error(err.message || 'RAW decoder worker crashed'))
        );
      };

      const request: RawWorkerRequest = { id, file, fileName, halfSize };
      worker.postMessage(request);
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const [, entry] of this.pending) {
      entry.reject(new Error('RAW decoder disposed'));
    }
    this.pending.clear();
  }
}

export const rawDecoderClient = new RawDecoderClient();
