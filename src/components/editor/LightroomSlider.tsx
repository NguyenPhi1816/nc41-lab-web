import { useMemo, useRef, useState } from 'react';

const THUMB_PAD = 7;

interface LightroomSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue?: number;
  gradient?: string;
  compact?: boolean;
  formatValue?: (v: number) => string;
  onPreview?: (v: number) => void;
  onCommit: (v: number) => void;
}

export function LightroomSlider({
  label,
  value,
  min,
  max,
  step,
  defaultValue = 0,
  gradient,
  compact = false,
  formatValue,
  onPreview,
  onCommit,
}: LightroomSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [draftState, setDraftState] = useState<{
    baseVal: number;
    val: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const snapValue = useMemo(() => {
    return (raw: number) => {
      const clamped = Math.min(Math.max(raw, min), max);
      const steps = Math.round((clamped - min) / step);
      const snapped = min + steps * step;
      return Math.min(Math.max(Number(snapped.toFixed(4)), min), max);
    };
  }, [min, max, step]);

  const activeVal =
    draftState && draftState.baseVal === value ? draftState.val : value;
  const range = Math.max(max - min, 1e-6);
  const ratio = Math.min(Math.max((activeVal - min) / range, 0), 1);
  const zeroRatio = Math.min(Math.max((defaultValue - min) / range, 0), 1);

  const isModified = Math.abs(activeVal - defaultValue) > step * 0.25;
  const display = formatValue
    ? formatValue(activeVal)
    : activeVal > 0 && min < 0
      ? `+${Math.round(activeVal)}`
      : `${Math.round(activeVal)}`;

  const gestureRef = useRef({
    active: false,
    dragging: false,
    startX: 0,
    startY: 0,
    latestVal: value,
    lastTapAt: 0,
    lastReadoutTapAt: 0,
  });

  const clientXToVal = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return activeVal;
    const rect = el.getBoundingClientRect();
    const usable = Math.max(1, rect.width - THUMB_PAD * 2);
    const norm = Math.min(
      Math.max((clientX - rect.left - THUMB_PAD) / usable, 0),
      1
    );
    return snapValue(min + norm * range);
  };

  const resetToDefault = () => {
    setDraftState(null);
    onCommit(defaultValue);
  };

  const handleReadoutClick = () => {
    const now = Date.now();
    if (now - gestureRef.current.lastReadoutTapAt < 320) {
      gestureRef.current.lastReadoutTapAt = 0;
      resetToDefault();
    } else {
      gestureRef.current.lastReadoutTapAt = now;
    }
  };

  const fillLeftPct = Math.min(zeroRatio, ratio) * 100;
  const fillWidthPct = Math.abs(ratio - zeroRatio) * 100;

  const trackElement = (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={activeVal}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          onCommit(snapValue(activeVal + step));
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          onCommit(snapValue(activeVal - step));
        } else if (e.key === 'Home' || e.key === '0') {
          e.preventDefault();
          resetToDefault();
        }
      }}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        gestureRef.current.active = true;
        gestureRef.current.dragging = false;
        gestureRef.current.startX = e.clientX;
        gestureRef.current.startY = e.clientY;
        gestureRef.current.latestVal = activeVal;
      }}
      onPointerMove={(e) => {
        if (!gestureRef.current.active) return;
        const dx = e.clientX - gestureRef.current.startX;
        const dy = e.clientY - gestureRef.current.startY;
        if (!gestureRef.current.dragging) {
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
            gestureRef.current.active = false;
            setIsDragging(false);
            return;
          }
          if (Math.abs(dx) < 4) return;
          gestureRef.current.dragging = true;
          setIsDragging(true);
        }

        const nextVal = clientXToVal(e.clientX);
        if (nextVal !== gestureRef.current.latestVal) {
          gestureRef.current.latestVal = nextVal;
          setDraftState({ baseVal: value, val: nextVal });
          if (onPreview) {
            onPreview(nextVal);
          } else {
            onCommit(nextVal);
          }
        }
      }}
      onPointerUp={(e) => {
        if (!gestureRef.current.active) return;
        const wasDragging = gestureRef.current.dragging;
        const finalVal = gestureRef.current.latestVal;
        gestureRef.current.active = false;
        gestureRef.current.dragging = false;
        setIsDragging(false);

        if (wasDragging) {
          setDraftState(null);
          onCommit(finalVal);
        } else {
          const now = Date.now();
          if (now - gestureRef.current.lastTapAt < 300) {
            gestureRef.current.lastTapAt = 0;
            resetToDefault();
          } else {
            gestureRef.current.lastTapAt = now;
            const tappedVal = clientXToVal(e.clientX);
            setDraftState(null);
            onCommit(tappedVal);
          }
        }
      }}
      onPointerCancel={() => {
        gestureRef.current.active = false;
        gestureRef.current.dragging = false;
        setIsDragging(false);
        setDraftState(null);
      }}
      className={`relative flex w-full cursor-pointer touch-pan-y select-none items-center focus-visible:outline-none ${
        compact ? 'h-7' : 'h-8'
      }`}
    >
      <div
        className="pointer-events-none relative mx-[7px] h-[3px] w-full overflow-hidden rounded-full"
        style={{ background: gradient ?? '#2B2B2B' }}
      >
        {!gradient && fillWidthPct > 0.2 && (
          <div
            className="absolute inset-y-0 rounded-full bg-white"
            style={{
              left: `${fillLeftPct}%`,
              width: `${fillWidthPct}%`,
            }}
          />
        )}
      </div>

      {zeroRatio > 0.02 && zeroRatio < 0.98 && (
        <div
          className="pointer-events-none absolute top-1/2 h-2.5 w-px -translate-y-1/2 bg-white/45"
          style={{
            left: `calc(${THUMB_PAD}px + ${zeroRatio} * (100% - ${THUMB_PAD * 2}px))`,
          }}
        />
      )}

      <div
        className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black bg-white transition-all duration-100 ${
          isDragging
            ? 'h-[18px] w-[18px] shadow-[0_0_0_5px_rgba(255,255,255,0.16)]'
            : 'h-4 w-4 shadow-[0_1px_4px_rgba(0,0,0,0.65)]'
        }`}
        style={{
          left: `calc(${THUMB_PAD}px + ${ratio} * (100% - ${THUMB_PAD * 2}px))`,
        }}
      />
    </div>
  );

  if (compact) {
    return (
      <div className="flex items-center gap-3">
        <span
          className={`shrink-0 text-xs transition-colors ${
            isDragging || isModified
              ? 'font-medium text-white'
              : 'text-[#9A9A9A]'
          }`}
        >
          {label}
        </span>
        <div className="min-w-0 flex-1">{trackElement}</div>
        <button
          type="button"
          onClick={handleReadoutClick}
          onDoubleClick={resetToDefault}
          className={`font-mono-tech w-11 shrink-0 text-right text-xs tabular-nums transition-colors ${
            isDragging || isModified
              ? 'font-medium text-white'
              : 'text-[#9A9A9A]'
          }`}
          title="Nhấn đúp để đặt lại"
        >
          {display}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col py-0.5">
      <div className="flex items-center justify-between gap-2">
        <span
          className={`truncate text-xs transition-colors ${
            isDragging || isModified
              ? 'font-medium text-white'
              : 'text-[#A3A3A3]'
          }`}
        >
          {label}
        </span>

        <button
          type="button"
          onClick={handleReadoutClick}
          onDoubleClick={resetToDefault}
          className={`font-mono-tech shrink-0 text-xs tabular-nums transition-colors ${
            isDragging || isModified
              ? 'font-medium text-white'
              : 'text-[#7A7A7A]'
          }`}
          title="Nhấn đúp để đặt lại"
        >
          {display}
        </button>
      </div>
      {trackElement}
    </div>
  );
}
