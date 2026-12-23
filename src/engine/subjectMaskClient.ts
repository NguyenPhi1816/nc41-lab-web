import type {
  SubjectEncodeResult,
  SubjectMaskResult,
  SubjectPromptPoint,
  SubjectWorkerProgressEvent,
  SubjectWorkerRequest,
  SubjectWorkerResponse,
} from './subjectMask.types';

type ProgressListener = (event: SubjectWorkerProgressEvent) => void;

interface PendingEntry {
  resolve: (msg: SubjectWorkerResponse) => void;
  reject: (err: Error) => void;
}

class SubjectMaskClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingEntry>();
  private progressListeners = new Set<ProgressListener>();

  onProgress(listener: ProgressListener): () => void {
    this.progressListeners.add(listener);
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(
        new URL('./subjectMaskWorker.ts', import.meta.url),
        { type: 'module' }
      );

      this.worker.onmessage = (event: MessageEvent<SubjectWorkerResponse>) => {
        const msg = event.data;
        if (msg.type === 'progress') {
          for (const listener of this.progressListeners) {
            listener(msg);
          }
          return;
        }

        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);

        if (msg.type === 'error') {
          entry.reject(new Error(msg.error));
        } else {
          entry.resolve(msg);
        }
      };

      this.worker.onerror = (err) => {
        const error = new Error(
          err.message || 'Worker phát hiện vật thể gặp sự cố'
        );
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

  private send(
    request: SubjectWorkerRequest,
    transfer?: Transferable[],
    timeoutMs = 35_000
  ): Promise<SubjectWorkerResponse> {
    const worker = this.getWorker();
    return new Promise<SubjectWorkerResponse>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (!this.pending.has(request.id)) return;
        this.pending.delete(request.id);
        this.worker?.terminate();
        this.worker = null;
        reject(
          new Error(
            'Thiết bị xử lý quá lâu hoặc không đủ bộ nhớ để chạy công cụ này.'
          )
        );
      }, timeoutMs);

      this.pending.set(request.id, {
        resolve: (msg) => {
          window.clearTimeout(timer);
          resolve(msg);
        },
        reject: (err) => {
          window.clearTimeout(timer);
          reject(err);
        },
      });
      if (transfer && transfer.length > 0) {
        worker.postMessage(request, transfer);
      } else {
        worker.postMessage(request);
      }
    });
  }

  async encodeImage(
    imageData: ImageData
  ): Promise<SubjectEncodeResult> {
    const id = this.nextId++;
    const rgbaCopy = new Uint8ClampedArray(imageData.data);
    const buffer = rgbaCopy.buffer;
    const response = await this.send(
      {
        type: 'encode',
        id,
        width: imageData.width,
        height: imageData.height,
        rgba: buffer,
      },
      [buffer],
      45_000
    );
    if (response.type !== 'encode_ok') {
      throw new Error('Phản hồi không hợp lệ khi phân tích ảnh');
    }
    return {
      width: response.width,
      height: response.height,
      device: response.device,
      encodeMs: response.encodeMs,
    };
  }

  async decodePoints(
    points: SubjectPromptPoint[],
    options?: { preferWholeObject?: boolean }
  ): Promise<SubjectMaskResult> {
    const id = this.nextId++;
    const response = await this.send({
      type: 'decode',
      id,
      points,
      preferWholeObject: options?.preferWholeObject,
    });
    if (response.type !== 'decode_ok') {
      throw new Error('Phản hồi không hợp lệ khi tách vật thể');
    }
    return {
      width: response.width,
      height: response.height,
      mask: new Uint8Array(response.mask),
      score: response.score,
      bbox: response.bbox,
      decodeMs: response.decodeMs,
    };
  }

  async clearEmbedding(): Promise<void> {
    if (!this.worker) return;
    const id = this.nextId++;
    await this.send({ type: 'clear', id });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const [, entry] of this.pending) {
      entry.reject(new Error('Subject mask worker disposed'));
    }
    this.pending.clear();
  }
}

export const subjectMaskClient = new SubjectMaskClient();
