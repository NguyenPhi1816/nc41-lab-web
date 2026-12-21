import type { ParsedCubeLut } from './cubeLutParser';
import type { DecodedRawBuffer } from './rawDecoder.types';
import {
  bindFilmParamsUniforms,
  computeFrameGeometry,
  createFilmProgram,
  createQuadVao,
  uploadLut3DTexture,
} from './webglFilmRenderer';
import type { FilmParams } from '@/types/film';

export interface OffscreenWebExportOptions {
  quality?: number;
  maxEdge?: number;
  cropZoom?: number;
  targetAspectRatio?: number;
}

const MAX_SAFE_CANVAS_AREA = 16_000_000;
const IOS_MAX_EXPORT_EDGE = 4096;
const RETRY_EXPORT_EDGES = [3200, 2560, 2048];
const MAX_PIXEL_DATA_URL_PREFIX = 'data:image/jpeg;base64,';

function isLikelyIosBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  // iPadOS reports as Macintosh with touch points
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
}

function clampDimensions(
  width: number,
  height: number,
  maxEdge: number,
  maxArea: number
): { width: number; height: number } {
  let outW = Math.max(1, Math.round(width));
  let outH = Math.max(1, Math.round(height));

  const longest = Math.max(outW, outH);
  if (maxEdge > 0 && longest > maxEdge) {
    const scale = maxEdge / longest;
    outW = Math.max(1, Math.round(outW * scale));
    outH = Math.max(1, Math.round(outH * scale));
  }

  const area = outW * outH;
  if (maxArea > 0 && area > maxArea) {
    const scale = Math.sqrt(maxArea / area);
    outW = Math.max(1, Math.floor(outW * scale));
    outH = Math.max(1, Math.floor(outH * scale));
  }

  return { width: outW, height: outH };
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  if (!dataUrl || !dataUrl.startsWith(MAX_PIXEL_DATA_URL_PREFIX)) {
    return null;
  }
  const base64 = dataUrl.slice(MAX_PIXEL_DATA_URL_PREFIX.length);
  if (!base64) return null;

  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'image/jpeg' });
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

function canvasToBlobSafe(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob | null> {
  if (typeof canvas.toBlob !== 'function') {
    return Promise.resolve(null);
  }
  return new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob(
        (blob) => {
          resolve(blob && blob.size > 0 ? blob : null);
        },
        'image/jpeg',
        quality
      );
    } catch {
      resolve(null);
    }
  });
}

