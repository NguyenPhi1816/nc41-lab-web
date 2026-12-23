import type { HistogramData } from '@/types/film';

interface HistogramOverlayProps {
  data: HistogramData | null;
}

function buildAreaPath(values: number[], width: number, height: number): string {
  if (values.length === 0) return '';
  const stepX = width / Math.max(values.length - 1, 1);
  let d = `M 0 ${height}`;
  for (let i = 0; i < values.length; i++) {
    const x = i * stepX;
    const y = height - Math.min(1, Math.max(0, values[i])) * (height - 2);
    d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  d += ` L ${width} ${height} Z`;
  return d;
}

export function HistogramOverlay({ data }: HistogramOverlayProps) {
  if (!data) return null;

  const w = 128;
  const h = 42;

  return (
    <div
      className="pointer-events-none overflow-hidden rounded-xl border border-white/12 bg-black/72 px-2 py-1.5 backdrop-blur-md"
      aria-label="Biểu đồ màu RGB"
    >
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        className="block overflow-visible"
      >
        {/* Subtle vertical exposure zone guides */}
        <line
          x1={w * 0.25}
          y1={0}
          x2={w * 0.25}
          y2={h}
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={1}
        />
        <line
          x1={w * 0.5}
          y1={0}
          x2={w * 0.5}
          y2={h}
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={1}
        />
        <line
          x1={w * 0.75}
          y1={0}
          x2={w * 0.75}
          y2={h}
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={1}
        />

        <path
          d={buildAreaPath(data.r, w, h)}
          fill="rgba(239, 68, 68, 0.36)"
          style={{ mixBlendMode: 'screen' }}
        />
        <path
          d={buildAreaPath(data.g, w, h)}
          fill="rgba(34, 197, 94, 0.36)"
          style={{ mixBlendMode: 'screen' }}
        />
        <path
          d={buildAreaPath(data.b, w, h)}
          fill="rgba(59, 130, 246, 0.38)"
          style={{ mixBlendMode: 'screen' }}
        />
        <path
          d={buildAreaPath(data.luma, w, h)}
          fill="rgba(255, 255, 255, 0.16)"
          stroke="rgba(255, 255, 255, 0.55)"
          strokeWidth={0.9}
        />
      </svg>
    </div>
  );
}
