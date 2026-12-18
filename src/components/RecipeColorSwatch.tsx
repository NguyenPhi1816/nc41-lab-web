import { FilmStockId, WhiteBalanceMode } from '@/types/film';
import { formatSignedInt } from '@/utils/formatters';

interface RgbTriple {
  r: number;
  g: number;
  b: number;
}

interface FilmStockPalette {
  shadow: RgbTriple;
  mid: RgbTriple;
  highlight: RgbTriple;
  saturation: number;
}

const FILM_STOCK_PALETTES: Record<FilmStockId, FilmStockPalette> = {
  [FilmStockId.PROVIA]: {
    shadow: { r: 28, g: 34, b: 44 },
    mid: { r: 112, g: 124, b: 136 },
    highlight: { r: 224, g: 222, b: 214 },
    saturation: 1.0,
  },
  [FilmStockId.VELVIA]: {
    shadow: { r: 22, g: 30, b: 46 },
    mid: { r: 96, g: 126, b: 108 },
    highlight: { r: 236, g: 214, b: 194 },
    saturation: 1.32,
  },
  [FilmStockId.ASTIA]: {
    shadow: { r: 34, g: 32, b: 42 },
    mid: { r: 134, g: 118, b: 118 },
    highlight: { r: 238, g: 224, b: 212 },
    saturation: 1.08,
  },
  [FilmStockId.CLASSIC_CHROME]: {
    shadow: { r: 32, g: 38, b: 42 },
    mid: { r: 116, g: 118, b: 112 },
    highlight: { r: 218, g: 212, b: 198 },
    saturation: 0.72,
  },
  [FilmStockId.CLASSIC_NEG]: {
    shadow: { r: 24, g: 38, b: 36 },
    mid: { r: 126, g: 112, b: 96 },
    highlight: { r: 234, g: 210, b: 184 },
    saturation: 0.96,
  },
  [FilmStockId.NOSTALGIC_NEG]: {
    shadow: { r: 38, g: 32, b: 26 },
    mid: { r: 146, g: 116, b: 84 },
    highlight: { r: 240, g: 216, b: 174 },
    saturation: 0.98,
  },
  [FilmStockId.REALA_ACE]: {
    shadow: { r: 26, g: 30, b: 36 },
    mid: { r: 118, g: 122, b: 124 },
    highlight: { r: 228, g: 226, b: 220 },
    saturation: 0.94,
  },
  [FilmStockId.ETERNA]: {
    shadow: { r: 34, g: 42, b: 46 },
    mid: { r: 110, g: 118, b: 118 },
    highlight: { r: 204, g: 204, b: 198 },
    saturation: 0.66,
  },
  [FilmStockId.PRO_NEG_HI]: {
    shadow: { r: 28, g: 28, b: 34 },
    mid: { r: 124, g: 118, b: 116 },
    highlight: { r: 226, g: 220, b: 214 },
    saturation: 0.88,
  },
  [FilmStockId.PRO_NEG_STD]: {
    shadow: { r: 38, g: 36, b: 40 },
    mid: { r: 128, g: 124, b: 122 },
    highlight: { r: 220, g: 216, b: 210 },
    saturation: 0.78,
  },
  [FilmStockId.BLEACH_BYPASS]: {
    shadow: { r: 22, g: 24, b: 24 },
    mid: { r: 102, g: 102, b: 96 },
    highlight: { r: 210, g: 206, b: 196 },
    saturation: 0.42,
  },
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function applyColorControls(
  base: RgbTriple,
  options: {
    wbMode: WhiteBalanceMode;
    wbKelvin: number;
    wbShiftRed: number;
    wbShiftBlue: number;
    color: number;
    stockSaturation: number;
    toneBias: number;
  }
): string {
  // Camera WB Kelvin: higher Kelvin warms image (+R, -B), lower Kelvin cools (-R, +B)
  const effectiveKelvin =
    options.wbMode === WhiteBalanceMode.KELVIN ? options.wbKelvin : 5500;
  const kelvinDelta = Math.max(-1, Math.min(1, (effectiveKelvin - 5500) / 3000));

  // Fuji WB shift: R+9 = warmer/redder, B+9 = bluer, B-9 = warmer amber/yellow
  const redNorm = Math.max(-1, Math.min(1, options.wbShiftRed / 9));
  const blueNorm = Math.max(-1, Math.min(1, options.wbShiftBlue / 9));

  let r = base.r + kelvinDelta * 32 + redNorm * 28 - blueNorm * 14 + options.toneBias;
  let g = base.g + kelvinDelta * 6 - redNorm * 6 - blueNorm * 4 + options.toneBias;
  let b = base.b - kelvinDelta * 34 - redNorm * 12 + blueNorm * 30 + options.toneBias;

  // Apply Fuji Color (-4..+4) saturation modulation
  const satFactor = Math.max(
    0.25,
    options.stockSaturation * (1 + Math.max(-4, Math.min(4, options.color)) * 0.1)
  );
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  r = lum + (r - lum) * satFactor;
  g = lum + (g - lum) * satFactor;
  b = lum + (b - lum) * satFactor;

  return `rgb(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)})`;
}

export interface RecipeToneSwatchProps {
  filmStock: FilmStockId;
  wbMode: WhiteBalanceMode;
  wbKelvin: number;
  wbShiftRed: number;
  wbShiftBlue: number;
  color?: number;
  highlightTone?: number;
  shadowTone?: number;
  heightClass?: string;
}

/**
 * Deterministic photographic tone & WB tint ramp derived from Film Simulation,
 * Kelvin temperature, R/B WB shift, and Color saturation.
 */
export function RecipeToneBar({
  filmStock,
  wbMode,
  wbKelvin,
  wbShiftRed,
  wbShiftBlue,
  color = 0,
  highlightTone = 0,
  shadowTone = 0,
  heightClass = 'h-2',
}: RecipeToneSwatchProps) {
  const palette =
    FILM_STOCK_PALETTES[filmStock] ?? FILM_STOCK_PALETTES[FilmStockId.CLASSIC_NEG];

  const shadowColor = applyColorControls(palette.shadow, {
    wbMode,
    wbKelvin,
    wbShiftRed,
    wbShiftBlue,
    color,
    stockSaturation: palette.saturation,
    toneBias: -shadowTone * 4,
  });

  const midColor = applyColorControls(palette.mid, {
    wbMode,
    wbKelvin,
    wbShiftRed,
    wbShiftBlue,
    color,
    stockSaturation: palette.saturation,
    toneBias: 0,
  });

  const highlightColor = applyColorControls(palette.highlight, {
    wbMode,
    wbKelvin,
    wbShiftRed,
    wbShiftBlue,
    color,
    stockSaturation: palette.saturation,
    toneBias: highlightTone * 3,
  });

  return (
    <div
      className={`w-full overflow-hidden rounded-full border border-white/10 ${heightClass}`}
      style={{
        background: `linear-gradient(90deg, ${shadowColor} 0%, ${midColor} 52%, ${highlightColor} 100%)`,
      }}
      aria-hidden="true"
    />
  );
}

interface WbShiftMiniGridProps {
  wbShiftRed: number;
  wbShiftBlue: number;
}

/**
 * Compact Fujifilm-style R/B White Balance Shift coordinate reticle (-9..+9).
 */
export function WbShiftMiniGrid({
  wbShiftRed,
  wbShiftBlue,
}: WbShiftMiniGridProps) {
  const clampedR = Math.max(-9, Math.min(9, Math.round(wbShiftRed)));
  const clampedB = Math.max(-9, Math.min(9, Math.round(wbShiftBlue)));
  // X axis: -9 (Cyan) -> +9 (Red); Y axis: +9 (Blue, top) -> -9 (Amber/Yellow, bottom)
  const xPercent = ((clampedR + 9) / 18) * 100;
  const yPercent = ((9 - clampedB) / 18) * 100;

  return (
    <div className="flex items-center gap-3">
      <div
        className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[#2E2E2E]"
        style={{
          background:
            'radial-gradient(circle at 85% 50%, rgba(220,75,65,0.28), transparent 62%), radial-gradient(circle at 15% 50%, rgba(65,185,180,0.24), transparent 62%), radial-gradient(circle at 50% 15%, rgba(72,132,230,0.28), transparent 62%), radial-gradient(circle at 50% 85%, rgba(228,176,58,0.28), transparent 62%), #0B0B0B',
        }}
        aria-label={`WB Shift Red ${formatSignedInt(clampedR)} Blue ${formatSignedInt(clampedB)}`}
      >
        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-white/15" />
        <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-white/15" />
        <span
          className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black bg-white shadow"
          style={{ left: `${xPercent}%`, top: `${yPercent}%` }}
        />
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="font-mono-tech text-xs font-semibold tabular-nums text-white">
          R{formatSignedInt(clampedR)} B{formatSignedInt(clampedB)}
        </span>
        <span className="text-[11px] text-[#8E8E8E]">
          {clampedR === 0 && clampedB === 0
            ? 'Trung tính'
            : `${clampedR > 0 ? 'Ấm đỏ' : clampedR < 0 ? 'Mát cyan' : 'Cân bằng R'} · ${clampedB > 0 ? 'Lạnh xanh' : clampedB < 0 ? 'Vàng hổ phách' : 'Cân bằng B'}`}
        </span>
      </div>
    </div>
  );
}
