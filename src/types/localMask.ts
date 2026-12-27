export const MAX_LOCAL_MASKS = 8;

export type LocalMaskToolType =
  | 'linear'
  | 'radial'
  | 'brush'
  | 'polygon'
  | 'luminance'
  | 'color';

export type LocalMaskOperation = 'add' | 'subtract';

export interface MaskPoint {
  /** Normalized source image UV [0..1] */
  x: number;
  y: number;
}

export interface LinearGradientComponent {
  id: string;
  type: 'linear';
  op: LocalMaskOperation;
  /** Start point (100% mask intensity) in srcUv [0..1] */
  x1: number;
  y1: number;
  /** End point (0% mask intensity) in srcUv [0..1] */
  x2: number;
  y2: number;
}

export interface RadialGradientComponent {
  id: string;
  type: 'radial';
  op: LocalMaskOperation;
  /** Center in srcUv [0..1] */
  cx: number;
  cy: number;
  /** Horizontal & vertical radii in srcUv [0.01..1.5] */
  rx: number;
  ry: number;
  /** Rotation in radians */
  rotation: number;
  /** Edge softness [0..100] */
  feather: number;
}

export interface BrushStroke {
  /** 'add' paints mask (Tô), 'subtract' erases mask (Xóa) */
  op?: LocalMaskOperation;
  points: MaskPoint[];
  /** Brush radius normalized to the source image's longest edge */
  radiusNorm: number;
  /** Edge softness [0..100] */
  feather: number;
  /** Stroke opacity / flow [5..100] */
  flow: number;
}

export interface BrushMaskComponent {
  id: string;
  type: 'brush';
  op: LocalMaskOperation;
  /** Grouped brush strokes belonging to this single Brush component (Lightroom-style) */
  strokes?: BrushStroke[];
  /** Legacy single-stroke fields retained for backward compatibility */
  points: MaskPoint[];
  /** Brush radius normalized to the source image's longest edge */
  radiusNorm: number;
  /** Edge softness [0..100] */
  feather: number;
  /** Stroke opacity / flow [5..100] */
  flow: number;
}

export interface PolygonMaskComponent {
  id: string;
  type: 'polygon';
  op: LocalMaskOperation;
  points: MaskPoint[];
  /** Edge softness [0..100] */
  feather: number;
}

export interface LuminanceRangeComponent {
  id: string;
  type: 'luminance';
  op: LocalMaskOperation;
  /** Minimum target luminance [0..1] */
  minLuma: number;
  /** Maximum target luminance [0..1] */
  maxLuma: number;
  /** Range transition softness [0..100] */
  feather: number;
}

export interface ColorRangeComponent {
  id: string;
  type: 'color';
  op: LocalMaskOperation;
  /** Sampled marker position in srcUv [0..1] */
  sampleX: number;
  sampleY: number;
  /** Target sRGB color [0..1] */
  targetR: number;
  targetG: number;
  targetB: number;
  /** Refine / color distance tolerance [5..100] */
  tolerance: number;
  /** Edge softness [0..100] */
  feather: number;
}

export type LocalMaskComponent =
  | LinearGradientComponent
  | RadialGradientComponent
  | BrushMaskComponent
  | PolygonMaskComponent
  | LuminanceRangeComponent
  | ColorRangeComponent;

export interface LocalMaskAdjustments {
  // Light
  exposure: number; // -4.0 .. +4.0 EV
  contrast: number; // -100 .. +100
  highlights: number; // -100 .. +100
  shadows: number; // -100 .. +100
  whites: number; // -100 .. +100
  blacks: number; // -100 .. +100
  // Color
  temp: number; // -100 .. +100
  tint: number; // -100 .. +100
  saturation: number; // -100 .. +100
  // Effects / Detail
  clarity: number; // -100 .. +100
  dehaze: number; // -100 .. +100
  sharpness: number; // 0 .. +100
}

export interface LocalMaskLayer {
  id: string;
  name: string;
  enabled: boolean;
  inverted: boolean;
  components: LocalMaskComponent[];
  adjustments: LocalMaskAdjustments;
}

export interface PackedLocalMasksBuffer {
  width: number;
  height: number;
  count: number;
  /** RGBA8 packed texture for masks 0..3 (length = width * height * 4) */
  pack0: Uint8Array;
  /** RGBA8 packed texture for masks 4..7 (length = width * height * 4), null when count <= 4 */
  pack1: Uint8Array | null;
  /** Individual 8-bit grayscale masks [0..255] aligned to enabled mask slots */
  perMaskAlpha: Uint8Array[];
  /** Corresponding mask layer IDs in slot order */
  maskIds: string[];
}

export function createDefaultLocalMaskAdjustments(
  overrides?: Partial<LocalMaskAdjustments>
): LocalMaskAdjustments {
  return {
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    temp: 0,
    tint: 0,
    saturation: 0,
    clarity: 0,
    dehaze: 0,
    sharpness: 0,
    ...overrides,
  };
}

export function hasLocalMaskAdjustments(adj: LocalMaskAdjustments): boolean {
  return (
    Math.abs(adj.exposure) >= 0.005 ||
    Math.abs(adj.contrast) >= 0.5 ||
    Math.abs(adj.highlights) >= 0.5 ||
    Math.abs(adj.shadows) >= 0.5 ||
    Math.abs(adj.whites) >= 0.5 ||
    Math.abs(adj.blacks) >= 0.5 ||
    Math.abs(adj.temp) >= 0.5 ||
    Math.abs(adj.tint) >= 0.5 ||
    Math.abs(adj.saturation) >= 0.5 ||
    Math.abs(adj.clarity) >= 0.5 ||
    Math.abs(adj.dehaze) >= 0.5 ||
    adj.sharpness >= 0.5
  );
}

export function getActiveLocalMasks(masks?: LocalMaskLayer[]): LocalMaskLayer[] {
  if (!Array.isArray(masks) || masks.length === 0) return [];
  return masks
    .filter((m) => m.enabled && m.components.length > 0)
    .slice(0, MAX_LOCAL_MASKS);
}
