import type { ParsedCubeLut } from './cubeLutParser';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './filmShaders';
import { floatToHalf } from './halfFloat';
import type { DecodedRawBuffer } from './rawDecoder.types';
import type { RetouchLayerBuffer } from './retouchLayer.types';
import {
  getActiveLocalMasks,
  MAX_LOCAL_MASKS,
  type PackedLocalMasksBuffer,
} from '@/types/localMask';
import type { MaskSampleSource } from '@/utils/localMaskRaster';
import {
  CropAspectRatio,
  DEFAULT_FILM_PARAMS,
  DYNAMIC_RANGE_META,
  EFFECT_STRENGTH_META,
  GRAIN_MODE_META,
  GRAIN_SIZE_META,
  ORDERED_HSL_BANDS,
  WHITE_BALANCE_META,
  clampNormalizedCropRect,
  computeCropRectForAspect,
  createDefaultLightroomAdjustments,
  type EditorViewport,
  type FilmParams,
  type HistogramData,
} from '@/types/film';

export interface FilmShaderUniforms {
  uScale: WebGLUniformLocation | null;
  uOffset: WebGLUniformLocation | null;
  uFlipY: WebGLUniformLocation | null;
  uImage: WebGLUniformLocation | null;
  uRetouchTex: WebGLUniformLocation | null;
  uHasRetouch: WebGLUniformLocation | null;
  uApplyRetouchOnOriginal: WebGLUniformLocation | null;
  uLutTex: WebGLUniformLocation | null;
  uTexelSize: WebGLUniformLocation | null;
  uRecipeEnabled: WebGLUniformLocation | null;
  uHasLut: WebGLUniformLocation | null;
  uLutSize: WebGLUniformLocation | null;
  uLutStrength: WebGLUniformLocation | null;
  uLutExpectsSrgb: WebGLUniformLocation | null;
  uInputIsSrgb: WebGLUniformLocation | null;
  uShowOriginal: WebGLUniformLocation | null;
  uExposureEv: WebGLUniformLocation | null;
  uWbMode: WebGLUniformLocation | null;
  uWbKelvin: WebGLUniformLocation | null;
  uWbWhiteGain: WebGLUniformLocation | null;
  uWbAmbGain: WebGLUniformLocation | null;
  uWbRed: WebGLUniformLocation | null;
  uWbBlue: WebGLUniformLocation | null;
  uDrMode: WebGLUniformLocation | null;
  uHighlightTone: WebGLUniformLocation | null;
  uShadowTone: WebGLUniformLocation | null;
  uColor: WebGLUniformLocation | null;
  uColorChrome: WebGLUniformLocation | null;
  uColorChromeBlue: WebGLUniformLocation | null;
  uClarity: WebGLUniformLocation | null;
  uSharpness: WebGLUniformLocation | null;
  uNoiseReduction: WebGLUniformLocation | null;
  uGrainMode: WebGLUniformLocation | null;
  uGrainSize: WebGLUniformLocation | null;
  // Stage 2: Lightroom Uniforms
  uLrExposure: WebGLUniformLocation | null;
  uSubjectMaskTex: WebGLUniformLocation | null;
  uHasSubjectMask: WebGLUniformLocation | null;
  uSubjectExposureEv: WebGLUniformLocation | null;
  uBackgroundExposureEv: WebGLUniformLocation | null;
  uLrContrast: WebGLUniformLocation | null;
  uLrHighlights: WebGLUniformLocation | null;
  uLrShadows: WebGLUniformLocation | null;
  uLrWhites: WebGLUniformLocation | null;
  uLrBlacks: WebGLUniformLocation | null;
  uLrTemp: WebGLUniformLocation | null;
  uLrTint: WebGLUniformLocation | null;
  uLrVibrance: WebGLUniformLocation | null;
  uLrSaturation: WebGLUniformLocation | null;
  uLrBw: WebGLUniformLocation | null;
  uLrHasHsl: WebGLUniformLocation | null;
  uLrHsl: WebGLUniformLocation | null;
  uLrTexture: WebGLUniformLocation | null;
  uLrClarity: WebGLUniformLocation | null;
  uLrDehaze: WebGLUniformLocation | null;
  uLrVignette: WebGLUniformLocation | null;
  uLrFade: WebGLUniformLocation | null;
  uLrGrain: WebGLUniformLocation | null;
  uLrGrainSize: WebGLUniformLocation | null;
  uLrSharpening: WebGLUniformLocation | null;
  uLrNoiseReduction: WebGLUniformLocation | null;
  uLrColorNoiseReduction: WebGLUniformLocation | null;
  // Stage 3: Lightroom Multi-Layer Local Masks
  uLocalMaskPack0: WebGLUniformLocation | null;
  uLocalMaskPack1: WebGLUniformLocation | null;
  uLocalMaskCount: WebGLUniformLocation | null;
  uLocalMaskLight0: WebGLUniformLocation | null;
  uLocalMaskLight1: WebGLUniformLocation | null;
  uLocalMaskColorFx: WebGLUniformLocation | null;
  uRotation: WebGLUniformLocation | null;
  uStraightenRad: WebGLUniformLocation | null;
  uStraightenScale: WebGLUniformLocation | null;
  uOrientedAspect: WebGLUniformLocation | null;
  uFlipH: WebGLUniformLocation | null;
  uFlipV: WebGLUniformLocation | null;
  uCropUvOffset: WebGLUniformLocation | null;
  uCropUvScale: WebGLUniformLocation | null;
}

export interface ComputedFrameGeometry {
  rotCode: number;
  orientedWidth: number;
  orientedHeight: number;
  orientedAspect: number;
  effWidth: number;
  effHeight: number;
  cropUvOffsetX: number;
  cropUvOffsetY: number;
  cropUvScaleX: number;
  cropUvScaleY: number;
  outputAspect: number;
  straightenRad: number;
  straightenScale: number;
}

