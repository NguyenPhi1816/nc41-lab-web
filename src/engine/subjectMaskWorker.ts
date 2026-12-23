/// <reference lib="webworker" />

import {
  AutoProcessor,
  RawImage,
  SamModel,
  env,
  type SamImageProcessor,
  type Tensor,
} from '@huggingface/transformers';

import type {
  SubjectBoundingBox,
  SubjectDeviceBackend,
  SubjectPromptPoint,
  SubjectWorkerProgressEvent,
  SubjectWorkerRequest,
  SubjectWorkerResponse,
} from './subjectMask.types';

const MODEL_ID = 'Xenova/slimsam-77-uniform';

env.allowLocalModels = false;
if (env.backends.onnx.wasm) {
  if (!self.crossOriginIsolated) {
    env.backends.onnx.wasm.numThreads = 1;
  }
  // Avoid spawning a nested worker proxy from inside our Web Worker
  env.backends.onnx.wasm.proxy = false;
}

function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iP(hone|ad|od)/i.test(ua);
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

interface LoadedSamBundle {
  model: SamModel;
  imageProcessor: SamImageProcessor;
  device: SubjectDeviceBackend;
}

interface CachedEmbeddingState {
  imageWidth: number;
  imageHeight: number;
  originalSizes: [number, number][];
  reshapedInputSizes: [number, number][];
  imageEmbeddings: Tensor;
  imagePositionalEmbeddings: Tensor;
}

interface ProgressPayload {
  status?: string;
  file?: string;
  progress?: number;
}

let bundlePromise: Promise<LoadedSamBundle> | null = null;
let cachedEmbedding: CachedEmbeddingState | null = null;

function post(
  message: SubjectWorkerResponse,
  transfer?: Transferable[]
): void {
  if (transfer && transfer.length > 0) {
    self.postMessage(message, transfer);
  } else {
    self.postMessage(message);
  }
}

function postProgress(event: Omit<SubjectWorkerProgressEvent, 'type'>): void {
  post({ type: 'progress', ...event });
}

function hasWebGpuSupport(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'gpu' in navigator &&
    Boolean((navigator as Navigator & { gpu?: unknown }).gpu)
  );
}

function createProgressCallback() {
  const fileProgress = new Map<string, number>();
  return (info: ProgressPayload) => {
    if (info.status === 'progress' && info.file && typeof info.progress === 'number') {
      fileProgress.set(info.file, info.progress);
      let sum = 0;
      for (const value of fileProgress.values()) {
        sum += value;
      }
      const avg = Math.round(sum / Math.max(fileProgress.size, 1));
      const clamped = Math.max(0, Math.min(100, avg));
      postProgress({
        stage: 'loading_model',
        progress: clamped >= 100 ? null : clamped,
        message:
          clamped >= 100
            ? 'Đang khởi tạo công cụ (lần đầu mất vài giây)…'
            : `Đang tải công cụ lần đầu (${clamped}%)…`,
      });
    } else if (info.status === 'done') {
      if (info.file) {
        fileProgress.set(info.file, 100);
      }
      let allDone = fileProgress.size > 0;
      for (const value of fileProgress.values()) {
        if (value < 100) {
          allDone = false;
          break;
        }
      }
      if (allDone) {
        postProgress({
          stage: 'loading_model',
          progress: null,
          message: 'Đang khởi tạo công cụ (lần đầu mất vài giây)…',
        });
      }
    } else if (info.status === 'ready') {
      postProgress({
        stage: 'loading_model',
        progress: null,
        message: 'Đang xem qua bức ảnh…',
      });
    } else if (info.status === 'initiate') {
      postProgress({
        stage: 'loading_model',
        progress: null,
        message: 'Đang chuẩn bị công cụ chọn chủ thể…',
      });
    }
  };
}

