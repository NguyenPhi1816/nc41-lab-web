import type { CubeLutInfo } from '@/types/film';

export interface ParsedCubeLut extends CubeLutInfo {
  rgbaData: Float32Array;
}

const lutCache = new Map<string, ParsedCubeLut>();

export function parseCubeLut(
  content: string,
  fallbackName: string,
  expectsLinear = false
): ParsedCubeLut {
  let title = fallbackName;
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  let data: Float32Array | null = null;
  let writeIdx = 0;

  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const upper = line.toUpperCase();
    if (upper.startsWith('TITLE')) {
      const extracted = line.slice(5).trim().replace(/^"|"$/g, '');
      if (extracted) title = extracted;
    } else if (upper.startsWith('LUT_3D_SIZE')) {
      const parts = line.split(/\s+/);
      size = Number.parseInt(parts[1] ?? '0', 10) || 0;
      if (size > 1) {
        data = new Float32Array(size * size * size * 4);
      }
    } else if (upper.startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/);
      if (parts.length >= 4) {
        domainMin = [
          Number.parseFloat(parts[1]),
          Number.parseFloat(parts[2]),
          Number.parseFloat(parts[3]),
        ];
      }
    } else if (upper.startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/);
      if (parts.length >= 4) {
        domainMax = [
          Number.parseFloat(parts[1]),
          Number.parseFloat(parts[2]),
          Number.parseFloat(parts[3]),
        ];
      }
    } else {
      const first = line[0];
      if ((first >= '0' && first <= '9') || first === '-' || first === '.') {
        if (!data || writeIdx + 3 >= data.length) continue;
        const parts = line.split(/\s+/);
        if (parts.length >= 3) {
          data[writeIdx++] = Number.parseFloat(parts[0]);
          data[writeIdx++] = Number.parseFloat(parts[1]);
          data[writeIdx++] = Number.parseFloat(parts[2]);
          data[writeIdx++] = 1.0;
        }
      }
    }
  }

  if (!data || size < 2 || writeIdx !== size * size * size * 4) {
    throw new Error(
      `Invalid .cube LUT "${fallbackName}" (size=${size}, entries=${writeIdx / 4})`
    );
  }

  return {
    name: title,
    size,
    rgbaData: data,
    domainMin,
    domainMax,
    isLinearInputDefault: expectsLinear,
  };
}

export async function fetchAndParseCubeLut(
  assetPath: string,
  fallbackName?: string
): Promise<ParsedCubeLut> {
  const cached = lutCache.get(assetPath);
  if (cached) return cached;

  const res = await fetch(assetPath);
  if (!res.ok) {
    throw new Error(`Failed to fetch LUT "${assetPath}": HTTP ${res.status}`);
  }
  const text = await res.text();
  const name = fallbackName ?? assetPath.split('/').pop() ?? 'LUT';
  const expectsLinear = assetPath.toLowerCase().includes('linear');
  const parsed = parseCubeLut(text, name, expectsLinear);
  lutCache.set(assetPath, parsed);
  return parsed;
}