export function computeFrameGeometry(
  imageWidth: number,
  imageHeight: number,
  params: FilmParams,
  ignoreCrop = false
): ComputedFrameGeometry {
  const lr = params.lightroom ?? createDefaultLightroomAdjustments();
  const safeW = Math.max(1, imageWidth);
  const safeH = Math.max(1, imageHeight);
  const rawRot = Math.round((lr.rotation ?? 0) / 90);
  const rotCode = ((rawRot % 4) + 4) % 4;
  const isRotated90 = rotCode === 1 || rotCode === 3;
  const orientedW = isRotated90 ? safeH : safeW;
  const orientedH = isRotated90 ? safeW : safeH;
  const orientedAspect = orientedW / orientedH;

  let cropRect = { cropX: 0, cropY: 0, cropW: 1, cropH: 1 };
  if (!ignoreCrop) {
    const hasCustomRect =
      (lr.cropW ?? 1) < 0.999 ||
      (lr.cropH ?? 1) < 0.999 ||
      (lr.cropX ?? 0) > 0.001 ||
      (lr.cropY ?? 0) > 0.001;
    if (hasCustomRect) {
      cropRect = clampNormalizedCropRect({
        cropX: lr.cropX ?? 0,
        cropY: lr.cropY ?? 0,
        cropW: lr.cropW ?? 1,
        cropH: lr.cropH ?? 1,
      });
    } else if (
      lr.cropAspect !== CropAspectRatio.ORIGINAL &&
      lr.cropAspect !== CropAspectRatio.FREE
    ) {
      cropRect = computeCropRectForAspect(orientedW, orientedH, lr.cropAspect);
    }
  }

  const effWidth = Math.max(1, Math.round(orientedW * cropRect.cropW));
  const effHeight = Math.max(1, Math.round(orientedH * cropRect.cropH));
  const outputAspect = effWidth / effHeight;
  const straightenDeg = Math.max(-45, Math.min(45, lr.straighten ?? 0));
  const straightenRad = (straightenDeg * Math.PI) / 180;
  const absRad = Math.abs(straightenRad);
  const straightenScale =
    absRad > 0.0005
      ? Math.cos(absRad) +
        Math.max(orientedAspect, 1 / Math.max(orientedAspect, 0.001)) *
          Math.sin(absRad)
      : 1;

  return {
    rotCode,
    orientedWidth: orientedW,
    orientedHeight: orientedH,
    orientedAspect,
    effWidth,
    effHeight,
    cropUvOffsetX: cropRect.cropX,
    cropUvOffsetY: cropRect.cropY,
    cropUvScaleX: cropRect.cropW,
    cropUvScaleY: cropRect.cropH,
    outputAspect,
    straightenRad,
    straightenScale,
  };
}

