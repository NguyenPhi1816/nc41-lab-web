import type { ParsedCubeLut } from './cubeLutParser';
import type { DecodedRawBuffer } from './rawDecoder.types';
import type { RetouchLayerBuffer } from './retouchLayer.types';
import { StreamingJpegEncoder } from './streamingJpegEncoder';
import type { SubjectMaskBuffer } from './subjectMask.types';
import {
  bindFilmParamsUniforms,
  computeFrameGeometry,
  createFilmProgram,
  createQuadVao,
  uploadLut3DTexture,
} from './webglFilmRenderer';
import type { FilmParams } from '@/types/film';
import { getActiveLocalMasks } from '@/types/localMask';
import {
  computeLocalMaskResolution,
  rasterizeAllLocalMasks,
  type MaskSampleSource,
} from '@/utils/localMaskRaster';

export interface OffscreenWebExportOptions {
  quality?: number;
  maxEdge?: number;
  cropZoom?: number;
  targetAspectRatio?: number;
  /** Optional subject mask buffer [0..255] R8 aligned to uncropped, unrotated srcUv space */
  subjectMask?: SubjectMaskBuffer | null;
  /** Optional Layer 2 straight RGBA8 sRGB retouch overlay aligned to srcUv space */
  retouchLayer?: RetouchLayerBuffer | null;
  /** Called right after the source image is uploaded to GPU so callers can drop JS refs. */
  onTextureUploaded?: () => void;
  /** Called with normalized progress [0..1] while streaming JPEG strips. */
  onProgress?: (ratio: number) => void;
}

const EXPORT_STRIP_HEIGHT = 64;
const THUMBNAIL_FAST_PATH_MAX_EDGE = 1024;
const JPEG_DATA_URL_PREFIX = 'data:image/jpeg;base64,';

function clampDimensions(
  width: number,
  height: number,
  maxEdge: number
): { width: number; height: number } {
  let outW = Math.max(1, Math.round(width));
  let outH = Math.max(1, Math.round(height));

  const longest = Math.max(outW, outH);
  if (maxEdge > 0 && longest > maxEdge) {
    const scale = maxEdge / longest;
    outW = Math.max(1, Math.round(outW * scale));
    outH = Math.max(1, Math.round(outH * scale));
  }

  return { width: outW, height: outH };
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  if (!dataUrl || !dataUrl.startsWith(JPEG_DATA_URL_PREFIX)) {
    return null;
  }
  const base64 = dataUrl.slice(JPEG_DATA_URL_PREFIX.length);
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

async function encodeSmallCanvasToJpeg(
  glCanvas: HTMLCanvasElement,
  width: number,
  height: number,
  quality: number
): Promise<Blob | null> {
  const direct = await canvasToBlobSafe(glCanvas, quality);
  if (direct) return direct;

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

function halfToFloat(h: number): number {
  const s = (h & 0x8000) >> 15;
  const e = (h & 0x7c00) >> 10;
  const f = h & 0x03ff;
  if (e === 0) {
    return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  }
  if (e === 31) {
    return f ? NaN : (s ? -Infinity : Infinity);
  }
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}

function linearChannelToSrgbByte(v: number): number {
  const c = v <= 0 ? 0 : v >= 1 ? 1 : v;
  const srgb =
    c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(srgb * 255)));
}

function buildSampleSourceFromDecoded(
  decoded: DecodedRawBuffer,
  maxEdge = 512
): MaskSampleSource {
  const { width: sw, height: sh } = computeLocalMaskResolution(
    decoded.width,
    decoded.height,
    maxEdge
  );
  const rgba = new Uint8ClampedArray(sw * sh * 4);
  const srcW = decoded.width;
  const srcH = decoded.height;
  const half = decoded.halfBuffer;
  const scaleX = srcW / sw;
  const scaleY = srcH / sh;

  for (let y = 0; y < sh; y++) {
    const sy = Math.min(srcH - 1, Math.floor(y * scaleY));
    const sRow = sy * srcW;
    const dRow = y * sw;
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(srcW - 1, Math.floor(x * scaleX));
      const sOff = (sRow + sx) * 4;
      const dOff = (dRow + x) * 4;
      rgba[dOff] = linearChannelToSrgbByte(halfToFloat(half[sOff]));
      rgba[dOff + 1] = linearChannelToSrgbByte(halfToFloat(half[sOff + 1]));
      rgba[dOff + 2] = linearChannelToSrgbByte(halfToFloat(half[sOff + 2]));
      rgba[dOff + 3] = 255;
    }
  }
  return { width: sw, height: sh, rgba };
}

