import { fetchAndParseCubeLut } from './cubeLutParser';
import type { DecodedRawBuffer } from './rawDecoder.types';
import {
  bindFilmParamsUniforms,
  createFilmProgram,
  createQuadVao,
  type FilmShaderUniforms,
  uploadLut3DTexture,
} from './webglFilmRenderer';
import { mapCommunityRecipeToCustomRecipe } from '@/services/nc41ApiClient';
import type { ApiCommunityRecipe } from '@/types/api';
import { createFilmParams, FILM_STOCK_META, type FilmStockId } from '@/types/film';
import { applyRecipeToFilmParams } from '@/utils/formatters';

interface CachedGpuLut {
  tex: WebGLTexture | null;
  size: number;
  lutExpectsSrgb: boolean;
}

export interface BatchRenderedPreviewAssets {
  fullBlob: Blob;
  thumbBlob: Blob;
}

function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob> {
  const clampedQuality = Math.max(0.4, Math.min(0.96, quality));
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Không thể xuất ảnh JPEG từ canvas'));
      },
      'image/jpeg',
      clampedQuality
    );
  });
}

/**
 * Reusable single-context WebGL2 offscreen renderer for batch-generating
 * fullsize Editor-matched recipe previews and crisp lightweight thumbnails
 * from a single decoded RAW/image buffer.
 */
export class BatchWebGLPreviewSession {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly uniforms: FilmShaderUniforms;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly imageTex: WebGLTexture;
  private readonly retouchTex: WebGLTexture | null;
  private readonly decoded: DecodedRawBuffer;
  private readonly outW: number;
  private readonly outH: number;
  private readonly thumbMaxEdge: number;
  private readonly halveCanvas: HTMLCanvasElement;
  private readonly thumbCanvas: HTMLCanvasElement;
  private readonly lutCache = new Map<FilmStockId, CachedGpuLut>();
  private disposed = false;

  constructor(
    decoded: DecodedRawBuffer,
    fullMaxEdge = 2048,
    thumbMaxEdge = 360
  ) {
    this.decoded = decoded;
    this.thumbMaxEdge = Math.max(120, Math.round(thumbMaxEdge));

    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error('Trình duyệt không hỗ trợ WebGL2 cho offscreen render');
    }

    const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const clampedEdge = Math.min(Math.max(120, fullMaxEdge), maxTexSize);
    const longest = Math.max(decoded.width, decoded.height);
    const scale = longest > clampedEdge ? clampedEdge / longest : 1;

    this.outW = Math.max(1, Math.round(decoded.width * scale));
    this.outH = Math.max(1, Math.round(decoded.height * scale));
    canvas.width = this.outW;
    canvas.height = this.outH;

    this.halveCanvas = document.createElement('canvas');
    this.thumbCanvas = document.createElement('canvas');

    this.canvas = canvas;
    this.gl = gl;

    const { program, uniforms } = createFilmProgram(gl);
    const { vao, vbo } = createQuadVao(gl);
    const imageTex = gl.createTexture();
    if (!imageTex) {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
      gl.deleteProgram(program);
      throw new Error('Không thể khởi tạo GPU texture cho ảnh mẫu');
    }

    gl.bindTexture(gl.TEXTURE_2D, imageTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA16F,
      decoded.width,
      decoded.height,
      0,
      gl.RGBA,
      gl.HALF_FLOAT,
      decoded.halfBuffer
    );