export function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create WebGL2 shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${log}`);
  }
  return shader;
}

export function createFilmProgram(gl: WebGL2RenderingContext): {
  program: WebGLProgram;
  uniforms: FilmShaderUniforms;
} {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!program) throw new Error('Failed to create WebGL2 program');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'Unknown link error';
    gl.deleteProgram(program);
    throw new Error(`Program link error: ${log}`);
  }

  const loc = (name: string) => gl.getUniformLocation(program, name);
  const uniforms: FilmShaderUniforms = {
    uScale: loc('uScale'),
    uOffset: loc('uOffset'),
    uFlipY: loc('uFlipY'),
    uImage: loc('uImage'),
    uRetouchTex: loc('uRetouchTex'),
    uHasRetouch: loc('uHasRetouch'),
    uApplyRetouchOnOriginal: loc('uApplyRetouchOnOriginal'),
    uLutTex: loc('uLutTex'),
    uTexelSize: loc('uTexelSize'),
    uRecipeEnabled: loc('uRecipeEnabled'),
    uHasLut: loc('uHasLut'),
    uLutSize: loc('uLutSize'),
    uLutStrength: loc('uLutStrength'),
    uLutExpectsSrgb: loc('uLutExpectsSrgb'),
    uInputIsSrgb: loc('uInputIsSrgb'),
    uShowOriginal: loc('uShowOriginal'),
    uExposureEv: loc('uExposureEv'),
    uWbMode: loc('uWbMode'),
    uWbKelvin: loc('uWbKelvin'),
    uWbWhiteGain: loc('uWbWhiteGain'),
    uWbAmbGain: loc('uWbAmbGain'),
    uWbRed: loc('uWbRed'),
    uWbBlue: loc('uWbBlue'),
    uDrMode: loc('uDrMode'),
    uHighlightTone: loc('uHighlightTone'),
    uShadowTone: loc('uShadowTone'),
    uColor: loc('uColor'),
    uColorChrome: loc('uColorChrome'),
    uColorChromeBlue: loc('uColorChromeBlue'),
    uClarity: loc('uClarity'),
    uSharpness: loc('uSharpness'),
    uNoiseReduction: loc('uNoiseReduction'),
    uGrainMode: loc('uGrainMode'),
    uGrainSize: loc('uGrainSize'),
    uLrExposure: loc('uLrExposure'),
    uSubjectMaskTex: loc('uSubjectMaskTex'),
    uHasSubjectMask: loc('uHasSubjectMask'),
    uSubjectExposureEv: loc('uSubjectExposureEv'),
    uBackgroundExposureEv: loc('uBackgroundExposureEv'),
    uLrContrast: loc('uLrContrast'),
    uLrHighlights: loc('uLrHighlights'),
    uLrShadows: loc('uLrShadows'),
    uLrWhites: loc('uLrWhites'),
    uLrBlacks: loc('uLrBlacks'),
    uLrTemp: loc('uLrTemp'),
    uLrTint: loc('uLrTint'),
    uLrVibrance: loc('uLrVibrance'),
    uLrSaturation: loc('uLrSaturation'),
    uLrBw: loc('uLrBw'),
    uLrHasHsl: loc('uLrHasHsl'),
    uLrHsl: loc('uLrHsl'),
    uLrTexture: loc('uLrTexture'),
    uLrClarity: loc('uLrClarity'),
    uLrDehaze: loc('uLrDehaze'),
    uLrVignette: loc('uLrVignette'),
    uLrFade: loc('uLrFade'),
    uLrGrain: loc('uLrGrain'),
    uLrGrainSize: loc('uLrGrainSize'),
    uLrSharpening: loc('uLrSharpening'),
    uLrNoiseReduction: loc('uLrNoiseReduction'),
    uLrColorNoiseReduction: loc('uLrColorNoiseReduction'),
    uLocalMaskPack0: loc('uLocalMaskPack0'),
    uLocalMaskPack1: loc('uLocalMaskPack1'),
    uLocalMaskCount: loc('uLocalMaskCount'),
    uLocalMaskLight0: loc('uLocalMaskLight0'),
    uLocalMaskLight1: loc('uLocalMaskLight1'),
    uLocalMaskColorFx: loc('uLocalMaskColorFx'),
    uRotation: loc('uRotation'),
    uStraightenRad: loc('uStraightenRad'),
    uStraightenScale: loc('uStraightenScale'),
    uOrientedAspect: loc('uOrientedAspect'),
    uFlipH: loc('uFlipH'),
    uFlipV: loc('uFlipV'),
    uCropUvOffset: loc('uCropUvOffset'),
    uCropUvScale: loc('uCropUvScale'),
  };

  return { program, uniforms };
}

export interface CropPreviewLayout {
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  imgCenterX: number;
  imgCenterY: number;
  imgW: number;
  imgH: number;
  scaleX: number;
  scaleY: number;
  offsetX: number;
  offsetY: number;
}

export const CROP_PREVIEW_PAD = 0.86;

/**
 * Computes the fixed centered crop window and the matching full-image
 * WebGL transform so the cropped region aligns pixel-for-pixel inside it
 * (Lightroom Mobile / Apple Photos style: drag & pinch the photo under a fixed frame).
 */
export function computeCropPreviewLayout(
  viewWidth: number,
  viewHeight: number,
  imageWidth: number,
  imageHeight: number,
  params: FilmParams,
  pad: number = CROP_PREVIEW_PAD
): CropPreviewLayout {
  const safeViewW = Math.max(1, viewWidth);
  const safeViewH = Math.max(1, viewHeight);
  const geom = computeFrameGeometry(imageWidth, imageHeight, params, true);
  const orientedW = Math.max(1, geom.effWidth);
  const orientedH = Math.max(1, geom.effHeight);
  const lr = params.lightroom;

  const minSize = 0.08;
  const cropW = Math.max(minSize, Math.min(1, lr?.cropW ?? 1));
  const cropH = Math.max(minSize, Math.min(1, lr?.cropH ?? 1));
  const cropX = Math.max(0, Math.min(1 - cropW, lr?.cropX ?? 0));
  const cropY = Math.max(0, Math.min(1 - cropH, lr?.cropY ?? 0));

  const boxAspect = (cropW * orientedW) / Math.max(1e-6, cropH * orientedH);
  const viewAspect = safeViewW / safeViewH;

  const boxW =
    boxAspect > viewAspect
      ? safeViewW * pad
      : safeViewH * pad * boxAspect;
  const boxH =
    boxAspect > viewAspect
      ? (safeViewW * pad) / boxAspect
      : safeViewH * pad;
  const boxX = (safeViewW - boxW) * 0.5;
  const boxY = (safeViewH - boxH) * 0.5;

  const imgW = boxW / cropW;
  const imgH = boxH / cropH;
  const cropCenterX = cropX + cropW * 0.5;
  const cropCenterY = cropY + cropH * 0.5;
  const imgCenterX = safeViewW * 0.5 + (0.5 - cropCenterX) * imgW;
  const imgCenterY = safeViewH * 0.5 + (0.5 - cropCenterY) * imgH;

  return {
    boxX,
    boxY,
    boxW,
    boxH,
    imgCenterX,
    imgCenterY,
    imgW,
    imgH,
    scaleX: imgW / safeViewW,
    scaleY: imgH / safeViewH,
    offsetX: ((imgCenterX - safeViewW * 0.5) * 2) / safeViewW,
    offsetY: -((imgCenterY - safeViewH * 0.5) * 2) / safeViewH,
  };
}

export function bindFilmParamsUniforms(
  gl: WebGL2RenderingContext,
  u: FilmShaderUniforms,
  params: FilmParams,
  imageWidth: number,
  imageHeight: number,
  lutSize: number,
  ignoreCrop = false
): void {
  gl.uniform2f(
    u.uTexelSize,
    1.0 / Math.max(imageWidth, 1),
    1.0 / Math.max(imageHeight, 1)
  );
  gl.uniform1i(u.uRecipeEnabled, params.recipeEnabled === false ? 0 : 1);
  gl.uniform1i(u.uHasLut, lutSize >= 2 ? 1 : 0);
  gl.uniform1f(u.uLutSize, lutSize);
  gl.uniform1f(u.uLutStrength, params.lutStrength);
  gl.uniform1i(u.uLutExpectsSrgb, params.lutExpectsSrgb ? 1 : 0);
  gl.uniform1i(u.uInputIsSrgb, params.inputIsSrgb ? 1 : 0);
  gl.uniform1i(u.uShowOriginal, params.showOriginal ? 1 : 0);

  gl.uniform1f(u.uExposureEv, params.exposureEv);
  gl.uniform1i(u.uWbMode, WHITE_BALANCE_META[params.wbMode].code);
  gl.uniform1f(u.uWbKelvin, params.wbKelvin);
  gl.uniform3f(u.uWbWhiteGain, params.wbWhiteR, params.wbWhiteG, params.wbWhiteB);
  gl.uniform3f(u.uWbAmbGain, params.wbAmbR, params.wbAmbG, params.wbAmbB);
  gl.uniform1f(u.uWbRed, params.wbShiftRed);
  gl.uniform1f(u.uWbBlue, params.wbShiftBlue);
  gl.uniform1i(u.uDrMode, DYNAMIC_RANGE_META[params.dynamicRange].code);
  gl.uniform1f(u.uHighlightTone, params.highlightTone);
  gl.uniform1f(u.uShadowTone, params.shadowTone);
  gl.uniform1f(u.uColor, params.color);
  gl.uniform1i(
    u.uColorChrome,
    EFFECT_STRENGTH_META[params.colorChromeEffect].code
  );
  gl.uniform1i(
    u.uColorChromeBlue,
    EFFECT_STRENGTH_META[params.colorChromeBlue].code
  );
  gl.uniform1f(u.uClarity, params.clarity);
  gl.uniform1f(u.uSharpness, params.sharpness);
  gl.uniform1f(u.uNoiseReduction, params.noiseReduction);
  gl.uniform1i(u.uGrainMode, GRAIN_MODE_META[params.grain].code);
  gl.uniform1i(u.uGrainSize, GRAIN_SIZE_META[params.grainSize].code);

  const lr = params.lightroom ?? createDefaultLightroomAdjustments();
  const geom = computeFrameGeometry(imageWidth, imageHeight, params, ignoreCrop);

  gl.uniform1f(u.uLrExposure, lr.exposure);
  gl.uniform1f(u.uLrContrast, lr.contrast);
  gl.uniform1f(u.uLrHighlights, lr.highlights);
  gl.uniform1f(u.uLrShadows, lr.shadows);
  gl.uniform1f(u.uLrWhites, lr.whites);
  gl.uniform1f(u.uLrBlacks, lr.blacks);
  gl.uniform1f(u.uLrTemp, lr.temp);
  gl.uniform1f(u.uLrTint, lr.tint);
  gl.uniform1f(u.uLrVibrance, lr.vibrance);
  gl.uniform1f(u.uLrSaturation, lr.saturation);
  gl.uniform1i(u.uLrBw, lr.bw ? 1 : 0);

  const hslFlat = new Float32Array(24);
  let hasHsl = false;
  for (let i = 0; i < ORDERED_HSL_BANDS.length; i++) {
    const ch = lr.hsl[ORDERED_HSL_BANDS[i].id];
    const h = ch?.hue ?? 0;
    const s = ch?.sat ?? 0;
    const l = ch?.lum ?? 0;
    if (Math.abs(h) > 0.5 || Math.abs(s) > 0.5 || Math.abs(l) > 0.5) {
      hasHsl = true;
    }
    hslFlat[i * 3] = h;
    hslFlat[i * 3 + 1] = s;
    hslFlat[i * 3 + 2] = l;
  }
  gl.uniform1i(u.uLrHasHsl, hasHsl ? 1 : 0);
  if (u.uLrHsl) {
    gl.uniform3fv(u.uLrHsl, hslFlat);
  }

  gl.uniform1f(u.uLrTexture, lr.texture);
  gl.uniform1f(u.uLrClarity, lr.clarity);
  gl.uniform1f(u.uLrDehaze, lr.dehaze);
  gl.uniform1f(u.uLrVignette, lr.vignette);
  gl.uniform1f(u.uLrFade, lr.fade);
  gl.uniform1f(u.uLrGrain, lr.grain);
  gl.uniform1f(u.uLrGrainSize, lr.grainSize);
  gl.uniform1f(u.uLrSharpening, lr.sharpening);
  gl.uniform1f(u.uLrNoiseReduction, lr.noiseReduction);
  gl.uniform1f(u.uLrColorNoiseReduction, lr.colorNoiseReduction);

  const activeMasks = params.showOriginal
    ? []
    : getActiveLocalMasks(params.masks);
  const maskCount = Math.min(activeMasks.length, MAX_LOCAL_MASKS);
  gl.uniform1i(u.uLocalMaskCount, maskCount);
  if (maskCount > 0) {
    const light0 = new Float32Array(MAX_LOCAL_MASKS * 4);
    const light1 = new Float32Array(MAX_LOCAL_MASKS * 4);
    const colorFx = new Float32Array(MAX_LOCAL_MASKS * 4);
    for (let i = 0; i < maskCount; i++) {
      const a = activeMasks[i].adjustments;
      const o = i * 4;
      light0[o] = a.exposure;
      light0[o + 1] = a.contrast;
      light0[o + 2] = a.highlights;
      light0[o + 3] = a.shadows;
      light1[o] = a.whites;
      light1[o + 1] = a.blacks;
      light1[o + 2] = a.temp;
      light1[o + 3] = a.tint;
      colorFx[o] = a.saturation;
      colorFx[o + 1] = a.clarity;
      colorFx[o + 2] = a.dehaze;
      colorFx[o + 3] = a.sharpness;
    }
    gl.uniform4fv(u.uLocalMaskLight0, light0);
    gl.uniform4fv(u.uLocalMaskLight1, light1);
    gl.uniform4fv(u.uLocalMaskColorFx, colorFx);
  }

  gl.uniform1i(u.uRotation, geom.rotCode);
  gl.uniform1f(u.uStraightenRad, geom.straightenRad);
  gl.uniform1f(u.uStraightenScale, geom.straightenScale);
  gl.uniform1f(u.uOrientedAspect, geom.orientedAspect);
  gl.uniform1i(u.uFlipH, lr.flipH ? 1 : 0);
  gl.uniform1i(u.uFlipV, lr.flipV ? 1 : 0);
  gl.uniform2f(u.uCropUvOffset, geom.cropUvOffsetX, geom.cropUvOffsetY);
  gl.uniform2f(u.uCropUvScale, geom.cropUvScaleX, geom.cropUvScaleY);
}

export function uploadLut3DTexture(
  gl: WebGL2RenderingContext,
  existingTex: WebGLTexture | null,
  lut: ParsedCubeLut
): WebGLTexture {
  const tex = existingTex ?? gl.createTexture();
  if (!tex) throw new Error('Failed to create 3D LUT texture');

  const halfData = new Uint16Array(lut.rgbaData.length);
  for (let i = 0; i < lut.rgbaData.length; i++) {
    halfData[i] = floatToHalf(lut.rgbaData[i]);
  }

  gl.bindTexture(gl.TEXTURE_3D, tex);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  gl.texImage3D(
    gl.TEXTURE_3D,
    0,
    gl.RGBA16F,
    lut.size,
    lut.size,
    lut.size,
    0,
    gl.RGBA,
    gl.HALF_FLOAT,
    halfData
  );
  gl.bindTexture(gl.TEXTURE_3D, null);
  return tex;
}

export function createQuadVao(gl: WebGL2RenderingContext): {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
} {
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  if (!vao || !vbo) throw new Error('Failed to create VAO/VBO');

  const quad = new Float32Array([
    -1, -1, 0, 1,
     1, -1, 1, 1,
    -1,  1, 0, 0,
     1,  1, 1, 0,
  ]);

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  return { vao, vbo };
}

export class WebGLFilmRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private uniforms: FilmShaderUniforms;
  private vao: WebGLVertexArrayObject;
  private vbo: WebGLBuffer;
  private imageTex: WebGLTexture | null = null;
  private retouchTex: WebGLTexture | null = null;
  private hasRetouchLayer = false;
  private lutTex: WebGLTexture | null = null;
  private subjectMaskTex: WebGLTexture | null = null;
  private hasSubjectMask = false;
  private subjectExposureEv = 0;
  private backgroundExposureEv = 0;
  private localMaskPack0Tex: WebGLTexture | null = null;
  private localMaskPack1Tex: WebGLTexture | null = null;
  private localMaskTexCount = 0;
  private histFbo: WebGLFramebuffer | null = null;
  private histTex: WebGLTexture | null = null;
  private histPixels: Uint8Array | null = null;

  private imageWidth = 0;
  private imageHeight = 0;
  private lutSize = 0;
  private viewWidth = 1;
  private viewHeight = 1;
  private rafId: number | null = null;

  private params: FilmParams = { ...DEFAULT_FILM_PARAMS };
  private viewport: EditorViewport = { zoom: 1, panX: 0, panY: 0 };
  private cropPreviewMode = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is not supported in this browser');
    }
    this.gl = gl;
    const prog = createFilmProgram(gl);
    this.program = prog.program;
    this.uniforms = prog.uniforms;
    const quad = createQuadVao(gl);
    this.vao = quad.vao;
    this.vbo = quad.vbo;

    // 1x1 dummy R8 texture so uSubjectMaskTex is always bound in WebGL2
    const dummy = gl.createTexture();
    if (dummy) {
      gl.bindTexture(gl.TEXTURE_2D, dummy);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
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
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.subjectMaskTex = dummy;
    }

    // 1x1 dummy RGBA8 texture so uRetouchTex is always bound to its own unit in WebGL2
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
      this.retouchTex = retouchDummy;
    }

    // 1x1 dummy RGBA8 textures for uLocalMaskPack0 and uLocalMaskPack1
    const createDummyMaskPack = (): WebGLTexture | null => {
      const tex = gl.createTexture();
      if (!tex) return null;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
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
      return tex;
    };
    this.localMaskPack0Tex = createDummyMaskPack();
    this.localMaskPack1Tex = createDummyMaskPack();

    this.resize(canvas.width || 1, canvas.height || 1);
  }

  resize(width: number, height: number): void {
    this.viewWidth = Math.max(1, Math.round(width));
    this.viewHeight = Math.max(1, Math.round(height));
    if (
      this.canvas.width !== this.viewWidth ||
      this.canvas.height !== this.viewHeight
    ) {
      this.canvas.width = this.viewWidth;
      this.canvas.height = this.viewHeight;
    }
    this.scheduleRender();
  }

  uploadRawImage(decoded: DecodedRawBuffer): void {
    const gl = this.gl;
    if (!this.imageTex) {
      this.imageTex = gl.createTexture();
    }
    if (!this.imageTex) throw new Error('Failed to create image texture');

    this.imageWidth = decoded.width;
    this.imageHeight = decoded.height;

    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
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
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.renderNow();
  }

  setLut(lut: ParsedCubeLut | null): void {
    if (!lut) {
      this.lutSize = 0;
      this.scheduleRender();
      return;
    }
    this.lutTex = uploadLut3DTexture(this.gl, this.lutTex, lut);
    this.lutSize = lut.size;
    this.scheduleRender();
  }

  updateParams(next: Partial<FilmParams>): void {
    this.params = { ...this.params, ...next };
    this.subjectExposureEv = this.params.subjectExposureEv ?? 0;
    this.backgroundExposureEv = this.params.backgroundExposureEv ?? 0;
    this.scheduleRender();
  }

  setSubjectMask(mask: Uint8Array | null, width: number, height: number): void {
    const gl = this.gl;
    if (!mask || width <= 0 || height <= 0) {
      this.hasSubjectMask = false;
      this.scheduleRender();
      return;
    }
    if (!this.subjectMaskTex) {
      this.subjectMaskTex = gl.createTexture();
    }
    if (!this.subjectMaskTex) return;

    gl.bindTexture(gl.TEXTURE_2D, this.subjectMaskTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      width,
      height,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      mask
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.hasSubjectMask = true;
    this.scheduleRender();
  }

  setSubjectExposure(subjectEv: number, backgroundEv: number): void {
    this.subjectExposureEv = subjectEv;
    this.backgroundExposureEv = backgroundEv;
    this.scheduleRender();
  }

  /**
   * Uploads up to 8 packed Lightroom-style local masks (2 RGBA8 textures in srcUv space).
   */
  setLocalMasks(packed: PackedLocalMasksBuffer | null): void {
    const gl = this.gl;
    if (!packed || packed.count <= 0 || packed.width <= 0 || packed.height <= 0) {
      this.localMaskTexCount = 0;
      this.scheduleRender();
      return;
    }

    const uploadPack = (
      tex: WebGLTexture | null,
      data: Uint8Array,
      w: number,
      h: number
    ) => {
      if (!tex) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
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
        w,
        h,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        data
      );
      gl.bindTexture(gl.TEXTURE_2D, null);
    };

    uploadPack(this.localMaskPack0Tex, packed.pack0, packed.width, packed.height);
    if (packed.pack1) {
      uploadPack(
        this.localMaskPack1Tex,
        packed.pack1,
        packed.width,
        packed.height
      );
    }
    this.localMaskTexCount = packed.count;
    this.scheduleRender();
  }

  /**
   * Uploads Layer 2 (straight non-premultiplied RGBA8 sRGB retouch overlay aligned
   * to uncropped, unrotated srcUv space). Pass null to clear object-removal edits.
   */
  setRetouchLayer(layer: RetouchLayerBuffer | null): void {
    const gl = this.gl;
    if (
      !layer ||
      layer.width <= 0 ||
      layer.height <= 0 ||
      layer.data.length < layer.width * layer.height * 4
    ) {
      this.hasRetouchLayer = false;
      this.scheduleRender();
      return;
    }
    if (!this.retouchTex) {
      this.retouchTex = gl.createTexture();
    }
    if (!this.retouchTex) return;

    const expectedLen = layer.width * layer.height * 4;
    const srcData =
      layer.data.length === expectedLen
        ? layer.data
        : layer.data.subarray(0, expectedLen);
    // Premultiply RGB by alpha on upload so gl.LINEAR filtering never bleeds
    // transparent black (0,0,0,0) into feathered edges (dark halo artifact).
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

    gl.bindTexture(gl.TEXTURE_2D, this.retouchTex);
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
      layer.width,
      layer.height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      uploadData
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.hasRetouchLayer = true;
    this.scheduleRender();
  }

  setCropPreviewMode(enabled: boolean): void {
    if (this.cropPreviewMode === enabled) return;
    this.cropPreviewMode = enabled;
    this.scheduleRender();
  }

  private computeFitScale(): [number, number] {
    if (this.imageWidth <= 0 || this.imageHeight <= 0) return [1, 1];
    const geom = computeFrameGeometry(
      this.imageWidth,
      this.imageHeight,
      this.params,
      this.cropPreviewMode
    );
    const imgAspect = geom.outputAspect;
    const viewAspect = this.viewWidth / this.viewHeight;
    const pad = this.cropPreviewMode ? 0.88 : 1;
    return imgAspect > viewAspect
      ? [pad, (viewAspect / imgAspect) * pad]
      : [(imgAspect / viewAspect) * pad, pad];
  }

  setViewport(zoom: number, panX: number, panY: number): EditorViewport {
    const safeZoom = Math.max(1, Math.min(zoom, 8));
    let clampedX = 0;
    let clampedY = 0;

    if (this.imageWidth > 0 && this.imageHeight > 0) {
      const [fitX, fitY] = this.computeFitScale();
      const maxPanX = Math.max(0, ((fitX * safeZoom - 1) * this.viewWidth) / 2);
      const maxPanY = Math.max(0, ((fitY * safeZoom - 1) * this.viewHeight) / 2);
      clampedX = Math.max(-maxPanX, Math.min(maxPanX, panX));
      clampedY = Math.max(-maxPanY, Math.min(maxPanY, panY));
    }

    this.viewport = { zoom: safeZoom, panX: clampedX, panY: clampedY };
    this.scheduleRender();
    return this.viewport;
  }

  scheduleRender(): void {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.renderNow();
    });
  }

  renderNow(): void {
    const gl = this.gl;
    gl.viewport(0, 0, this.viewWidth, this.viewHeight);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (!this.imageTex || this.imageWidth <= 0 || this.imageHeight <= 0) return;

    const [fitX, fitY] = this.computeFitScale();
    let scaleX = fitX * this.viewport.zoom;
    let scaleY = fitY * this.viewport.zoom;
    let offsetX = (this.viewport.panX * 2) / this.viewWidth;
    let offsetY = -(this.viewport.panY * 2) / this.viewHeight;

    if (this.cropPreviewMode) {
      const layout = computeCropPreviewLayout(
        this.viewWidth,
        this.viewHeight,
        this.imageWidth,
        this.imageHeight,
        this.params
      );
      scaleX = layout.scaleX;
      scaleY = layout.scaleY;
      offsetX = layout.offsetX;
      offsetY = layout.offsetY;
    }

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(this.uniforms.uImage, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.uniform1i(this.uniforms.uLutTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.subjectMaskTex);
    gl.uniform1i(this.uniforms.uSubjectMaskTex, 2);
    gl.uniform1i(this.uniforms.uHasSubjectMask, this.hasSubjectMask ? 1 : 0);
    gl.uniform1f(this.uniforms.uSubjectExposureEv, this.subjectExposureEv);
    gl.uniform1f(
      this.uniforms.uBackgroundExposureEv,
      this.backgroundExposureEv
    );

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.retouchTex);
    gl.uniform1i(this.uniforms.uRetouchTex, 3);
    gl.uniform1i(this.uniforms.uHasRetouch, this.hasRetouchLayer ? 1 : 0);
    gl.uniform1i(this.uniforms.uApplyRetouchOnOriginal, 0);

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.localMaskPack0Tex);
    gl.uniform1i(this.uniforms.uLocalMaskPack0, 4);

    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.localMaskPack1Tex);
    gl.uniform1i(this.uniforms.uLocalMaskPack1, 5);

    gl.uniform2f(this.uniforms.uScale, scaleX, scaleY);
    gl.uniform2f(this.uniforms.uOffset, offsetX, offsetY);
    gl.uniform1i(this.uniforms.uFlipY, 0);

    bindFilmParamsUniforms(
      gl,
      this.uniforms,
      this.params,
      this.imageWidth,
      this.imageHeight,
      this.lutSize,
      this.cropPreviewMode
    );
    if (this.localMaskTexCount <= 0) {
      gl.uniform1i(this.uniforms.uLocalMaskCount, 0);
    }

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  /**
   * Returns the displayed image rectangle normalized to [0..1] of the canvas
   * (top-left origin), accounting for crop, rotation, and viewport zoom/pan.
   */
  getDisplayImageRect(): { x: number; y: number; w: number; h: number } | null {
    if (
      !this.imageTex ||
      this.imageWidth <= 0 ||
      this.imageHeight <= 0 ||
      this.viewWidth <= 0 ||
      this.viewHeight <= 0
    ) {
      return null;
    }
    const [fitX, fitY] = this.computeFitScale();
    let scaleX = fitX * this.viewport.zoom;
    let scaleY = fitY * this.viewport.zoom;
    let offsetX = (this.viewport.panX * 2) / this.viewWidth;
    let offsetY = -(this.viewport.panY * 2) / this.viewHeight;

    if (this.cropPreviewMode) {
      const layout = computeCropPreviewLayout(
        this.viewWidth,
        this.viewHeight,
        this.imageWidth,
        this.imageHeight,
        this.params
      );
      scaleX = layout.scaleX;
      scaleY = layout.scaleY;
      offsetX = layout.offsetX;
      offsetY = layout.offsetY;
    }

    const w = scaleX;
    const h = scaleY;
    const x = (1 - scaleX + offsetX) * 0.5;
    const y = (1 - scaleY - offsetY) * 0.5;
    return { x, y, w, h };
  }

  /**
   * Synchronously renders the current frame and extracts the displayed image
   * region (resized down to `maxEdge`) for client-side ML segmentation.
   */
  captureDisplayImageData(maxEdge = 1024): ImageData | null {
    if (!this.imageTex || this.imageWidth <= 0 || this.imageHeight <= 0) {
      return null;
    }
    const gl = this.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    if (!canvas) return null;

    this.renderNow();
    const rect = this.getDisplayImageRect();
    if (!rect) return null;

    const sx = Math.max(0, Math.round(rect.x * this.viewWidth));
    const sy = Math.max(0, Math.round(rect.y * this.viewHeight));
    const sw = Math.min(
      this.viewWidth - sx,
      Math.max(1, Math.round(rect.w * this.viewWidth))
    );
    const sh = Math.min(
      this.viewHeight - sy,
      Math.max(1, Math.round(rect.h * this.viewHeight))
    );

    const scale = Math.min(1, maxEdge / Math.max(sw, sh));
    const tw = Math.max(1, Math.round(sw * scale));
    const th = Math.max(1, Math.round(sh * scale));

    const offscreen = document.createElement('canvas');
    offscreen.width = tw;
    offscreen.height = th;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, tw, th);
    return ctx.getImageData(0, 0, tw, th);
  }

  /**
   * Renders the current oriented/cropped frame cleanly (uShowOriginal=1, no LUT,
   * no subject exposure) into an offscreen FBO so AI segmentation always sees
   * ungraded pixels independent of zoom, pan, or exposure adjustments.
   */
  async captureCleanSubjectBlob(
    maxEdge = 1024
  ): Promise<{ blob: Blob; width: number; height: number } | null> {
    if (!this.imageTex || this.imageWidth <= 0 || this.imageHeight <= 0) {
      return null;
    }
    const gl = this.gl;
    const geom = computeFrameGeometry(
      this.imageWidth,
      this.imageHeight,
      this.params,
      false
    );
    const srcW = Math.max(1, geom.effWidth);
    const srcH = Math.max(1, geom.effHeight);
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const tw = Math.max(1, Math.round(srcW * scale));
    const th = Math.max(1, Math.round(srcH * scale));

    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) {
      if (tex) gl.deleteTexture(tex);
      if (fbo) gl.deleteFramebuffer(fbo);
      return null;
    }

    const pixels = new Uint8Array(tw * th * 4);
    try {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        tw,
        th,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null
      );

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0
      );
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        return null;
      }

      gl.viewport(0, 0, tw, th);
      gl.useProgram(this.program);
      gl.bindVertexArray(this.vao);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
      gl.uniform1i(this.uniforms.uImage, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
      gl.uniform1i(this.uniforms.uLutTex, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.subjectMaskTex);
      gl.uniform1i(this.uniforms.uSubjectMaskTex, 2);
      gl.uniform1i(this.uniforms.uHasSubjectMask, 0);
      gl.uniform1f(this.uniforms.uSubjectExposureEv, 0);
      gl.uniform1f(this.uniforms.uBackgroundExposureEv, 0);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.retouchTex);
      gl.uniform1i(this.uniforms.uRetouchTex, 3);
      gl.uniform1i(this.uniforms.uHasRetouch, this.hasRetouchLayer ? 1 : 0);
      gl.uniform1i(this.uniforms.uApplyRetouchOnOriginal, 1);

      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.localMaskPack0Tex);
      gl.uniform1i(this.uniforms.uLocalMaskPack0, 4);

      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.localMaskPack1Tex);
      gl.uniform1i(this.uniforms.uLocalMaskPack1, 5);

      gl.uniform2f(this.uniforms.uScale, 1, 1);
      gl.uniform2f(this.uniforms.uOffset, 0, 0);
      // Flip V so readPixels (bottom-up) outputs top-down image rows
      gl.uniform1i(this.uniforms.uFlipY, 1);

      bindFilmParamsUniforms(
        gl,
        this.uniforms,
        { ...this.params, showOriginal: true },
        this.imageWidth,
        this.imageHeight,
        this.lutSize,
        false
      );

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
      gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } finally {
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = tw;
    outCanvas.height = th;
    try {
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return null;
      const imgData = ctx.createImageData(tw, th);
      imgData.data.set(pixels);
      ctx.putImageData(imgData, 0, 0);

      const encode = (mime: string, quality: number) =>
        new Promise<Blob | null>((resolve) => {
          outCanvas.toBlob(
            (b) => resolve(b && b.size > 0 ? b : null),
            mime,
            quality
          );
        });

      const blob =
        (await encode('image/webp', 0.88)) ?? (await encode('image/jpeg', 0.9));
      if (!blob) return null;
      return { blob, width: tw, height: th };
    } finally {
      outCanvas.width = 0;
      outCanvas.height = 0;
    }
  }

  /**
   * Renders the uncropped, unrotated source frame (srcUv space) cleanly
   * (uShowOriginal=1, no LUT/exposure/grain), optionally including existing
   * Layer 2 retouch edits so multi-pass object removal sees prior cleanups.
   */
  async captureCleanSourceBlob(
    maxEdge = 1536,
    includeRetouch = true
  ): Promise<{ blob: Blob; width: number; height: number } | null> {
    if (!this.imageTex || this.imageWidth <= 0 || this.imageHeight <= 0) {
      return null;
    }
    const gl = this.gl;
    const srcW = Math.max(1, this.imageWidth);
    const srcH = Math.max(1, this.imageHeight);
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const tw = Math.max(1, Math.round(srcW * scale));
    const th = Math.max(1, Math.round(srcH * scale));

    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) {
      if (tex) gl.deleteTexture(tex);
      if (fbo) gl.deleteFramebuffer(fbo);
      return null;
    }

    const pixels = new Uint8Array(tw * th * 4);
    try {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        tw,
        th,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null
      );

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0
      );
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        return null;
      }

      gl.viewport(0, 0, tw, th);
      gl.useProgram(this.program);
      gl.bindVertexArray(this.vao);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
      gl.uniform1i(this.uniforms.uImage, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
      gl.uniform1i(this.uniforms.uLutTex, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.subjectMaskTex);
      gl.uniform1i(this.uniforms.uSubjectMaskTex, 2);
      gl.uniform1i(this.uniforms.uHasSubjectMask, 0);
      gl.uniform1f(this.uniforms.uSubjectExposureEv, 0);
      gl.uniform1f(this.uniforms.uBackgroundExposureEv, 0);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.retouchTex);
      gl.uniform1i(this.uniforms.uRetouchTex, 3);
      gl.uniform1i(
        this.uniforms.uHasRetouch,
        includeRetouch && this.hasRetouchLayer ? 1 : 0
      );
      gl.uniform1i(
        this.uniforms.uApplyRetouchOnOriginal,
        includeRetouch && this.hasRetouchLayer ? 1 : 0
      );

      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.localMaskPack0Tex);
      gl.uniform1i(this.uniforms.uLocalMaskPack0, 4);

      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.localMaskPack1Tex);
      gl.uniform1i(this.uniforms.uLocalMaskPack1, 5);

      gl.uniform2f(this.uniforms.uScale, 1, 1);
      gl.uniform2f(this.uniforms.uOffset, 0, 0);
      gl.uniform1i(this.uniforms.uFlipY, 1);

      const identityLr = createDefaultLightroomAdjustments();
      bindFilmParamsUniforms(
        gl,
        this.uniforms,
        {
          ...this.params,
          showOriginal: true,
          lightroom: identityLr,
        },
        this.imageWidth,
        this.imageHeight,
        this.lutSize,
        true
      );

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
      gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    } finally {
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = tw;
    outCanvas.height = th;
    try {
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return null;
      const imgData = ctx.createImageData(tw, th);
      imgData.data.set(pixels);
      ctx.putImageData(imgData, 0, 0);

      const encode = (mime: string, quality: number) =>
        new Promise<Blob | null>((resolve) => {
          outCanvas.toBlob(
            (b) => resolve(b && b.size > 0 ? b : null),
            mime,
            quality
          );
        });

      const blob =
        (await encode('image/webp', 0.92)) ?? (await encode('image/jpeg', 0.92));
      if (!blob) return null;
      return { blob, width: tw, height: th };
    } finally {
      outCanvas.width = 0;
      outCanvas.height = 0;
    }
  }

  computeHistogram(bins = 48): HistogramData | null {
    if (!this.imageTex || this.imageWidth <= 0 || this.imageHeight <= 0) {
      return null;
    }
    const gl = this.gl;
    const size = 64;

    if (!this.histFbo || !this.histTex) {
      const tex = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!tex || !fbo) return null;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        size,
        size,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      this.histTex = tex;
      this.histFbo = fbo;
      this.histPixels = new Uint8Array(size * size * 4);
    }

    const pixels = this.histPixels;
    if (!pixels) return null;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.histFbo);
    gl.viewport(0, 0, size, size);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(this.uniforms.uImage, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.uniform1i(this.uniforms.uLutTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.subjectMaskTex);
    gl.uniform1i(this.uniforms.uSubjectMaskTex, 2);
    gl.uniform1i(this.uniforms.uHasSubjectMask, this.hasSubjectMask ? 1 : 0);
    gl.uniform1f(this.uniforms.uSubjectExposureEv, this.subjectExposureEv);
    gl.uniform1f(
      this.uniforms.uBackgroundExposureEv,
      this.backgroundExposureEv
    );

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.retouchTex);
    gl.uniform1i(this.uniforms.uRetouchTex, 3);
    gl.uniform1i(this.uniforms.uHasRetouch, this.hasRetouchLayer ? 1 : 0);
    gl.uniform1i(this.uniforms.uApplyRetouchOnOriginal, 0);

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.localMaskPack0Tex);
    gl.uniform1i(this.uniforms.uLocalMaskPack0, 4);

    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.localMaskPack1Tex);
    gl.uniform1i(this.uniforms.uLocalMaskPack1, 5);

    gl.uniform2f(this.uniforms.uScale, 1, 1);
    gl.uniform2f(this.uniforms.uOffset, 0, 0);
    gl.uniform1i(this.uniforms.uFlipY, 0);

    bindFilmParamsUniforms(
      gl,
      this.uniforms,
      this.params,
      this.imageWidth,
      this.imageHeight,
      this.lutSize,
      this.cropPreviewMode
    );
    if (this.localMaskTexCount <= 0) {
      gl.uniform1i(this.uniforms.uLocalMaskCount, 0);
    }

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const rBins = new Array<number>(bins).fill(0);
    const gBins = new Array<number>(bins).fill(0);
    const bBins = new Array<number>(bins).fill(0);
    const lBins = new Array<number>(bins).fill(0);
    const scale = (bins - 1) / 255;

    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      rBins[Math.round(r * scale)] += 1;
      gBins[Math.round(g * scale)] += 1;
      bBins[Math.round(b * scale)] += 1;
      lBins[Math.round(l * scale)] += 1;
    }

    let maxVal = 1;
    for (let i = 0; i < bins; i++) {
      if (rBins[i] > maxVal) maxVal = rBins[i];
      if (gBins[i] > maxVal) maxVal = gBins[i];
      if (bBins[i] > maxVal) maxVal = bBins[i];
      if (lBins[i] > maxVal) maxVal = lBins[i];
    }

    return {
      r: rBins.map((v) => v / maxVal),
      g: gBins.map((v) => v / maxVal),
      b: bBins.map((v) => v / maxVal),
      luma: lBins.map((v) => v / maxVal),
    };
  }

  /**
   * Synchronously reads downscaled sRGB pixels in uncropped srcUv space
   * for client-side Luminance Range, Color Range, and Eyedropper sampling.
   */
  captureCleanSourcePixels(
    maxEdge = 512,
    includeRetouch = true
  ): MaskSampleSource | null {
    if (!this.imageTex || this.imageWidth <= 0 || this.imageHeight <= 0) {
      return null;
    }
    const gl = this.gl;
    const srcW = Math.max(1, this.imageWidth);
    const srcH = Math.max(1, this.imageHeight);
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const tw = Math.max(1, Math.round(srcW * scale));
    const th = Math.max(1, Math.round(srcH * scale));

    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) {
      if (tex) gl.deleteTexture(tex);
      if (fbo) gl.deleteFramebuffer(fbo);
      return null;
    }

    const pixels = new Uint8Array(tw * th * 4);
    try {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        tw,
        th,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null
      );

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0
      );
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        return null;
      }

      gl.viewport(0, 0, tw, th);
      gl.useProgram(this.program);
      gl.bindVertexArray(this.vao);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
      gl.uniform1i(this.uniforms.uImage, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
      gl.uniform1i(this.uniforms.uLutTex, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.subjectMaskTex);
      gl.uniform1i(this.uniforms.uSubjectMaskTex, 2);
      gl.uniform1i(this.uniforms.uHasSubjectMask, 0);
      gl.uniform1f(this.uniforms.uSubjectExposureEv, 0);
      gl.uniform1f(this.uniforms.uBackgroundExposureEv, 0);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.retouchTex);
      gl.uniform1i(this.uniforms.uRetouchTex, 3);
      gl.uniform1i(
        this.uniforms.uHasRetouch,
        includeRetouch && this.hasRetouchLayer ? 1 : 0
      );
      gl.uniform1i(
        this.uniforms.uApplyRetouchOnOriginal,
        includeRetouch && this.hasRetouchLayer ? 1 : 0
      );

      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.localMaskPack0Tex);
      gl.uniform1i(this.uniforms.uLocalMaskPack0, 4);

      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.localMaskPack1Tex);
      gl.uniform1i(this.uniforms.uLocalMaskPack1, 5);

      gl.uniform2f(this.uniforms.uScale, 1, 1);
      gl.uniform2f(this.uniforms.uOffset, 0, 0);
      gl.uniform1i(this.uniforms.uFlipY, 1);

      bindFilmParamsUniforms(
        gl,
        this.uniforms,
        {
          ...this.params,
          showOriginal: true,
          lightroom: createDefaultLightroomAdjustments(),
        },
        this.imageWidth,
        this.imageHeight,
        this.lutSize,
        false
      );

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
      gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return {
        width: tw,
        height: th,
        rgba: new Uint8ClampedArray(pixels.buffer),
      };
    } finally {
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
    }
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const gl = this.gl;
    if (this.imageTex) gl.deleteTexture(this.imageTex);
    if (this.retouchTex) gl.deleteTexture(this.retouchTex);
    if (this.lutTex) gl.deleteTexture(this.lutTex);
    if (this.subjectMaskTex) gl.deleteTexture(this.subjectMaskTex);
    if (this.localMaskPack0Tex) gl.deleteTexture(this.localMaskPack0Tex);
    if (this.localMaskPack1Tex) gl.deleteTexture(this.localMaskPack1Tex);
    if (this.histTex) gl.deleteTexture(this.histTex);
    if (this.histFbo) gl.deleteFramebuffer(this.histFbo);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.vbo);
    gl.deleteProgram(this.program);
  }
}
