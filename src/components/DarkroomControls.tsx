import { useEffect, useMemo, useRef, useState } from 'react';

const THUMB_PADDING = 7;
const TRACK_HEIGHT = 28;

interface SteppedRulerSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue?: number;
  tickStride?: number;
  formatValue?: (v: number) => string;
  onPreview?: (v: number) => void;
  onCommit: (v: number) => void;
}

export function SteppedRulerSlider({
  label,
  value,
  min,
  max,
  step,
  defaultValue = 0,
  tickStride,
  formatValue,
  onPreview,
  onCommit,
}: SteppedRulerSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(260);
  const [draftIdx, setDraftIdx] = useState<number | null>(null);

  const stepsCount = useMemo(
    () => Math.max(1, Math.round((max - min) / step)),
    [min, max, step]
  );

  // Auto-stride dense ranges (like Kelvin 2500..10000 step 100 -> 75 steps)
  const resolvedStride = useMemo(() => {
    if (tickStride && tickStride > 0) return tickStride;
    return stepsCount > 30 ? Math.ceil(stepsCount / 18) : 1;
  }, [stepsCount, tickStride]);

  const currentIdx = useMemo(() => {
    const raw = Math.round((value - min) / step);
    return Math.min(Math.max(raw, 0), stepsCount);
  }, [value, min, step, stepsCount]);

  useEffect(() => {
    setDraftIdx(null);
  }, [currentIdx]);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    setTrackWidth(Math.max(1, el.clientWidth));
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setTrackWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const idxToValue = (idx: number) => {
    const clamped = Math.min(Math.max(idx, 0), stepsCount);
    return Math.min(Math.max(min + clamped * step, min), max);
  };

  const activeIdx = draftIdx ?? currentIdx;
  const activeValue = idxToValue(activeIdx);
  const display = formatValue ? formatValue(activeValue) : String(activeValue);

  const usableWidth = Math.max(1, trackWidth - THUMB_PADDING * 2);
  const thumbX = THUMB_PADDING + (activeIdx / stepsCount) * usableWidth;

  const ticks = useMemo(() => {
    const list: { left: number; isZero: boolean }[] = [];
    for (let i = 0; i <= stepsCount; i++) {
      const tickVal = min + i * step;
      const isZero = Math.abs(tickVal - defaultValue) < step * 0.25;
      if (!isZero && i % resolvedStride !== 0 && i !== stepsCount) continue;
      const x = THUMB_PADDING + (i / stepsCount) * usableWidth;
      list.push({ left: x, isZero });
    }
    return list;
  }, [defaultValue, min, resolvedStride, step, stepsCount, usableWidth]);

  const gestureRef = useRef({
    active: false,
    dragging: false,
    startX: 0,
    startY: 0,
    startIdx: 0,
    latestIdx: 0,
    lastTapAt: 0,
  });

  const handleReset = () => {
    setDraftIdx(null);
    onCommit(defaultValue);
  };

  const handleReadoutTap = () => {
    const now = Date.now();
    if (now - gestureRef.current.lastTapAt < 300) {
      gestureRef.current.lastTapAt = 0;
      handleReset();
    } else {
      gestureRef.current.lastTapAt = now;
    }
  };

  return (
    <div className="flex flex-col gap-1.5 py-1">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-white">{label}</span>
        <button
          type="button"
          onClick={handleReadoutTap}
          className="font-mono-tech py-0.5 pl-2 text-xs font-medium tabular-nums text-white"
          title="Nhấn đúp để đặt lại"
        >
          {display}
        </button>
      </div>

      <div
        ref={trackRef}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          gestureRef.current.active = true;
          gestureRef.current.dragging = false;
          gestureRef.current.startX = e.clientX;
          gestureRef.current.startY = e.clientY;
          gestureRef.current.startIdx = activeIdx;
          gestureRef.current.latestIdx = activeIdx;
        }}
        onPointerMove={(e) => {
          if (!gestureRef.current.active) return;
          const dx = e.clientX - gestureRef.current.startX;
          const dy = e.clientY - gestureRef.current.startY;
          if (!gestureRef.current.dragging) {
            if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
              gestureRef.current.active = false;
              return;
            }
            if (Math.abs(dx) < 5) return;
            gestureRef.current.dragging = true;
          }

          const deltaSteps = (dx / usableWidth) * stepsCount;
          const nextIdx = Math.min(
            Math.max(Math.round(gestureRef.current.startIdx + deltaSteps), 0),
            stepsCount
          );
          if (nextIdx !== gestureRef.current.latestIdx) {
            gestureRef.current.latestIdx = nextIdx;
            setDraftIdx(nextIdx);
            const nextVal = idxToValue(nextIdx);
            if (onPreview) {
              onPreview(nextVal);
            } else {
              onCommit(nextVal);
            }
          }
        }}
        onPointerUp={() => {
          if (!gestureRef.current.active) return;
          const wasDragging = gestureRef.current.dragging;
          const finalIdx = gestureRef.current.latestIdx;
          gestureRef.current.active = false;
          gestureRef.current.dragging = false;

          if (wasDragging) {
            setDraftIdx(null);
            onCommit(idxToValue(finalIdx));
          } else {
            const now = Date.now();
            if (now - gestureRef.current.lastTapAt < 300) {
              gestureRef.current.lastTapAt = 0;
              handleReset();
            } else {
              gestureRef.current.lastTapAt = now;
            }
          }
        }}
        onPointerCancel={() => {
          gestureRef.current.active = false;
          gestureRef.current.dragging = false;
          setDraftIdx(null);
        }}
        style={{ height: TRACK_HEIGHT }}
        className="relative w-full touch-pan-y select-none"
      >
        {/* Center Hairline */}
        <div
          style={{
            left: THUMB_PADDING,
            right: THUMB_PADDING,
            top: (TRACK_HEIGHT - 1) / 2,
          }}
          className="pointer-events-none absolute h-px bg-[#262626]"
        />

        {/* Tick Marks */}
        {ticks.map((tick, idx) => (
          <div
            key={idx}
            style={{
              left: tick.left - 0.5,
              height: tick.isZero ? 16 : 8,
              top: (TRACK_HEIGHT - (tick.isZero ? 16 : 8)) / 2,
              backgroundColor: tick.isZero
                ? '#FFFFFF'
                : 'rgba(122, 122, 122, 0.6)',
            }}
            className="pointer-events-none absolute w-px"
          />
        ))}

        {/* Thumb Halo + Core */}
        <div
          style={{
            left: 0,
            top: (TRACK_HEIGHT - 14) / 2,
            transform: `translateX(${thumbX - 7}px)`,
          }}
          className="pointer-events-none absolute flex h-[14px] w-[14px] items-center justify-center rounded-full bg-black"
        >
          <div className="h-3 w-3 rounded-full bg-white" />
        </div>
      </div>
    </div>
  );
}