async function loadBundle(): Promise<LoadedSamBundle> {
  if (bundlePromise) return bundlePromise;

  bundlePromise = (async () => {
    postProgress({
      stage: 'loading_model',
      progress: null,
      message: 'Đang chuẩn bị cấu hình ảnh…',
    });
    const processor = await AutoProcessor.from_pretrained(MODEL_ID, {
      progress_callback: createProgressCallback(),
    });

    const imageProcessor = processor.image_processor as SamImageProcessor;

    // On iOS Safari, WebGPU is often unavailable or unstable inside Web Workers
    // for SlimSAM, so start directly on single-threaded WASM with basic graph opts.
    const preferWasm = isIosSafari() || !hasWebGpuSupport();
    let device: SubjectDeviceBackend = preferWasm ? 'wasm' : 'webgpu';
    let model: SamModel;

    const loadWasm = async (dtype?: 'q8' | 'fp16' | 'fp32') => {
      postProgress({
        stage: 'loading_model',
        progress: null,
        message: 'Đang khởi tạo công cụ (lần đầu mất vài giây)…',
      });
      return withTimeout(
        SamModel.from_pretrained(MODEL_ID, {
          device: 'wasm',
          ...(dtype ? { dtype } : {}),
          session_options: {
            graphOptimizationLevel: 'basic',
            executionMode: 'sequential',
          },
          progress_callback: createProgressCallback(),
        }) as Promise<SamModel>,
        25_000,
        `Quá thời gian khởi tạo WASM (${dtype ?? 'default'})`
      );
    };

    try {
      if (device === 'webgpu') {
        model = await withTimeout(
          SamModel.from_pretrained(MODEL_ID, {
            device: 'webgpu',
            progress_callback: createProgressCallback(),
          }) as Promise<SamModel>,
          25_000,
          'Quá thời gian khởi tạo WebGPU'
        );
      } else {
        // On iOS/WASM try fp32 first with basic graph opts (avoids quantized
        // ConvInteger deadlocks in Safari WebKit while staying only ~38 MB total).
        model = await loadWasm(isIosSafari() ? 'fp32' : 'q8');
      }
    } catch (firstErr) {
      device = 'wasm';
      try {
        model = await loadWasm(isIosSafari() ? 'q8' : 'fp32');
      } catch (secondErr) {
        const detail =
          secondErr instanceof Error
            ? secondErr.message
            : firstErr instanceof Error
              ? firstErr.message
              : String(firstErr);
        throw new Error(`Không thể khởi tạo trên thiết bị này (${detail})`);
      }
    }

    return { model, imageProcessor, device };
  })();

  try {
    return await bundlePromise;
  } catch (err) {
    bundlePromise = null;
    throw err;
  }
}

async function handleEncode(
  id: number,
  width: number,
  height: number,
  rgbaBuffer: ArrayBuffer
): Promise<void> {
  const { model, imageProcessor, device } = await loadBundle();

  postProgress({
    stage: 'encoding',
    progress: null,
    message: 'Đang xem qua bức ảnh…',
  });

  const t0 = performance.now();
  const rgba = new Uint8ClampedArray(rgbaBuffer);
  const rawImage = new RawImage(rgba, width, height, 4);

  const imageInputs = await imageProcessor([rawImage]);
  const embeddings = await model.get_image_embeddings({
    pixel_values: imageInputs.pixel_values,
  });

  const originalSizes: [number, number][] = (
    imageInputs.original_sizes as [number, number][]
  ).map((s) => [s[0], s[1]]);
  const reshapedInputSizes: [number, number][] = (
    imageInputs.reshaped_input_sizes as [number, number][]
  ).map((s) => [s[0], s[1]]);

  cachedEmbedding = {
    imageWidth: width,
    imageHeight: height,
    originalSizes,
    reshapedInputSizes,
    imageEmbeddings: embeddings.image_embeddings,
    imagePositionalEmbeddings: embeddings.image_positional_embeddings,
  };

  const encodeMs = Math.round(performance.now() - t0);
  post({
    type: 'encode_ok',
    id,
    width,
    height,
    device,
    encodeMs,
  });
}

