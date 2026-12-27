import { fetchAndParseCubeLut, type ParsedCubeLut } from './cubeLutParser';
import type {
  INc41WebEngine,
  WebExportOptions,
  WebImportProcessOptions,
  WebImportProcessResult,
  WebThumbnailOptions,
} from './nc41Engine.interface';
import type { DecodedRawBuffer } from './rawDecoder.types';
import { rawDecoderClient } from './rawDecoderClient';
import type { RetouchLayerBuffer } from './retouchLayer.types';
import type { SubjectMaskBuffer } from './subjectMask.types';
import { WebGLFilmRenderer } from './webglFilmRenderer';
import { exportJpegWithWebGL2 } from './webglOffscreenExporter';
import {
  DEFAULT_FILM_PARAMS,
  type CubeLutInfo,
  type EditorViewport,
  type FilmParams,
  type HistogramData,
  type LutEntry,
  type RawDecodeInfo,
} from '@/types/film';
import { getOfficialLutEntries } from '@/utils/formatters';
import type { PackedLocalMasksBuffer } from '@/types/localMask';
import type { MaskSampleSource } from '@/utils/localMaskRaster';

class Nc41WebEngine implements INc41WebEngine {
  private renderer: WebGLFilmRenderer | null = null;
  private activeDecoded: DecodedRawBuffer | null = null;
  private activeLut: ParsedCubeLut | null = null;
  private activeParams: FilmParams = { ...DEFAULT_FILM_PARAMS };
  private activeSubjectMask: SubjectMaskBuffer | null = null;
  private activeSubjectMaskPng: Blob | null = null;
  private activeRetouchLayer: RetouchLayerBuffer | null = null;
  private activeRetouchLayerPng: Blob | null = null;
  private activeLocalMasks: PackedLocalMasksBuffer | null = null;

  listOfficialLuts(): LutEntry[] {
    return getOfficialLutEntries();
  }

  attachCanvas(canvas: HTMLCanvasElement): void {
    this.renderer?.dispose();
    this.renderer = new WebGLFilmRenderer(canvas);
    if (this.activeDecoded) {
      this.renderer.uploadRawImage(this.activeDecoded);
    }
    if (this.activeLut) {
      this.renderer.setLut(this.activeLut);
    }
    if (this.activeSubjectMask) {
      this.renderer.setSubjectMask(
        this.activeSubjectMask.data,
        this.activeSubjectMask.width,
        this.activeSubjectMask.height
      );
    }
    if (this.activeRetouchLayer) {
      this.renderer.setRetouchLayer(this.activeRetouchLayer);
    }
    if (this.activeLocalMasks) {
      this.renderer.setLocalMasks(this.activeLocalMasks);
    }
    this.renderer.updateParams(this.activeParams);
  }

  detachCanvas(): void {
    this.renderer?.dispose();
    this.renderer = null;
  }

  resizeCanvas(width: number, height: number): void {
    this.renderer?.resize(width, height);
  }

  async loadRawIntoEditor(
    file: Blob,
    fileName: string,
    halfSize: boolean
  ): Promise<RawDecodeInfo> {
    const decoded = await rawDecoderClient.decodeFile(file, fileName, halfSize);
    this.activeDecoded = decoded;
    this.renderer?.uploadRawImage(decoded);
    return decoded.info;
  }

  async setEditorLut(assetPath: string | null): Promise<CubeLutInfo | null> {
    if (!assetPath) {
      this.activeLut = null;
      this.renderer?.setLut(null);
      return null;
    }
    const lut = await fetchAndParseCubeLut(assetPath);
    this.activeLut = lut;
    this.renderer?.setLut(lut);
    return {
      name: lut.name,
      size: lut.size,
      domainMin: lut.domainMin,
      domainMax: lut.domainMax,
      isLinearInputDefault: lut.isLinearInputDefault,
    };
  }

  updateEditorParams(params: Partial<FilmParams>): void {
    this.activeParams = { ...this.activeParams, ...params };
    this.renderer?.updateParams(this.activeParams);
  }

  setEditorCropPreviewMode(enabled: boolean): void {
    this.renderer?.setCropPreviewMode(enabled);
  }

  setEditorViewport(zoom: number, panX: number, panY: number): EditorViewport {
    if (!this.renderer) {
      return { zoom: Math.max(1, zoom), panX: 0, panY: 0 };
    }
    return this.renderer.setViewport(zoom, panX, panY);
  }

  computeEditorHistogram(bins = 48): HistogramData | null {
    return this.renderer?.computeHistogram(bins) ?? null;
  }

  getEditorDisplayImageRect(): {
    x: number;
    y: number;
    w: number;
    h: number;
  } | null {
    return this.renderer?.getDisplayImageRect() ?? null;
  }

  captureEditorDisplayImageData(maxEdge = 1024): ImageData | null {
    return this.renderer?.captureDisplayImageData(maxEdge) ?? null;
  }

  async captureEditorSubjectBlob(
    maxEdge = 1024
  ): Promise<{ blob: Blob; width: number; height: number } | null> {
    return (await this.renderer?.captureCleanSubjectBlob(maxEdge)) ?? null;
  }

  async captureEditorCleanSourceBlob(
    maxEdge = 1536,
    includeRetouch = true
  ): Promise<{ blob: Blob; width: number; height: number } | null> {
    return (
      (await this.renderer?.captureCleanSourceBlob(maxEdge, includeRetouch)) ??
      null
    );
  }

