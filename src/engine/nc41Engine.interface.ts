import type { RetouchLayerBuffer } from './retouchLayer.types';
import type { SubjectMaskBuffer } from './subjectMask.types';
import type {
  CubeLutInfo,
  EditorViewport,
  FilmParams,
  HistogramData,
  LutEntry,
  RawDecodeInfo,
} from '@/types/film';

export interface WebExportOptions {
  file: Blob;
  fileName: string;
  lutAssetPath?: string | null;
  params?: Partial<FilmParams>;
  quality?: number;
  cropZoom?: number;
  targetAspectRatio?: number;
  /** Optional explicit mask buffer. Pass null to disable; omit to use active editor mask. */
  subjectMask?: SubjectMaskBuffer | null;
  /** Optional explicit Layer 2 retouch buffer. Pass null to disable; omit to use active editor layer. */
  retouchLayer?: RetouchLayerBuffer | null;
  onProgress?: (stage: 'decode' | 'encode', ratio: number) => void;
}

export interface WebThumbnailOptions {
  file: Blob;
  fileName: string;
  lutAssetPath?: string | null;
  params?: Partial<FilmParams>;
  maxEdge?: number;
  halfSize?: boolean;
  /** Optional explicit mask buffer. Pass null to disable; omit to use active editor mask. */
  subjectMask?: SubjectMaskBuffer | null;
  /** Optional explicit Layer 2 retouch buffer. Pass null to disable; omit to use active editor layer. */
  retouchLayer?: RetouchLayerBuffer | null;
}

export interface WebImportProcessOptions {
  file: Blob;
  fileName: string;
  lutAssetPath?: string | null;
  resolveParams: (context: {
    info: RawDecodeInfo;
    lutExpectsSrgb: boolean;
  }) => FilmParams;
  maxEdge?: number;
  halfSize?: boolean;
}

export interface WebImportProcessResult {
  info: RawDecodeInfo;
  lutExpectsSrgb: boolean;
  params: FilmParams;
  thumbBlob: Blob | null;
}

/**
 * Abstraction for the Web NC41 Engine (implemented in Phase 2 & 3 with WASM + WebGL2).
 */
export interface INc41WebEngine {
  listOfficialLuts(): LutEntry[];
  attachCanvas(canvas: HTMLCanvasElement): void;
  detachCanvas(): void;
  loadRawIntoEditor(file: Blob, fileName: string, halfSize: boolean): Promise<RawDecodeInfo>;
  setEditorLut(assetPath: string | null): Promise<CubeLutInfo | null>;
  updateEditorParams(params: Partial<FilmParams>): void;
  setEditorCropPreviewMode(enabled: boolean): void;
  setEditorViewport(zoom: number, panX: number, panY: number): EditorViewport;
  computeEditorHistogram(bins?: number): HistogramData | null;
  exportJpeg(options: WebExportOptions): Promise<Blob>;
  renderThumbnail(options: WebThumbnailOptions): Promise<Blob>;
  decodeAndRenderThumbnail(
    options: WebImportProcessOptions
  ): Promise<WebImportProcessResult>;
}
