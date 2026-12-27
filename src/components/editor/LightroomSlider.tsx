import { useMemo, useRef, useState } from 'react';

const THUMB_PAD = 10;

interface LightroomSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue?: number;
  gradient?: string;
  compact?: boolean;
  variant?: 'default' | 'compact' | 'large';
  hideHeader?: boolean;
  formatValue?: (v: number) => string;
  onPreview?: (v: number) => void;
  onCommit: (v: number) => void;
}

function triggerCenterHaptic() {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(6);
    } catch {
      // ignore unsupported vibration errors
    }
  }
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
  variant,
  hideHeader = false,
  formatValue,
  onPreview,
  onCommit,
}: LightroomSliderProps) {
  const resolvedVariant = variant ?? (compact ? 'compact' : 'default');
  const isLarge = resolvedVariant === 'large';
  const isCompact = resolvedVariant === 'compact';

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
    captured: false,
    pointerId: -1,
    pointerType: 'touch',
    startX: 0,
    startY: 0,
    latestVal: value,
    wasAtDefault: Math.abs(value - defaultValue) <= step * 0.25,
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
    triggerCenterHaptic();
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

  const releaseCaptureSafely = (el: HTMLDivElement, pointerId: number) => {
    if (!gestureRef.current.captured) return;
    gestureRef.current.captured = false;
    try {
      if (el.hasPointerCapture(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch {
      // ignore if already released
    }
  };

  const isBipolar = min < 0 && defaultValue > min && defaultValue < max;
  const fillAnchorRatio = isBipolar ? zeroRatio : 0;
  const fillLeftPct = Math.min(fillAnchorRatio, ratio) * 100;
  const fillWidthPct = Math.abs(ratio - fillAnchorRatio) * 100;
  const thumbLeftStyle = `calc(${THUMB_PAD}px + ${ratio} * (100% - ${THUMB_PAD * 2}px))`;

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
        gestureRef.current.active = true;
        gestureRef.current.dragging = false;
        gestureRef.current.captured = false;
        gestureRef.current.pointerId = e.pointerId;
        gestureRef.current.pointerType = e.pointerType || 'touch';
        gestureRef.current.startX = e.clientX;
        gestureRef.current.startY = e.clientY;
        gestureRef.current.latestVal = activeVal;
        gestureRef.current.wasAtDefault =
          Math.abs(activeVal - defaultValue) <= step * 0.25;

        // Only capture immediately for mouse; touch waits until horizontal drag wins
        if (e.pointerType === 'mouse') {
          try {
            (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
            gestureRef.current.captured = true;
          } catch {
            // ignore
          }
        }
      }}
      onPointerMove={(e) => {
        const g = gestureRef.current;
        if (!g.active || g.pointerId !== e.pointerId) return;
        const dx = e.clientX - g.startX;
        const dy = e.clientY - g.startY;
        if (!g.dragging) {
          const isTouch = g.pointerType !== 'mouse';
          const cancelDy = isTouch ? 8 : 10;
          const lockDx = isTouch ? 8 : 4;
          if (Math.abs(dy) > cancelDy && Math.abs(dy) > Math.abs(dx)) {
            g.active = false;
            setIsDragging(false);
            releaseCaptureSafely(e.currentTarget as HTMLDivElement, e.pointerId);
            return;
          }
          if (
            Math.abs(dx) < lockDx ||
            (isTouch && Math.abs(dx) <= Math.abs(dy) * 1.25)
          ) {
            return;
          }
          g.dragging = true;
          setIsDragging(true);
          if (!g.captured) {
            try {
              (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              g.captured = true;
            } catch {
              // ignore
            }
          }
        }

        const nextVal = clientXToVal(e.clientX);
        if (nextVal !== g.latestVal) {
          const isNowAtDefault = Math.abs(nextVal - defaultValue) <= step * 0.25;
          if (isNowAtDefault && !g.wasAtDefault) {
            triggerCenterHaptic();
          }
          g.wasAtDefault = isNowAtDefault;
          g.latestVal = nextVal;
          setDraftState({ baseVal: value, val: nextVal });
          if (onPreview) {
            onPreview(nextVal);
          } else {
            onCommit(nextVal);
          }
        }
      }}
      onPointerUp={(e) => {
        const g = gestureRef.current;
        if (!g.active || g.pointerId !== e.pointerId) return;
        const wasDragging = g.dragging;
        const finalVal = g.latestVal;
        const isMouse = g.pointerType === 'mouse';
        g.active = false;
        g.dragging = false;
        setIsDragging(false);
        releaseCaptureSafely(e.currentTarget as HTMLDivElement, e.pointerId);

        if (wasDragging) {
          setDraftState(null);
          onCommit(finalVal);
        } else {
          const now = Date.now();
          if (now - g.lastTapAt < 300) {
            g.lastTapAt = 0;
            resetToDefault();
          } else {
            g.lastTapAt = now;
            // Avoid accidental jump-to-tap on touchscreens while scrolling vertically
            if (isMouse) {
              const tappedVal = clientXToVal(e.clientX);
              setDraftState(null);
              onCommit(tappedVal);
            }
          }
        }
      }}
      onPointerCancel={(e) => {
        gestureRef.current.active = false;
        gestureRef.current.dragging = false;
        setIsDragging(false);
        setDraftState(null);
        releaseCaptureSafely(e.currentTarget as HTMLDivElement, e.pointerId);
      }}
      className={`relative flex w-full cursor-pointer select-none items-center focus-visible:outline-none ${
        isLarge ? 'h-12 touch-none' : isCompact ? 'h-10 touch-pan-y' : 'h-11 touch-pan-y'
      }`}
    >
      <div
        className={`pointer-events-none relative mx-[10px] w-full overflow-hidden rounded-full ${
          isLarge ? 'h-[4px]' : 'h-[3px]'
        }`}
        style={{ background: gradient ?? 'rgba(255,255,255,0.16)' }}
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
          className={`pointer-events-none absolute top-1/2 w-px -translate-y-1/2 bg-white/50 ${
            isLarge ? 'h-3.5' : 'h-2.5'
          }`}
          style={{
            left: `calc(${THUMB_PAD}px + ${zeroRatio} * (100% - ${THUMB_PAD * 2}px))`,
          }}
        />
      )}

      {/* Floating readout bubble while dragging so thumb never hides the value */}
      {isDragging && (
        <div
          className="font-mono-tech pointer-events-none absolute -top-6 -translate-x-1/2 rounded-full border border-white/15 bg-black/90 px-2 py-0.5 text-xs font-medium tabular-nums text-white shadow-lg"
          style={{ left: thumbLeftStyle }}
        >
          {display}
        </div>
      )}

      <div
        className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black bg-white transition-[width,height,box-shadow] duration-100 ${
          isLarge
            ? isDragging
              ? 'h-6 w-6 shadow-[0_0_0_7px_rgba(255,255,255,0.16)]'
              : 'h-[22px] w-[22px] shadow-[0_2px_6px_rgba(0,0,0,0.7)]'
            : isDragging
              ? 'h-[22px] w-[22px] shadow-[0_0_0_6px_rgba(255,255,255,0.15)]'
              : 'h-[18px] w-[18px] shadow-[0_1px_4px_rgba(0,0,0,0.65)]'
        }`}
        style={{ left: thumbLeftStyle }}
      />
    </div>
  );

  if (isCompact) {
    return (
      <div className="flex items-center gap-2.5">
        <span
          className={`shrink-0 text-xs transition-colors ${
            isDragging || isModified
              ? 'font-medium text-white'
              : 'text-[#A3A3A3]'
          }`}
        >
          {label}
        </span>
        <div className="min-w-0 flex-1">{trackElement}</div>
        <button
          type="button"
          onClick={handleReadoutClick}
          onDoubleClick={resetToDefault}
          className={`font-mono-tech flex min-h-[36px] min-w-[48px] shrink-0 items-center justify-end text-right text-xs tabular-nums transition-colors ${
            isDragging || isModified
              ? 'font-medium text-white'
              : 'text-[#A3A3A3]'
          }`}
          title="Nhấn đúp để đặt lại"
        >
          {display}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {!hideHeader && (
        <div className="flex items-center justify-between gap-2 px-1">
          <span
            className={`truncate transition-colors ${
              isLarge ? 'text-sm' : 'text-xs'
            } ${
              isDragging || isModified
                ? 'font-medium text-white'
                : 'text-[#B8B8B8]'
            }`}
          >
            {label}
          </span>

          <button
            type="button"
            onClick={handleReadoutClick}
            onDoubleClick={resetToDefault}
            className={`font-mono-tech flex min-h-[32px] min-w-[52px] shrink-0 items-center justify-end text-xs tabular-nums transition-colors ${
              isDragging || isModified
                ? 'font-medium text-white'
                : 'text-[#8A8A8A]'
            }`}
            title="Nhấn đúp để đặt lại"
          >
            {display}
          </button>
        </div>
      )}
      {trackElement}
    </div>
  );
}