  setEditorRetouchLayer(
    layer: RetouchLayerBuffer | null,
    pngBlob: Blob | null = null
  ): void {
    if (
      layer &&
      layer.width > 0 &&
      layer.height > 0 &&
      layer.data.length >= layer.width * layer.height * 4
    ) {
      this.activeRetouchLayer = layer;
      this.activeRetouchLayerPng = pngBlob ?? null;
      this.renderer?.setRetouchLayer(layer);
    } else {
      this.activeRetouchLayer = null;
      this.activeRetouchLayerPng = null;
      this.renderer?.setRetouchLayer(null);
    }
  }

  getEditorRetouchLayer(): RetouchLayerBuffer | null {
    return this.activeRetouchLayer;
  }

  getEditorRetouchLayerPng(): Blob | null {
    return this.activeRetouchLayerPng;
  }

  setEditorSubjectMask(
    mask: Uint8Array | null,
    width: number,
    height: number,
    pngBlob: Blob | null = null
  ): void {
    if (mask && width > 0 && height > 0 && mask.length >= width * height) {
      this.activeSubjectMask = { data: mask, width, height };
      this.activeSubjectMaskPng = pngBlob ?? null;
      this.renderer?.setSubjectMask(mask, width, height);
    } else {
      this.activeSubjectMask = null;
      this.activeSubjectMaskPng = null;
      this.renderer?.setSubjectMask(null, 0, 0);
    }
  }

  getEditorSubjectMask(): SubjectMaskBuffer | null {
    return this.activeSubjectMask;
  }

  getEditorSubjectMaskPng(): Blob | null {
    return this.activeSubjectMaskPng;
  }

  setEditorSubjectExposure(subjectEv: number, backgroundEv: number): void {
    this.renderer?.setSubjectExposure(subjectEv, backgroundEv);
  }

  setEditorLocalMasks(packed: PackedLocalMasksBuffer | null): void {
    this.activeLocalMasks = packed;
    this.renderer?.setLocalMasks(packed);
  }

  getEditorLocalMasks(): PackedLocalMasksBuffer | null {
    return this.activeLocalMasks;
  }

  captureEditorCleanSourcePixels(
    maxEdge = 512,
    includeRetouch = true
  ): MaskSampleSource | null {
    return (
      this.renderer?.captureCleanSourcePixels(maxEdge, includeRetouch) ?? null
    );
  }

  async exportJpeg(options: WebExportOptions): Promise<Blob> {
    options.onProgress?.('decode', 0);
    // Free any lingering preview WASM heap before starting full-resolution decode
    rawDecoderClient.dispose();
    const lutPromise = options.lutAssetPath
      ? fetchAndParseCubeLut(options.lutAssetPath)
      : Promise.resolve(null);
    let decoded: DecodedRawBuffer | null =
      await rawDecoderClient.decodeFileOneShot(
        options.file,
        options.fileName,
        false
      );
    const lut = await lutPromise;
    options.onProgress?.('decode', 1);
    const params: FilmParams = {
      ...DEFAULT_FILM_PARAMS,
      ...options.params,
      inputIsSrgb: Boolean(decoded.info.isSrgbSource),
    };
    const resolvedMask =
      options.subjectMask !== undefined
        ? options.subjectMask
        : this.activeSubjectMask;
    const resolvedRetouch =
      options.retouchLayer !== undefined
        ? options.retouchLayer
        : this.activeRetouchLayer;
    return exportJpegWithWebGL2(decoded, lut, params, {
      quality: options.quality ?? 1,
      cropZoom: options.cropZoom,
      targetAspectRatio: options.targetAspectRatio,
      subjectMask: resolvedMask,
      retouchLayer: resolvedRetouch,
      onTextureUploaded: () => {
        decoded = null;
        options.onProgress?.('encode', 0);
      },
      onProgress: (ratio) => {
        options.onProgress?.('encode', ratio);
      },
    });
  }

  async renderThumbnail(options: WebThumbnailOptions): Promise<Blob> {
    const decoded = await rawDecoderClient.decodeFile(
      options.file,
      options.fileName,
      options.halfSize ?? true
    );
    const lut = options.lutAssetPath
      ? await fetchAndParseCubeLut(options.lutAssetPath)
      : null;
    const params: FilmParams = {
      ...DEFAULT_FILM_PARAMS,
      ...options.params,
      inputIsSrgb: Boolean(decoded.info.isSrgbSource),
    };
    const resolvedMask =
      options.subjectMask !== undefined
        ? options.subjectMask
        : this.activeSubjectMask;
    const resolvedRetouch =
      options.retouchLayer !== undefined
        ? options.retouchLayer
        : this.activeRetouchLayer;
    return exportJpegWithWebGL2(decoded, lut, params, {
      quality: 0.85,
      maxEdge: options.maxEdge ?? 480,
      subjectMask: resolvedMask,
      retouchLayer: resolvedRetouch,
    });
  }

  async decodeAndRenderThumbnail(
    options: WebImportProcessOptions
  ): Promise<WebImportProcessResult> {
    const [decoded, lut] = await Promise.all([
      rawDecoderClient.decodeFile(
        options.file,
        options.fileName,
        options.halfSize ?? true
      ),
      options.lutAssetPath
        ? fetchAndParseCubeLut(options.lutAssetPath)
        : Promise.resolve(null),
    ]);

    const lutExpectsSrgb = lut ? !lut.isLinearInputDefault : true;
    const params = options.resolveParams({
      info: decoded.info,
      lutExpectsSrgb,
    });

    let thumbBlob: Blob | null = null;
    try {
      thumbBlob = await exportJpegWithWebGL2(decoded, lut, params, {
        quality: 0.85,
        maxEdge: options.maxEdge ?? 540,
      });
    } catch {
      thumbBlob = null;
    }

    return {
      info: decoded.info,
      lutExpectsSrgb,
      params,
      thumbBlob,
    };
  }
}

export const nc41WebEngine = new Nc41WebEngine();
