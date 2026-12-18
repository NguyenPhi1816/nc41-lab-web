import type { ParsedCubeLut } from './cubeLutParser';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './filmShaders';
import { floatToHalf } from './halfFloat';
import type { DecodedRawBuffer } from './rawDecoder.types';
import {
  DEFAULT_FILM_PARAMS,
  DYNAMIC_RANGE_META,
  EFFECT_STRENGTH_META,
  GRAIN_MODE_META,
  GRAIN_SIZE_META,
  WHITE_BALANCE_META,
  type EditorViewport,
  type FilmParams,
} from '@/types/film';

export interface FilmShaderUniforms {
  uScale: WebGLUniformLocation | null;
  uOffset: WebGLUniformLocation | null;
  uFlipY: WebGLUniformLocation | null;
  uImage: WebGLUniformLocation | null;
  uLutTex: WebGLUniformLocation | null;
  uTexelSize: WebGLUniformLocation | null;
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
    uLutTex: loc('uLutTex'),
    uTexelSize: loc('uTexelSize'),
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
  };

  return { program, uniforms };
}

export function bindFilmParamsUniforms(
  gl: WebGL2RenderingContext,
  u: FilmShaderUniforms,
  params: FilmParams,
  imageWidth: number,
  imageHeight: number,
  lutSize: number
): void {
  gl.uniform2f(
    u.uTexelSize,
    1.0 / Math.max(imageWidth, 1),
    1.0 / Math.max(imageHeight, 1)
  );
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
  private lutTex: WebGLTexture | null = null;

  private imageWidth = 0;
  private imageHeight = 0;
  private lutSize = 0;
  private viewWidth = 1;
  private viewHeight = 1;
  private rafId: number | null = null;

  private params: FilmParams = { ...DEFAULT_FILM_PARAMS };
  private viewport: EditorViewport = { zoom: 1, panX: 0, panY: 0 };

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
    this.scheduleRender();
  }

  private computeFitScale(): [number, number] {
    if (this.imageWidth <= 0 || this.imageHeight <= 0) return [1, 1];
    const imgAspect = this.imageWidth / this.imageHeight;
    const viewAspect = this.viewWidth / this.viewHeight;
    return imgAspect > viewAspect
      ? [1, viewAspect / imgAspect]
      : [imgAspect / viewAspect, 1];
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
    const scaleX = fitX * this.viewport.zoom;
    const scaleY = fitY * this.viewport.zoom;
    const offsetX = (this.viewport.panX * 2) / this.viewWidth;
    const offsetY = -(this.viewport.panY * 2) / this.viewHeight;

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(this.uniforms.uImage, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex);
    gl.uniform1i(this.uniforms.uLutTex, 1);

    gl.uniform2f(this.uniforms.uScale, scaleX, scaleY);
    gl.uniform2f(this.uniforms.uOffset, offsetX, offsetY);
    gl.uniform1i(this.uniforms.uFlipY, 0);

    bindFilmParamsUniforms(
      gl,
      this.uniforms,
      this.params,
      this.imageWidth,
      this.imageHeight,
      this.lutSize
    );

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    const gl = this.gl;
    if (this.imageTex) gl.deleteTexture(this.imageTex);
    if (this.lutTex) gl.deleteTexture(this.lutTex);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.vbo);
    gl.deleteProgram(this.program);
  }
}