async function handleDecode(
  id: number,
  points: SubjectPromptPoint[],
  preferWholeObject = false
): Promise<void> {
  if (!cachedEmbedding) {
    throw new Error('Ảnh chưa được phân tích. Hãy nhấn "Phân tích ảnh" trước.');
  }
  if (points.length === 0) {
    throw new Error('Cần ít nhất 1 điểm chạm để tách vật thể.');
  }

  const { model, imageProcessor } = await loadBundle();
  const state = cachedEmbedding;
  const t0 = performance.now();

  const scaledPoints = points.map((p) => [
    Math.max(0, Math.min(state.imageWidth - 1, p.x * state.imageWidth)),
    Math.max(0, Math.min(state.imageHeight - 1, p.y * state.imageHeight)),
  ]);
  const labels = points.map((p) => p.label);

  const inputPoints = imageProcessor.reshape_input_points(
    [[scaledPoints]],
    state.originalSizes,
    state.reshapedInputSizes
  );
  const inputLabels = imageProcessor.add_input_labels([[labels]], inputPoints);

  const outputs = (await model({
    image_embeddings: state.imageEmbeddings,
    image_positional_embeddings: state.imagePositionalEmbeddings,
    input_points: inputPoints,
    input_labels: inputLabels,
  })) as { iou_scores: Tensor; pred_masks: Tensor };

  const processedMasks = await imageProcessor.post_process_masks(
    outputs.pred_masks,
    state.originalSizes,
    state.reshapedInputSizes,
    { binarize: false }
  );

  const maskTensor = processedMasks[0];
  if (!maskTensor) {
    throw new Error('Không tạo được mask cho vị trí đã chọn.');
  }

  const scoresData = outputs.iou_scores.data as Float32Array;
  const dims = maskTensor.dims;
  const numChannels = dims[1] ?? 1;
  const maskH = dims[2] ?? state.imageHeight;
  const maskW = dims[3] ?? state.imageWidth;
  const pixelCount = maskW * maskH;
  const rawData = maskTensor.data as Float32Array | Uint8Array | Int8Array | number[];

  let bestIdx = 0;
  let bestScore = scoresData[0] ?? 0;
  for (let i = 1; i < Math.min(scoresData.length, numChannels); i++) {
    const candidate = scoresData[i] ?? 0;
    if (candidate > bestScore) {
      bestScore = candidate;
      bestIdx = i;
    }
  }

  if (preferWholeObject && numChannels > 1) {
    // SAM predicts nested masks (sub-part / part / whole object).
    // On auto-scan, prefer the largest reasonable mask whose IoU stays close
    // to the top score so a single dot on a cheek selects the whole person.
    const minScore = bestScore - 0.15;
    const maxAreaRatio = 0.85;
    let chosenIdx = bestIdx;
    let chosenArea = 0;

    for (let c = 0; c < Math.min(scoresData.length, numChannels); c++) {
      const score = scoresData[c] ?? 0;
      if (score < minScore) continue;
      const offset = c * pixelCount;
      let area = 0;
      for (let i = 0; i < pixelCount; i += 4) {
        if (Number(rawData[offset + i]) > 0) area += 4;
      }
      const ratio = area / pixelCount;
      if (ratio <= maxAreaRatio && area > chosenArea) {
        chosenArea = area;
        chosenIdx = c;
      }
    }
    bestIdx = chosenIdx;
    bestScore = scoresData[chosenIdx] ?? bestScore;
  }

  const safeIdx = Math.min(bestIdx, Math.max(0, numChannels - 1));
  const channelOffset = safeIdx * pixelCount;

  const mask = new Uint8Array(pixelCount);
  let minX = maskW;
  let minY = maskH;
  let maxX = -1;
  let maxY = -1;

  // Convert continuous SAM logits to a smooth anti-aliased alpha mask (0..255)
  // so edges don't look stair-stepped/jagged when zoomed in or adjusting light.
  const lowEdge = -1.1;
  const edgeSpan = 2.2;

  for (let y = 0; y < maskH; y++) {
    const rowStart = y * maskW;
    for (let x = 0; x < maskW; x++) {
      const logit = Number(rawData[channelOffset + rowStart + x]);
      let t = (logit - lowEdge) / edgeSpan;
      if (t <= 0) continue;
      if (t > 1) t = 1;
      // Smoothstep curve for natural edge falloff
      const smooth = t * t * (3 - 2 * t);
      const alpha = Math.round(smooth * 255);
      mask[rowStart + x] = alpha;
      if (alpha >= 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const bbox: SubjectBoundingBox | null =
    maxX >= minX && maxY >= minY
      ? {
          x: minX / maskW,
          y: minY / maskH,
          w: (maxX - minX + 1) / maskW,
          h: (maxY - minY + 1) / maskH,
        }
      : null;

  const decodeMs = Math.round(performance.now() - t0);
  const transferBuffer = mask.buffer;

  post(
    {
      type: 'decode_ok',
      id,
      width: maskW,
      height: maskH,
      mask: transferBuffer,
      score: Math.max(0, Math.min(1, bestScore)),
      bbox,
      decodeMs,
    },
    [transferBuffer]
  );
}

self.onmessage = (event: MessageEvent<SubjectWorkerRequest>) => {
  const msg = event.data;

  void (async () => {
    try {
      if (msg.type === 'encode') {
        await handleEncode(msg.id, msg.width, msg.height, msg.rgba);
      } else if (msg.type === 'decode') {
        await handleDecode(msg.id, msg.points, msg.preferWholeObject);
      } else if (msg.type === 'clear') {
        cachedEmbedding = null;
        post({ type: 'clear_ok', id: msg.id });
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : 'Có lỗi xảy ra khi phát hiện vật thể';
      post({ type: 'error', id: msg.id, error: errorMessage });
    }
  })();
};