function disposeWebGLResources(
  gl: WebGL2RenderingContext,
  canvas: HTMLCanvasElement,
  resources: {
    imageTex?: WebGLTexture | null;
    lutTex?: WebGLTexture | null;
    subjectMaskTex?: WebGLTexture | null;
    retouchTex?: WebGLTexture | null;
    localMaskPack0Tex?: WebGLTexture | null;
    localMaskPack1Tex?: WebGLTexture | null;
    vao?: WebGLVertexArrayObject | null;
    vbo?: WebGLBuffer | null;
    program?: WebGLProgram | null;
  }
): void {
  if (resources.imageTex) gl.deleteTexture(resources.imageTex);
  if (resources.lutTex) gl.deleteTexture(resources.lutTex);
  if (resources.subjectMaskTex) gl.deleteTexture(resources.subjectMaskTex);
  if (resources.retouchTex) gl.deleteTexture(resources.retouchTex);
  if (resources.localMaskPack0Tex) gl.deleteTexture(resources.localMaskPack0Tex);
  if (resources.localMaskPack1Tex) gl.deleteTexture(resources.localMaskPack1Tex);
  if (resources.vao) gl.deleteVertexArray(resources.vao);
  if (resources.vbo) gl.deleteBuffer(resources.vbo);
  if (resources.program) gl.deleteProgram(resources.program);
  canvas.width = 0;
  canvas.height = 0;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
}

