import type {
  SubjectMaskResult,
  SubjectProgressEvent,
  SubjectPromptPoint,
} from './subjectMask.types';
import { ApiError, nc41ApiClient } from '@/services/nc41ApiClient';
import { decodeMaskPngBase64 } from '@/utils/subjectMaskCodec';

type ProgressListener = (event: SubjectProgressEvent) => void;

const WARMUP_COOLDOWN_MS = 60_000;

export interface EncodeSubjectOptions {
  restorePoints?: SubjectPromptPoint[];
  useAutoMaskBase?: boolean;
  preferWholeObject?: boolean;
  silentProgress?: boolean;
}

export interface DecodeSubjectOptions {
  preferWholeObject?: boolean;
  useAutoMaskBase?: boolean;
  fallbackImageBlob?: Blob | null;
}

class SubjectMaskClient {
  private activeEmbeddingId: string | null = null;
  private lastEncodedBlob: Blob | null = null;
  private lastWarmupAt = 0;
  private progressListeners = new Set<ProgressListener>();

  onProgress(listener: ProgressListener): () => void {
    this.progressListeners.add(listener);
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  private emitProgress(event: SubjectProgressEvent): void {
    for (const listener of this.progressListeners) {
      listener(event);
    }
  }

  hasActiveEmbedding(): boolean {
    return this.activeEmbeddingId !== null;
  }

  warmup(): void {
    const now = Date.now();
    if (now - this.lastWarmupAt < WARMUP_COOLDOWN_MS) {
      return;
    }
    this.lastWarmupAt = now;
    void nc41ApiClient.warmupVision().catch(() => {
      // Allow retry sooner if warmup failed
      this.lastWarmupAt = 0;
    });
  }

  async encodeImage(
    imageBlob: Blob,
    options?: EncodeSubjectOptions
  ): Promise<SubjectMaskResult> {
    if (!options?.silentProgress) {
      this.emitProgress({
        stage: 'encoding',
        progress: null,
        message: 'Đang tách chủ thể bằng AI…',
      });
    }

    const response = await nc41ApiClient.encodeSubjectMask(imageBlob, {
      restorePoints: options?.restorePoints,
      useAutoMaskBase: options?.useAutoMaskBase ?? true,
      preferWholeObject: options?.preferWholeObject ?? false,
    });

    const decoded = await decodeMaskPngBase64(response.maskPngBase64);
    this.activeEmbeddingId = response.embeddingId;
    this.lastEncodedBlob = imageBlob;

    return {
      width: decoded.width,
      height: decoded.height,
      mask: decoded.mask,
      score: Math.max(0, Math.min(1, response.score)),
      bbox: response.bbox ?? decoded.bbox,
      decodeMs: response.decodeMs || response.encodeMs,
      pngBlob: decoded.pngBlob,
      usedAutoMask: response.usedAutoMask,
    };
  }

  async decodePoints(
    points: SubjectPromptPoint[],
    options?: DecodeSubjectOptions
  ): Promise<SubjectMaskResult> {
    const fallbackBlob = options?.fallbackImageBlob ?? this.lastEncodedBlob;

    if (!this.activeEmbeddingId) {
      if (!fallbackBlob) {
        throw new Error('Ảnh chưa được phân tích. Hãy thử lại.');
      }
      return this.encodeImage(fallbackBlob, {
        restorePoints: points,
        useAutoMaskBase: options?.useAutoMaskBase ?? false,
        preferWholeObject: options?.preferWholeObject ?? false,
        silentProgress: true,
      });
    }

    try {
      const response = await nc41ApiClient.decodeSubjectMask({
        embeddingId: this.activeEmbeddingId,
        points,
        preferWholeObject: options?.preferWholeObject ?? false,
        useAutoMaskBase: options?.useAutoMaskBase ?? false,
      });
      const decoded = await decodeMaskPngBase64(response.maskPngBase64);
      return {
        width: decoded.width,
        height: decoded.height,
        mask: decoded.mask,
        score: Math.max(0, Math.min(1, response.score)),
        bbox: response.bbox ?? decoded.bbox,
        decodeMs: response.decodeMs,
        pngBlob: decoded.pngBlob,
        usedAutoMask: response.usedAutoMask,
      };
    } catch (err) {
      // Transparently re-encode if the Modal embedding TTL expired
      if (err instanceof ApiError && err.status === 404 && fallbackBlob) {
        this.activeEmbeddingId = null;
        return this.encodeImage(fallbackBlob, {
          restorePoints: points,
          useAutoMaskBase: options?.useAutoMaskBase ?? false,
          preferWholeObject: options?.preferWholeObject ?? false,
          silentProgress: true,
        });
      }
      throw err;
    }
  }

  clearEmbedding(): void {
    this.activeEmbeddingId = null;
    this.lastEncodedBlob = null;
  }
}

export const subjectMaskClient = new SubjectMaskClient();