async function encodeWebGLCanvasToJpeg(
  glCanvas: HTMLCanvasElement,
  width: number,
  height: number,
  quality: number
): Promise<Blob | null> {
  const direct = await canvasToBlobSafe(glCanvas, quality);
  if (direct) return direct;

  // iOS Safari can return null from WebGL2 canvas.toBlob under memory pressure
  // or GPU driver quirks; fall back to a 2D copy before trying toDataURL.
  const copyCanvas = document.createElement('canvas');
  copyCanvas.width = width;
  copyCanvas.height = height;
  try {
    const ctx = copyCanvas.getContext('2d', { alpha: false });
    if (ctx) {
      ctx.drawImage(glCanvas, 0, 0, width, height);
      const copiedBlob = await canvasToBlobSafe(copyCanvas, quality);
      if (copiedBlob) return copiedBlob;
    }
    if (typeof copyCanvas.toDataURL === 'function') {
      const fromCopy = dataUrlToBlob(
        copyCanvas.toDataURL('image/jpeg', quality)
      );
      if (fromCopy) return fromCopy;
    }
  } catch {
    // ignore and try glCanvas.toDataURL below
  } finally {
    copyCanvas.width = 0;
    copyCanvas.height = 0;
  }

  try {
    if (typeof glCanvas.toDataURL === 'function') {
      return dataUrlToBlob(glCanvas.toDataURL('image/jpeg', quality));
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Renders a decoded RGBA16F buffer through the WebGL2 Film pipeline offscreen
 * and returns a JPEG Blob (used for both thumbnails and full-resolution exports).
 */
export async function exportJpegWithWebGL2(
  decoded: DecodedRawBuffer,
  lut: ParsedCubeLut | null,
  params: FilmParams,
  options: OffscreenWebExportOptions = {}
): Promise<Blob> {
  const geom = computeFrameGeometry(decoded.width, decoded.height, params);
  let targetW = geom.effWidth;
  let targetH = geom.effHeight;

  const targetAspect = options.targetAspectRatio;
  if (targetAspect && targetAspect > 0) {
    const srcAspect = targetW / targetH;
    if (srcAspect > targetAspect) {
      targetW = Math.round(targetH * targetAspect);
    } else {
      targetH = Math.round(targetW / targetAspect);
    }
  }

  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) {
    throw new Error('WebGL2 unavailable for offscreen export');
  }

  const maxTexSize = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096;
  const maxRbSize =
    (gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number) || maxTexSize;
  const hwMaxEdge = Math.min(maxTexSize, maxRbSize);
  const ios = isLikelyIosBrowser();

  let maxEdge = options.maxEdge
    ? Math.min(options.maxEdge, hwMaxEdge)
    : hwMaxEdge;
  if (ios) {
    maxEdge = Math.min(maxEdge, IOS_MAX_EXPORT_EDGE);
  }

  const initial = clampDimensions(
    targetW,
    targetH,
    maxEdge,
    MAX_SAFE_CANVAS_AREA
  );
  const attemptSizes: { width: number; height: number }[] = [initial];

  const initialLongest = Math.max(initial.width, initial.height);
  for (const edge of RETRY_EXPORT_EDGES) {
    if (edge < initialLongest) {
      const next = clampDimensions(targetW, targetH, edge, MAX_SAFE_CANVAS_AREA);
      const prev = attemptSizes[attemptSizes.length - 1];
      if (next.width !== prev.width || next.height !== prev.height) {
        attemptSizes.push(next);
      }
    }
  }

  const { program, uniforms } = createFilmProgram(gl);
  const { vao, vbo } = createQuadVao(gl);

  const imageTex = gl.createTexture();
  if (!imageTex) {
    gl.deleteVertexArray(vao);
    gl.deleteBuffer(vbo);
    gl.deleteProgram(program);
    canvas.width = 0;
    canvas.height = 0;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    throw new Error('Failed to create export image texture');
  }

  let lutTex: WebGLTexture | null = null;
  let lastW = initial.width;
  let lastH = initial.height;
  try {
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

    if (lut) {
      lutTex = uploadLut3DTexture(gl, null, lut);
    }

    const srcAspect = geom.outputAspect;
    const zoom = Math.max(1, options.cropZoom ?? 1);
    const quality = Math.max(0.1, Math.min(1, options.quality ?? 0.94));

    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, imageTex);
    gl.uniform1i(uniforms.uImage, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lutTex);
    gl.uniform1i(uniforms.uLutTex, 1);

    gl.uniform2f(uniforms.uOffset, 0, 0);
    gl.uniform1i(uniforms.uFlipY, 0);

    bindFilmParamsUniforms(
      gl,
      uniforms,
      params,
      decoded.width,
      decoded.height,
      lut ? lut.size : 0
    );

    for (const size of attemptSizes) {
      if (gl.isContextLost()) {
        throw new Error('WebGL2 context lost during export');
      }

      lastW = size.width;
      lastH = size.height;
      canvas.width = size.width;
      canvas.height = size.height;

      const bufW = gl.drawingBufferWidth || size.width;
      const bufH = gl.drawingBufferHeight || size.height;
      const dstAspect = bufW / Math.max(1, bufH);
      const fitX = srcAspect > dstAspect ? srcAspect / dstAspect : 1;
      const fitY = srcAspect > dstAspect ? 1 : dstAspect / srcAspect;

      gl.viewport(0, 0, bufW, bufH);
      gl.uniform2f(uniforms.uScale, fitX * zoom, fitY * zoom);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.finish();

      if (gl.isContextLost()) {
        throw new Error('WebGL2 context lost after rendering');
      }

      const blob = await encodeWebGLCanvasToJpeg(canvas, bufW, bufH, quality);
      if (blob) return blob;
    }

    throw new Error(
      `Failed to encode JPEG blob (${lastW}x${lastH}, maxTex=${maxTexSize}, maxRb=${maxRbSize}, contextLost=${gl.isContextLost()})`
    );
  } finally {
    gl.deleteTexture(imageTex);
    if (lutTex) gl.deleteTexture(lutTex);
    gl.deleteVertexArray(vao);
    gl.deleteBuffer(vbo);
    gl.deleteProgram(program);
    canvas.width = 0;
    canvas.height = 0;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