/**
 * Renders a decoded RGBA16F buffer through the WebGL2 Film pipeline offscreen
 * and returns a JPEG Blob.
 *
 * - Full-resolution exports stream 64-row WebGL2 strips directly into
 *   StreamingJpegEncoder (baseline 4:4:4), keeping peak RAM low (< 2 MB encoder
 *   overhead, no full-frame RGBA8 copy, no WASM heap bloat) and bypassing
 *   iOS Safari's 16.77 MP canvas limit at full native resolution.
 * - Small thumbnails (<= 1024 px) use a fast single-pass canvas encode.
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
  const requestedMaxEdge = options.maxEdge
    ? Math.min(options.maxEdge, hwMaxEdge)
    : hwMaxEdge;

  const { width: outW, height: outH } = clampDimensions(
    targetW,
    targetH,
    requestedMaxEdge
  );
  const isSmallThumbnail = Boolean(
    options.maxEdge && options.maxEdge <= THUMBNAIL_FAST_PATH_MAX_EDGE
  );

  const { program, uniforms } = createFilmProgram(gl);
  const { vao, vbo } = createQuadVao(gl);

  const imageTex = gl.createTexture();
  if (!imageTex) {
    disposeWebGLResources(gl, canvas, { vao, vbo, program });
    throw new Error('Failed to create export image texture');
  }

  const quality = Math.max(0.1, Math.min(1, options.quality ?? 1));
  const srcAspect = geom.outputAspect;
  const dstAspect = outW / Math.max(1, outH);
  const zoom = Math.max(1, options.cropZoom ?? 1);
  const fitX = srcAspect > dstAspect ? srcAspect / dstAspect : 1;
  const fitY = srcAspect > dstAspect ? 1 : dstAspect / srcAspect;

  let lutTex: WebGLTexture | null = null;
  let subjectMaskTex: WebGLTexture | null = null;
  let retouchTex: WebGLTexture | null = null;
  let localMaskPack0Tex: WebGLTexture | null = null;
  let localMaskPack1Tex: WebGLTexture | null = null;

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

    const srcWidth = decoded.width;
    const srcHeight = decoded.height;

    const activeLocalMasks = getActiveLocalMasks(params.masks);
    let packedLocalMasks = null;
    if (activeLocalMasks.length > 0) {
      const needsSample = activeLocalMasks.some((m) =>
        m.components.some((c) => c.type === 'luminance' || c.type === 'color')
      );
      const sample = needsSample
        ? buildSampleSourceFromDecoded(decoded, 512)
        : null;
      const maskRes = computeLocalMaskResolution(
        srcWidth,
        srcHeight,
        isSmallThumbnail ? 512 : 768
      );
      packedLocalMasks = rasterizeAllLocalMasks(
        activeLocalMasks,
        maskRes.width,
        maskRes.height,
        sample
      );
    }

    options.onTextureUploaded?.();

    if (lut) {
      lutTex = uploadLut3DTexture(gl, null, lut);
    }

    const maskOpt = options.subjectMask;
    const hasSubjectMask = Boolean(
      maskOpt &&
        maskOpt.width > 0 &&
        maskOpt.height > 0 &&
        maskOpt.data.length >= maskOpt.width * maskOpt.height
    );

    subjectMaskTex = gl.createTexture();
    if (subjectMaskTex) {
      gl.bindTexture(gl.TEXTURE_2D, subjectMaskTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (hasSubjectMask && maskOpt) {
        const expectedLen = maskOpt.width * maskOpt.height;
        const uploadData =
          maskOpt.data.length === expectedLen
            ? maskOpt.data
            : maskOpt.data.subarray(0, expectedLen);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R8,
          maskOpt.width,
          maskOpt.height,
          0,
          gl.RED,
          gl.UNSIGNED_BYTE,
          uploadData
        );
      } else {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R8,
          1,
          1,
          0,
          gl.RED,
          gl.UNSIGNED_BYTE,
          new Uint8Array([0])
        );
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    const retouchOpt = options.retouchLayer;
    const hasRetouchLayer = Boolean(
      retouchOpt &&
        retouchOpt.width > 0 &&
        retouchOpt.height > 0 &&
        retouchOpt.data.length >= retouchOpt.width * retouchOpt.height * 4
    );

    retouchTex = gl.createTexture();
    if (retouchTex) {
      gl.bindTexture(gl.TEXTURE_2D, retouchTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      if (hasRetouchLayer && retouchOpt) {
        const expectedLen = retouchOpt.width * retouchOpt.height * 4;
        const srcData =
          retouchOpt.data.length === expectedLen
            ? retouchOpt.data
            : retouchOpt.data.subarray(0, expectedLen);
        // Premultiply RGB by alpha on upload to avoid gl.LINEAR dark halos at feathered edges.
        const uploadData = new Uint8Array(expectedLen);
        for (let i = 0; i < expectedLen; i += 4) {
          const a = srcData[i + 3];
          if (a === 255) {
            uploadData[i] = srcData[i];
            uploadData[i + 1] = srcData[i + 1];
            uploadData[i + 2] = srcData[i + 2];
            uploadData[i + 3] = 255;
          } else if (a > 0) {
            const af = a / 255;
            uploadData[i] = Math.round(srcData[i] * af);
            uploadData[i + 1] = Math.round(srcData[i + 1] * af);
            uploadData[i + 2] = Math.round(srcData[i + 2] * af);
            uploadData[i + 3] = a;
          }
        }
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          retouchOpt.width,
          retouchOpt.height,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          uploadData
        );
      } else {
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
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    const uploadMaskPackTex = (
      data: Uint8Array | null,
      w: number,
      h: number
    ): WebGLTexture | null => {
      const tex = gl.createTexture();
      if (!tex) return null;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      if (data && w > 0 && h > 0) {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          w,
          h,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          data
        );
      } else {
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
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      return tex;
    };

    localMaskPack0Tex = uploadMaskPackTex(
      packedLocalMasks ? packedLocalMasks.pack0 : null,
      packedLocalMasks ? packedLocalMasks.width : 1,
      packedLocalMasks ? packedLocalMasks.height : 1
    );
    localMaskPack1Tex = uploadMaskPackTex(
      packedLocalMasks ? packedLocalMasks.pack1 : null,
      packedLocalMasks ? packedLocalMasks.width : 1,
      packedLocalMasks ? packedLocalMasks.height : 1
    );

    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, imageTex);
    gl.uniform1i(uniforms.uImage, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lutTex);
    gl.uniform1i(uniforms.uLutTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, subjectMaskTex);
    gl.uniform1i(uniforms.uSubjectMaskTex, 2);
    gl.uniform1i(
      uniforms.uHasSubjectMask,
      hasSubjectMask && subjectMaskTex ? 1 : 0
    );
    gl.uniform1f(uniforms.uSubjectExposureEv, params.subjectExposureEv ?? 0);
    gl.uniform1f(
      uniforms.uBackgroundExposureEv,
      params.backgroundExposureEv ?? 0
    );

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, retouchTex);
    gl.uniform1i(uniforms.uRetouchTex, 3);
    gl.uniform1i(
      uniforms.uHasRetouch,
      hasRetouchLayer && retouchTex ? 1 : 0
    );
    gl.uniform1i(uniforms.uApplyRetouchOnOriginal, 0);

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, localMaskPack0Tex);
    gl.uniform1i(uniforms.uLocalMaskPack0, 4);

    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, localMaskPack1Tex);
    gl.uniform1i(uniforms.uLocalMaskPack1, 5);

    gl.uniform2f(uniforms.uOffset, 0, 0);
    gl.uniform1i(uniforms.uFlipY, 0);

    bindFilmParamsUniforms(
      gl,
      uniforms,
      params,
      srcWidth,
      srcHeight,
      lut ? lut.size : 0
    );

    if (isSmallThumbnail) {
      canvas.width = outW;
      canvas.height = outH;
      const bufW = gl.drawingBufferWidth || outW;
      const bufH = gl.drawingBufferHeight || outH;
      gl.viewport(0, 0, bufW, bufH);
      gl.uniform2f(uniforms.uScale, fitX * zoom, fitY * zoom);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.finish();

      const blob = await encodeSmallCanvasToJpeg(canvas, bufW, bufH, quality);
      if (!blob) {
        throw new Error(
          `Failed to encode thumbnail JPEG blob (${bufW}x${bufH})`
        );
      }
      return blob;
    }

    // Stream 64-row strips directly into StreamingJpegEncoder (~1.6 MB scratch for 26 MP)
    const stripCanvasH = Math.min(EXPORT_STRIP_HEIGHT, outH);
    canvas.width = outW;
    canvas.height = stripCanvasH;

    if (gl.drawingBufferWidth < outW || gl.drawingBufferHeight < stripCanvasH) {
      throw new Error(
        `WebGL2 strip buffer too small (${gl.drawingBufferWidth}x${gl.drawingBufferHeight}, need ${outW}x${stripCanvasH})`
      );
    }

    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    gl.uniform2f(uniforms.uScale, 1, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);

    const encoder = new StreamingJpegEncoder(outW, outH, quality);
    const stripReadBuf = new Uint8Array(outW * stripCanvasH * 4);
    const stripQuad = new Float32Array(16);

    const visW = 1 / (fitX * zoom);
    const visH = 1 / (fitY * zoom);
    const u0 = 0.5 - visW / 2;
    const u1 = u0 + visW;
    const baseV = 0.5 - visH / 2;

    for (let stripY = 0; stripY < outH; stripY += stripCanvasH) {
      if (gl.isContextLost()) {
        throw new Error(
          `WebGL2 context lost during strip export at y=${stripY}`
        );
      }

      const stripH = Math.min(stripCanvasH, outH - stripY);
      const v0 = baseV + (stripY / outH) * visH;
      const v1 = baseV + ((stripY + stripH) / outH) * visH;

      // Flip quad V vertically so GL readPixels (bottom-up) arrives in exact top-down order
      stripQuad[0] = -1; stripQuad[1] = -1; stripQuad[2] = u0; stripQuad[3] = v0;
      stripQuad[4] =  1; stripQuad[5] = -1; stripQuad[6] = u1; stripQuad[7] = v0;
      stripQuad[8] = -1; stripQuad[9] =  1; stripQuad[10] = u0; stripQuad[11] = v1;
      stripQuad[12] = 1; stripQuad[13] =  1; stripQuad[14] = u1; stripQuad[15] = v1;

      gl.bufferData(gl.ARRAY_BUFFER, stripQuad, gl.DYNAMIC_DRAW);
      gl.viewport(0, 0, outW, stripH);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      const byteLen = outW * stripH * 4;
      const readSlice = stripReadBuf.subarray(0, byteLen);
      gl.readPixels(0, 0, outW, stripH, gl.RGBA, gl.UNSIGNED_BYTE, readSlice);

      if (gl.isContextLost()) {
        throw new Error(
          `WebGL2 context lost after readPixels at y=${stripY}`
        );
      }

      encoder.pushRgbaStrip(readSlice, stripH);
      options.onProgress?.((stripY + stripH) / outH);

      // Yield periodically so iOS Safari keeps UI alive and avoids watchdog kills
      if ((stripY / stripCanvasH) % 2 === 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }

    options.onProgress?.(1);
    return encoder.finish();
  } finally {
    disposeWebGLResources(gl, canvas, {
      imageTex,
      lutTex,
      subjectMaskTex,
      retouchTex,
      localMaskPack0Tex,
      localMaskPack1Tex,
      vao,
      vbo,
      program,
    });
  }
}
