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
  let outW = geom.effWidth;
  let outH = geom.effHeight;

  const targetAspect = options.targetAspectRatio;
  if (targetAspect && targetAspect > 0) {
    const srcAspect = outW / outH;
    if (srcAspect > targetAspect) {
      outW = Math.round(outH * targetAspect);
    } else {
      outH = Math.round(outW / targetAspect);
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

  const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const maxEdge = options.maxEdge
    ? Math.min(options.maxEdge, maxTexSize)
    : maxTexSize;

  const longest = Math.max(outW, outH);
  if (longest > maxEdge) {
    const scale = maxEdge / longest;
    outW = Math.max(1, Math.round(outW * scale));
    outH = Math.max(1, Math.round(outH * scale));
  }

  canvas.width = outW;
  canvas.height = outH;

  const { program, uniforms } = createFilmProgram(gl);
  const { vao, vbo } = createQuadVao(gl);

  const imageTex = gl.createTexture();
  if (!imageTex) throw new Error('Failed to create export image texture');

  let lutTex: WebGLTexture | null = null;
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
    const dstAspect = outW / outH;
    const zoom = Math.max(1, options.cropZoom ?? 1);
    const fitX = srcAspect > dstAspect ? srcAspect / dstAspect : 1;
    const fitY = srcAspect > dstAspect ? 1 : dstAspect / srcAspect;

    gl.viewport(0, 0, outW, outH);
    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, imageTex);
    gl.uniform1i(uniforms.uImage, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lutTex);
    gl.uniform1i(uniforms.uLutTex, 1);

    gl.uniform2f(uniforms.uScale, fitX * zoom, fitY * zoom);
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

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.finish();

    const quality = Math.max(0.1, Math.min(1, options.quality ?? 0.94));
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Failed to encode JPEG blob'));
        },
        'image/jpeg',
        quality
      );
    });
  } finally {
    gl.deleteTexture(imageTex);
    if (lutTex) gl.deleteTexture(lutTex);
    gl.deleteVertexArray(vao);
    gl.deleteBuffer(vbo);
    gl.deleteProgram(program);
  }
}