    const retouchDummy = gl.createTexture();
    if (retouchDummy) {
      gl.bindTexture(gl.TEXTURE_2D, retouchDummy);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 0])
      );
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    this.retouchTex = retouchDummy;

    this.program = program;
    this.uniforms = uniforms;
    this.vao = vao;
    this.vbo = vbo;
    this.imageTex = imageTex;
  }

  private async ensureLut(stockId: FilmStockId): Promise<CachedGpuLut> {
    const existing = this.lutCache.get(stockId);
    if (existing) return existing;

    const meta = FILM_STOCK_META[stockId];
    const assetPath = `/luts/${encodeURIComponent(meta.lutFileName)}`;
    const parsed = await fetchAndParseCubeLut(assetPath, meta.displayName);
    const tex = uploadLut3DTexture(this.gl, null, parsed);

    const entry: CachedGpuLut = {
      tex,
      size: parsed.size,
      lutExpectsSrgb: !parsed.isLinearInputDefault,
    };
    this.lutCache.set(stockId, entry);
    return entry;
  }

  private async renderToCanvas(
    recipe: ApiCommunityRecipe,
    showOriginal = false
  ): Promise<void> {
    if (this.disposed) {
      throw new Error('Preview session has been disposed');
    }

    const lut = showOriginal ? null : await this.ensureLut(recipe.filmStock);
    const baseParams = createFilmParams({
      wbWhiteR: this.decoded.info.wbWhiteR,
      wbWhiteG: this.decoded.info.wbWhiteG,
      wbWhiteB: this.decoded.info.wbWhiteB,
      wbAmbR: this.decoded.info.wbAmbR,
      wbAmbG: this.decoded.info.wbAmbG,
      wbAmbB: this.decoded.info.wbAmbB,
      lutExpectsSrgb: lut ? lut.lutExpectsSrgb : true,
      inputIsSrgb: Boolean(this.decoded.info.isSrgbSource),
      showOriginal,
    });
    const params = showOriginal
      ? baseParams
      : applyRecipeToFilmParams(
          mapCommunityRecipeToCustomRecipe(recipe),
          baseParams
        );

    const { gl, uniforms } = this;
    gl.viewport(0, 0, this.outW, this.outH);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(uniforms.uImage, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lut?.tex ?? null);
    gl.uniform1i(uniforms.uLutTex, 1);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.retouchTex);
    gl.uniform1i(uniforms.uRetouchTex, 3);
    gl.uniform1i(uniforms.uHasRetouch, 0);
    gl.uniform1i(uniforms.uApplyRetouchOnOriginal, 0);

    gl.uniform2f(uniforms.uScale, 1, 1);
    gl.uniform2f(uniforms.uOffset, 0, 0);
    gl.uniform1i(uniforms.uFlipY, 0);

    bindFilmParamsUniforms(
      gl,
      uniforms,
      params,
      this.decoded.width,
      this.decoded.height,
      lut ? lut.size : 0
    );

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.finish();
  }

  private createCrispThumbnailBlob(thumbQuality: number): Promise<Blob> {
    const longest = Math.max(this.outW, this.outH);
    if (longest <= this.thumbMaxEdge) {
      return canvasToJpegBlob(this.canvas, thumbQuality);
    }

    const finalScale = this.thumbMaxEdge / longest;
    const targetW = Math.max(1, Math.round(this.outW * finalScale));
    const targetH = Math.max(1, Math.round(this.outH * finalScale));

    // Progressive 50% downscaling avoids single-step aliasing when shrinking 2048px -> 360px
    let currentSource: HTMLCanvasElement = this.canvas;
    let curW = this.outW;
    let curH = this.outH;

    while (curW * 0.5 > targetW * 1.15 && curH * 0.5 > targetH * 1.15) {
      const nextW = Math.max(targetW, Math.round(curW * 0.5));
      const nextH = Math.max(targetH, Math.round(curH * 0.5));
      const scratch =
        currentSource === this.thumbCanvas
          ? this.halveCanvas
          : this.thumbCanvas;
      scratch.width = nextW;
      scratch.height = nextH;
      const ctx = scratch.getContext('2d');
      if (!ctx) break;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(currentSource, 0, 0, curW, curH, 0, 0, nextW, nextH);
      currentSource = scratch;
      curW = nextW;
      curH = nextH;
    }

    const finalCanvas =
      currentSource === this.thumbCanvas ? this.halveCanvas : this.thumbCanvas;
    finalCanvas.width = targetW;
    finalCanvas.height = targetH;
    const finalCtx = finalCanvas.getContext('2d');
    if (!finalCtx) {
      return canvasToJpegBlob(this.canvas, thumbQuality);
    }
    finalCtx.imageSmoothingEnabled = true;
    finalCtx.imageSmoothingQuality = 'high';
    finalCtx.drawImage(currentSource, 0, 0, curW, curH, 0, 0, targetW, targetH);

    return canvasToJpegBlob(finalCanvas, thumbQuality);
  }

  async renderRecipeAssets(
    recipe: ApiCommunityRecipe,
    options: {
      fullQuality?: number;
      thumbQuality?: number;
      showOriginal?: boolean;
    } = {}
  ): Promise<BatchRenderedPreviewAssets> {
    await this.renderToCanvas(recipe, Boolean(options.showOriginal));
    const fullBlob = await canvasToJpegBlob(
      this.canvas,
      options.fullQuality ?? 0.94
    );
    const thumbBlob = await this.createCrispThumbnailBlob(
      options.thumbQuality ?? 0.85
    );
    return { fullBlob, thumbBlob };
  }

  async renderRecipeBlob(
    recipe: ApiCommunityRecipe,
    quality = 0.94,
    showOriginal = false
  ): Promise<Blob> {
    await this.renderToCanvas(recipe, showOriginal);
    return canvasToJpegBlob(this.canvas, quality);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const { gl } = this;
    gl.deleteTexture(this.imageTex);
    if (this.retouchTex) gl.deleteTexture(this.retouchTex);
    for (const entry of this.lutCache.values()) {
      if (entry.tex) gl.deleteTexture(entry.tex);
    }
    this.lutCache.clear();
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.vbo);
    gl.deleteProgram(this.program);
    this.halveCanvas.width = 0;
    this.halveCanvas.height = 0;
    this.thumbCanvas.width = 0;
    this.thumbCanvas.height = 0;
  }
}