interface SegmentedRowProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}

export function SegmentedRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedRowProps<T>) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="shrink-0 text-xs font-medium text-[#B8B8B8]">
        {label}
      </span>
      <div className="flex rounded-lg border border-[#262626] bg-[#121212] p-0.5">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className={`font-mono-tech min-h-[34px] rounded-md px-3 py-1 text-xs transition-colors active:scale-95 ${
                active
                  ? 'bg-white font-semibold text-black'
                  : 'text-[#8A8A8A] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface WbShiftPadProps {
  red: number;
  blue: number;
  onChange: (red: number, blue: number) => void;
  compact?: boolean;
}

function getWbDotColor(r: number, b: number): string {
  // r in [-9..9], b in [-9..9]
  const nr = r / 9; // -1 (Green/Cyan) .. +1 (Red/Magenta)
  const nb = b / 9; // -1 (Yellow/Amber) .. +1 (Blue)
  const mag = Math.min(1, Math.hypot(nr, nb));
  if (mag < 0.01) return 'rgb(255, 255, 255)';

  // Fujifilm WB shift color mapping: +R=Red, -R=Green/Cyan, +B=Blue, -B=Yellow
  const redCh = 255 * Math.max(0, 1 + nr * 0.15 - Math.max(0, -nr) * 0.85 - Math.max(0, nb) * 0.55);
  const greenCh = 255 * Math.max(0, 1 - Math.max(0, nr) * 0.85 - Math.max(0, nb) * 0.35 + Math.max(0, -nr) * 0.15);
  const blueCh = 255 * Math.max(0, 1 + nb * 0.2 - Math.max(0, -nb) * 0.85 - Math.max(0, -nr) * 0.25);

  // Blend from pure white at center toward vivid hue at edges
  const sat = Math.pow(mag, 0.85);
  const rr = Math.round(255 * (1 - sat) + redCh * sat);
  const gg = Math.round(255 * (1 - sat) + greenCh * sat);
  const bb = Math.round(255 * (1 - sat) + blueCh * sat);
  return `rgb(${rr}, ${gg}, ${bb})`;
}

export function WbShiftPad({ red, blue, onChange, compact = false }: WbShiftPadProps) {
  const padRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastTapAt: 0,
    lastTapReadoutAt: 0,
  });

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const nextR = Math.round((nx * 2 - 1) * 9);
    const nextB = Math.round((1 - ny * 2) * 9);
    onChange(nextR, nextB);
  };

  const rows = useMemo(
    () => Array.from({ length: 19 }, (_, i) => 9 - i), // +9 top .. -9 bottom
    []
  );
  const cols = useMemo(
    () => Array.from({ length: 19 }, (_, i) => i - 9), // -9 left .. +9 right
    []
  );

  // Center of each cell in 19x19 grid: ((idx + 0.5) / 19) * 100%
  const selLeftPct = ((red + 9 + 0.5) / 19) * 100;
  const selTopPct = ((9 - blue + 0.5) / 19) * 100;

  if (compact) {
    return (
      <div className="flex items-center justify-center gap-5 py-0.5">
        <div
          ref={padRef}
          onPointerDown={(e) => {
            (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
            gestureRef.current.active = true;
            gestureRef.current.moved = false;
            gestureRef.current.startX = e.clientX;
            gestureRef.current.startY = e.clientY;
          }}
          onPointerMove={(e) => {
            if (!gestureRef.current.active) return;
            const dist = Math.hypot(
              e.clientX - gestureRef.current.startX,
              e.clientY - gestureRef.current.startY
            );
            if (dist > 6) {
              gestureRef.current.moved = true;
              updateFromPointer(e.clientX, e.clientY);
            }
          }}
          onPointerUp={(e) => {
            if (!gestureRef.current.active) return;
            const wasMoved = gestureRef.current.moved;
            gestureRef.current.active = false;
            gestureRef.current.moved = false;

            if (!wasMoved) {
              const now = Date.now();
              if (now - gestureRef.current.lastTapAt < 350) {
                gestureRef.current.lastTapAt = 0;
                onChange(0, 0);
              } else {
                gestureRef.current.lastTapAt = now;
                updateFromPointer(e.clientX, e.clientY);
              }
            }
          }}
          onPointerCancel={() => {
            gestureRef.current.active = false;
            gestureRef.current.moved = false;
          }}
          className="relative aspect-square w-[144px] shrink-0 touch-none select-none overflow-hidden rounded-2xl border border-white/[0.12] bg-black p-1.5"
        >
          {/* Crosshair lines passing through (0, 0) */}
          <div className="pointer-events-none absolute inset-x-1.5 top-1/2 h-px -translate-y-1/2 bg-white/75" />
          <div className="pointer-events-none absolute inset-y-1.5 left-1/2 w-px -translate-x-1/2 bg-white/75" />

          {/* 19x19 Colored Dot Matrix */}
          <div className="grid h-full w-full grid-cols-19 grid-rows-19 place-items-center">
            {rows.map((b) =>
              cols.map((r) => (
                <span
                  key={`${r},${b}`}
                  style={{ backgroundColor: getWbDotColor(r, b) }}
                  className="h-[2.5px] w-[2.5px] rounded-[0.5px]"
                />
              ))
            )}
          </div>

          {/* Hollow White Square Selector */}
          <div
            style={{ left: `${selLeftPct}%`, top: `${selTopPct}%` }}
            className="pointer-events-none absolute h-[11px] w-[11px] -translate-x-1/2 -translate-y-1/2 border-[1.5px] border-white"
          />
        </div>

        <div className="flex min-w-[116px] flex-col items-start gap-2">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-[#9A9A9A]">Dịch chuyển WB</span>
            <span className="font-mono-tech text-base font-semibold tabular-nums text-white">
              R{red > 0 ? `+${red}` : red} · B{blue > 0 ? `+${blue}` : blue}
            </span>
          </div>

          <span className="text-xs leading-tight text-[#7A7A7A]">
            Kéo hoặc chạm đúp để về tâm
          </span>

          {(red !== 0 || blue !== 0) && (
            <button
              type="button"
              onClick={() => onChange(0, 0)}
              className="flex min-h-[34px] items-center justify-center rounded-full bg-white/[0.1] px-3 text-xs font-medium text-white transition-all hover:bg-white/[0.16] active:scale-95"
            >
              Đặt về 0/0
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 py-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-white">Dịch chuyển WB</span>
        <button
          type="button"
          onClick={() => {
            const now = Date.now();
            if (now - gestureRef.current.lastTapReadoutAt < 350) {
              gestureRef.current.lastTapReadoutAt = 0;
              onChange(0, 0);
            } else {
              gestureRef.current.lastTapReadoutAt = now;
            }
          }}
          className="font-mono-tech py-0.5 pl-2 text-xs tabular-nums text-white"
          title="Nhấn đúp để đặt lại"
        >
          R{red > 0 ? `+${red}` : red} · B{blue > 0 ? `+${blue}` : blue}
        </button>
      </div>

      <div
        ref={padRef}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          gestureRef.current.active = true;
          gestureRef.current.moved = false;
          gestureRef.current.startX = e.clientX;
          gestureRef.current.startY = e.clientY;
        }}
        onPointerMove={(e) => {
          if (!gestureRef.current.active) return;
          const dist = Math.hypot(
            e.clientX - gestureRef.current.startX,
            e.clientY - gestureRef.current.startY
          );
          if (dist > 6) {
            gestureRef.current.moved = true;
            updateFromPointer(e.clientX, e.clientY);
          }
        }}
        onPointerUp={(e) => {
          if (!gestureRef.current.active) return;
          const wasMoved = gestureRef.current.moved;
          gestureRef.current.active = false;
          gestureRef.current.moved = false;

          if (!wasMoved) {
            const now = Date.now();
            if (now - gestureRef.current.lastTapAt < 350) {
              gestureRef.current.lastTapAt = 0;
              onChange(0, 0);
            } else {
              gestureRef.current.lastTapAt = now;
              updateFromPointer(e.clientX, e.clientY);
            }
          }
        }}
        onPointerCancel={() => {
          gestureRef.current.active = false;
          gestureRef.current.moved = false;
        }}
        className="relative mx-auto aspect-square w-full max-w-[270px] touch-none select-none overflow-hidden rounded-xl border border-[#262626] bg-black p-1.5"
      >
        {/* Crosshair lines passing through (0, 0) */}
        <div className="pointer-events-none absolute inset-x-1.5 top-1/2 h-px -translate-y-1/2 bg-white/75" />
        <div className="pointer-events-none absolute inset-y-1.5 left-1/2 w-px -translate-x-1/2 bg-white/75" />

        {/* 19x19 Colored Dot Matrix */}
        <div className="grid h-full w-full grid-cols-19 grid-rows-19 place-items-center">
          {rows.map((b) =>
            cols.map((r) => (
              <span
                key={`${r},${b}`}
                style={{ backgroundColor: getWbDotColor(r, b) }}
                className="h-[3px] w-[3px] rounded-[0.5px]"
              />
            ))
          )}
        </div>

        {/* Hollow White Square Selector */}
        <div
          style={{ left: `${selLeftPct}%`, top: `${selTopPct}%` }}
          className="pointer-events-none absolute h-[13px] w-[13px] -translate-x-1/2 -translate-y-1/2 border-[1.5px] border-white"
        />
      </div>
    </div>
  );
}
