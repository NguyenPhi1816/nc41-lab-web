import {
  Brush,
  Check,
  Circle,
  Contrast,
  Copy,
  Droplets,
  Eraser,
  Eye,
  EyeOff,
  MoveVertical,
  Pentagon,
  Pipette,
  Plus,
  SlidersHorizontal,
  Sparkles,
  SunMedium,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';

import { BottomSheet } from '@/components/BottomSheet';
import {
  hasLocalMaskAdjustments,
  MAX_LOCAL_MASKS,
  type LocalMaskComponent,
  type LocalMaskLayer,
  type LocalMaskOperation,
  type LocalMaskToolType,
} from '@/types/localMask';

type LeftControlKind =
  | 'brush-size'
  | 'brush-feather'
  | 'brush-flow'
  | 'feather'
  | 'luminance'
  | 'color'
  | null;

interface MaskCanvasHudProps {
  masks: LocalMaskLayer[];
  activeMask: LocalMaskLayer | null;
  activeComponent: LocalMaskComponent | null;
  pickerOpen: boolean;
  showOverlay: boolean;
  hideLeftRail: boolean;
  brushDraftMode: 'new' | 'edit' | null;
  brushStrokeOp: LocalMaskOperation;
  brushDraftHasStrokes: boolean;
  brushSize: number;
  brushFeather: number;
  brushFlow: number;
  polygonFeather: number;
  isPolygonDrafting: boolean;
  onSelectMask: (maskId: string) => void;
  onOpenPicker: () => void;
  onClosePicker: () => void;
  onPickTool: (tool: LocalMaskToolType) => void;
  onToggleOverlay: () => void;
  onToggleInvertMask: () => void;
  onToggleEnableMask: () => void;
  onDuplicateMask: () => void;
  onDeleteMask: () => void;
  onPreviewComponentPatch: (
    componentId: string,
    patch: Partial<LocalMaskComponent>
  ) => void;
  onCommitComponentPatch: (
    componentId: string,
    patch: Partial<LocalMaskComponent>
  ) => void;
  onBrushStrokeOpChange: (op: LocalMaskOperation) => void;
  onCommitBrushDraft: () => void;
  onCancelBrushDraft: () => void;
  onBrushSizeChange: (size: number) => void;
  onBrushFeatherChange: (feather: number) => void;
  onBrushFlowChange: (flow: number) => void;
  onPolygonFeatherChange: (feather: number) => void;
}

const TOOL_OPTIONS: readonly {
  type: LocalMaskToolType;
  label: string;
  desc: string;
  icon: typeof Brush;
}[] = [
  {
    type: 'linear',
    label: 'Tuyến tính',
    desc: 'Chuyển tiếp thẳng',
    icon: MoveVertical,
  },
  {
    type: 'radial',
    label: 'Hình tròn',
    desc: 'Elip mềm biên',
    icon: Circle,
  },
  {
    type: 'brush',
    label: 'Cọ vẽ',
    desc: 'Tô / xóa tự do',
    icon: Brush,
  },
  {
    type: 'polygon',
    label: 'Đa giác',
    desc: 'Chấm cạnh thẳng',
    icon: Pentagon,
  },
  {
    type: 'luminance',
    label: 'Khoảng sáng',
    desc: 'Theo độ sáng',
    icon: SunMedium,
  },
  {
    type: 'color',
    label: 'Khoảng màu',
    desc: 'Chấm ống hút',
    icon: Pipette,
  },
];

const VERTICAL_THUMB_PAD = 9;

interface VerticalHudSliderProps {
  label: string;
  ariaLabel?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  formatValue: (v: number) => string;
  onPreview?: (v: number) => void;
  onCommit: (v: number) => void;
}

function VerticalHudSlider({
  label,
  ariaLabel,
  value,
  min,
  max,
  step,
  defaultValue,
  formatValue,
  onPreview,
  onCommit,
}: VerticalHudSliderProps) {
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

  const gestureRef = useRef({
    active: false,
    pointerId: -1,
    latestVal: value,
    lastTapAt: 0,
    lastReadoutTapAt: 0,
  });

  const clientYToVal = (clientY: number): number => {
    const el = trackRef.current;
    if (!el) return activeVal;
    const rect = el.getBoundingClientRect();
    const usable = Math.max(1, rect.height - VERTICAL_THUMB_PAD * 2);
    const norm = Math.min(
      Math.max((rect.bottom - VERTICAL_THUMB_PAD - clientY) / usable, 0),
      1
    );
    return snapValue(min + norm * range);
  };

  const resetToDefault = () => {
    setDraftState(null);
    onCommit(defaultValue);
  };

  const thumbBottomStyle = `calc(${VERTICAL_THUMB_PAD}px + ${ratio} * (100% - ${VERTICAL_THUMB_PAD * 2}px))`;

  return (
    <div className="flex w-12 flex-col items-center gap-1.5 select-none">
      <button
        type="button"
        onClick={() => {
          const now = Date.now();
          if (now - gestureRef.current.lastReadoutTapAt < 320) {
            gestureRef.current.lastReadoutTapAt = 0;
            resetToDefault();
          } else {
            gestureRef.current.lastReadoutTapAt = now;
          }
        }}
        title="Chạm đúp để đặt lại"
        className="w-full cursor-pointer truncate text-center text-xs font-semibold tabular-nums text-white"
      >
        {formatValue(activeVal)}
      </button>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel ?? label}
        aria-orientation="vertical"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={activeVal}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onCommit(snapValue(activeVal + step));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onCommit(snapValue(activeVal - step));
          } else if (e.key === 'Home' || e.key === '0') {
            e.preventDefault();
            resetToDefault();
          }
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          const now = Date.now();
          if (now - gestureRef.current.lastTapAt < 280) {
            gestureRef.current.lastTapAt = 0;
            gestureRef.current.active = false;
            setIsDragging(false);
            resetToDefault();
            return;
          }
          gestureRef.current.lastTapAt = now;

          const nextVal = clientYToVal(e.clientY);
          gestureRef.current.active = true;
          gestureRef.current.pointerId = e.pointerId;
          gestureRef.current.latestVal = nextVal;
          setIsDragging(true);
          setDraftState({ baseVal: value, val: nextVal });
          onPreview?.(nextVal);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          const g = gestureRef.current;
          if (!g.active || g.pointerId !== e.pointerId) return;
          const nextVal = clientYToVal(e.clientY);
          if (nextVal !== g.latestVal) {
            g.latestVal = nextVal;
            setDraftState({ baseVal: value, val: nextVal });
            onPreview?.(nextVal);
          }
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          const g = gestureRef.current;
          if (!g.active || g.pointerId !== e.pointerId) return;
          g.active = false;
          setIsDragging(false);
          setDraftState(null);
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {
            // ignore
          }
          onCommit(g.latestVal);
        }}
        onPointerCancel={(e) => {
          e.stopPropagation();
          const g = gestureRef.current;
          if (!g.active || g.pointerId !== e.pointerId) return;
          g.active = false;
          setIsDragging(false);
          setDraftState(null);
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {
            // ignore
          }
          onCommit(g.latestVal);
        }}
        className="relative flex h-36 w-9 cursor-ns-resize touch-none items-center justify-center rounded-full focus:outline-none focus-visible:ring-1 focus-visible:ring-white/50"
      >
        <div
          className="relative w-1 overflow-hidden rounded-full bg-white/25"
          style={{ height: `calc(100% - ${VERTICAL_THUMB_PAD * 2}px)` }}
        >
          <div
            className="absolute inset-x-0 bottom-0 rounded-full bg-white"
            style={{ height: `${ratio * 100}%` }}
          />
        </div>
        <div
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 translate-y-1/2 rounded-full bg-white shadow-md transition-transform ${
            isDragging ? 'h-5 w-5 scale-105 ring-4 ring-white/25' : 'h-4 w-4'
          }`}
          style={{ bottom: thumbBottomStyle }}
        />
      </div>

      <span className="text-center text-xs font-medium text-white/75">
        {label}
      </span>
    </div>
  );
}

function formatUnsigned(v: number): string {
  return `${Math.round(v)}`;
}

export function MaskCanvasHud({
  masks,
  activeMask,
  activeComponent,
  pickerOpen,
  showOverlay,
  hideLeftRail,
  brushDraftMode,
  brushStrokeOp,
  brushDraftHasStrokes,
  brushSize,
  brushFeather,
  brushFlow,
  polygonFeather,
  isPolygonDrafting,
  onSelectMask,
  onOpenPicker,
  onClosePicker,
  onPickTool,
  onToggleOverlay,
  onToggleInvertMask,
  onToggleEnableMask,
  onDuplicateMask,
  onDeleteMask,
  onPreviewComponentPatch,
  onCommitComponentPatch,
  onBrushStrokeOpChange,
  onCommitBrushDraft,
  onCancelBrushDraft,
  onBrushSizeChange,
  onBrushFeatherChange,
  onBrushFlowChange,
  onPolygonFeatherChange,
}: MaskCanvasHudProps) {
  const [menuOpenForId, setMenuOpenForId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [openLeftControl, setOpenLeftControl] =
    useState<LeftControlKind>(null);

  const stopCanvasPointer = (e: React.PointerEvent) => {
    e.stopPropagation();
  };

  const stopCanvasWheel = (e: React.WheelEvent) => {
    e.stopPropagation();
  };

  const hudPointerProps = {
    onPointerDown: stopCanvasPointer,
    onPointerMove: stopCanvasPointer,
    onPointerUp: stopCanvasPointer,
    onPointerCancel: stopCanvasPointer,
    onWheel: stopCanvasWheel,
  };

  const isMenuOpen = Boolean(activeMask && menuOpenForId === activeMask.id);
  const confirmDeleteIndex = confirmDeleteId
    ? masks.findIndex((m) => m.id === confirmDeleteId)
    : -1;
  const confirmDeleteMask =
    confirmDeleteIndex >= 0 ? masks[confirmDeleteIndex] : null;
  const isBrushActive =
    brushDraftMode !== null || activeComponent?.type === 'brush';

  const toggleLeft = (kind: Exclude<LeftControlKind, null>) => {
    setMenuOpenForId(null);
    setOpenLeftControl((cur) => (cur === kind ? null : kind));
  };

  return (
    <>
      {/* 1. Floating RIGHT Mask Stack (always keeps '+' accessible even when 0 masks) */}
      {(masks.length > 0 || (brushDraftMode !== 'new' && !isPolygonDrafting)) && (
        <div
          {...hudPointerProps}
          className="absolute right-3 top-3 z-20 flex cursor-default items-start gap-2"
        >
          {isMenuOpen && activeMask && (
            <div className="editor-panel-enter flex w-44 flex-col gap-0.5 rounded-2xl border border-white/[0.12] bg-[#141414]/95 p-1.5 shadow-2xl backdrop-blur-2xl">
              <div className="flex items-center justify-between px-2 py-1">
                <span className="text-xs font-semibold text-white">
                  Mask {masks.findIndex((m) => m.id === activeMask.id) + 1}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpenForId(null);
                    setConfirmDeleteId(null);
                  }}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-[#A3A3A3] hover:text-white"
                  aria-label="Đóng menu"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  onToggleInvertMask();
                  setMenuOpenForId(null);
                }}
                className="flex h-8 items-center justify-between rounded-xl px-2 text-xs text-[#E5E5E5] hover:bg-white/[0.08]"
              >
                <span className="flex items-center gap-2">
                  <Contrast className="h-3.5 w-3.5 text-[#E5A93C]" />
                  <span>Đảo ngược</span>
                </span>
                {activeMask.inverted && (
                  <Check className="h-3.5 w-3.5 text-[#E5A93C]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleEnableMask();
                  setMenuOpenForId(null);
                }}
                className="flex h-8 items-center gap-2 rounded-xl px-2 text-xs text-[#E5E5E5] hover:bg-white/[0.08]"
              >
                {activeMask.enabled ? (
                  <Eye className="h-3.5 w-3.5 text-[#A3A3A3]" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5 text-[#E5A93C]" />
                )}
                <span>
                  {activeMask.enabled ? 'Tạm ẩn Mask' : 'Bật lại Mask'}
                </span>
              </button>

              {masks.length < MAX_LOCAL_MASKS && (
                <button
                  type="button"
                  onClick={() => {
                    onDuplicateMask();
                    setMenuOpenForId(null);
                  }}
                  className="flex h-8 items-center gap-2 rounded-xl px-2 text-xs text-[#E5E5E5] hover:bg-white/[0.08]"
                >
                  <Copy className="h-3.5 w-3.5 text-[#A3A3A3]" />
                  <span>Nhân bản</span>
                </button>
              )}

              <div className="my-0.5 h-px bg-white/[0.07]" />

              <button
                type="button"
                onClick={() => {
                  setMenuOpenForId(null);
                  setConfirmDeleteId(activeMask.id);
                }}
                className="flex h-9 items-center gap-2 rounded-xl px-2 text-xs text-[#FF6B6B] hover:bg-[#FF6B6B]/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa Mask</span>
              </button>
            </div>
          )}

          <div className="flex flex-col items-center gap-1.5 rounded-full border border-white/[0.12] bg-black/55 p-1 shadow-xl backdrop-blur-xl">
            {masks.map((m, idx) => {
              const isSelected = activeMask?.id === m.id;
              const isModified = hasLocalMaskAdjustments(m.adjustments);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setOpenLeftControl(null);
                    if (isSelected) {
                      setMenuOpenForId((cur) => (cur === m.id ? null : m.id));
                      setConfirmDeleteId(null);
                    } else {
                      setMenuOpenForId(null);
                      onSelectMask(m.id);
                    }
                  }}
                  className={`relative flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold transition-all active:scale-90 ${
                    isSelected
                      ? 'bg-[#E5A93C] text-black shadow-md'
                      : 'bg-white/[0.08] text-white/85 hover:bg-white/[0.15]'
                  } ${!m.enabled ? 'opacity-40 line-through' : ''}`}
                  title={`Mask ${idx + 1} (chạm lại để tùy chọn)`}
                  aria-label={`Mask ${idx + 1}`}
                >
                  <span>M{idx + 1}</span>
                  {isModified && (
                    <span
                      className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${
                        isSelected ? 'bg-black' : 'bg-[#E5A93C]'
                      }`}
                    />
                  )}
                </button>
              );
            })}

            {masks.length < MAX_LOCAL_MASKS && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpenForId(null);
                  setOpenLeftControl(null);
                  onOpenPicker();
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-black transition-all active:scale-90"
                title="Tạo Mask mới"
                aria-label="Tạo Mask mới"
              >
                <Plus className="h-4 w-4" strokeWidth={2.2} />
              </button>
            )}

            {masks.length > 0 && (
              <>
                <div className="my-0.5 h-px w-5 bg-white/15" />

                <button
                  type="button"
                  onClick={onToggleOverlay}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-all active:scale-90 ${
                    showOverlay
                      ? 'bg-[#EF4444]/25 text-[#EF4444]'
                      : 'text-white/65 hover:text-white'
                  }`}
                  title={showOverlay ? 'Ẩn lớp phủ đỏ' : 'Hiện lớp phủ đỏ'}
                  aria-label={showOverlay ? 'Ẩn lớp phủ đỏ' : 'Hiện lớp phủ đỏ'}
                >
                  {showOverlay ? (
                    <Eye className="h-4 w-4" />
                  ) : (
                    <EyeOff className="h-4 w-4" />
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* 2. Floating LEFT Tool Controls */}
      {!hideLeftRail && (isBrushActive || activeComponent) && (
        <div
          {...hudPointerProps}
          className="absolute left-3 top-1/2 z-20 flex -translate-y-1/2 cursor-default items-center gap-2"
        >
          {isBrushActive && (
            <div className="flex flex-col items-center gap-1.5 rounded-full border border-white/[0.12] bg-black/55 p-1 shadow-xl backdrop-blur-xl">
              <button
                type="button"
                onClick={() => toggleLeft('brush-size')}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-all active:scale-90 ${
                  openLeftControl === 'brush-size'
                    ? 'bg-white text-black'
                    : 'text-white/85 hover:bg-white/[0.12]'
                }`}
                title="Cỡ cọ"
                aria-label="Cỡ cọ"
              >
                <Circle className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => toggleLeft('brush-feather')}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-all active:scale-90 ${
                  openLeftControl === 'brush-feather'
                    ? 'bg-white text-black'
                    : 'text-white/85 hover:bg-white/[0.12]'
                }`}
                title="Mềm biên cọ"
                aria-label="Mềm biên cọ"
              >
                <Sparkles className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => toggleLeft('brush-flow')}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-all active:scale-90 ${
                  openLeftControl === 'brush-flow'
                    ? 'bg-white text-black'
                    : 'text-white/85 hover:bg-white/[0.12]'
                }`}
                title="Độ đậm cọ"
                aria-label="Độ đậm cọ"
              >
                <Droplets className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {!isBrushActive &&
            (activeComponent?.type === 'radial' ||
              activeComponent?.type === 'polygon') && (
              <div className="flex flex-col items-center rounded-full border border-white/[0.12] bg-black/55 p-1 shadow-xl backdrop-blur-xl">
                <button
                  type="button"
                  onClick={() => toggleLeft('feather')}
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-all active:scale-90 ${
                    openLeftControl === 'feather'
                      ? 'bg-white text-black'
                      : 'text-white/85 hover:bg-white/[0.12]'
                  }`}
                  title="Mềm biên"
                  aria-label="Mềm biên"
                >
                  <Sparkles className="h-4 w-4" />
                </button>
              </div>
            )}

          {!isBrushActive && activeComponent?.type === 'luminance' && (
            <div className="flex flex-col items-center rounded-full border border-white/[0.12] bg-black/55 p-1 shadow-xl backdrop-blur-xl">
              <button
                type="button"
                onClick={() => toggleLeft('luminance')}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-all active:scale-90 ${
                  openLeftControl === 'luminance'
                    ? 'bg-white text-black'
                    : 'text-[#E5A93C] hover:bg-white/[0.12]'
                }`}
                title="Chỉnh khoảng sáng"
                aria-label="Chỉnh khoảng sáng"
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>
            </div>
          )}

          {!isBrushActive && activeComponent?.type === 'color' && (
            <div className="flex flex-col items-center rounded-full border border-white/[0.12] bg-black/55 p-1 shadow-xl backdrop-blur-xl">
              <button
                type="button"
                onClick={() => toggleLeft('color')}
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-all active:scale-90 ${
                  openLeftControl === 'color' ? 'ring-2 ring-white' : ''
                }`}
                title="Chỉnh khoảng màu"
                aria-label="Chỉnh khoảng màu"
              >
                <span
                  className="h-6 w-6 rounded-full border-2 border-white shadow"
                  style={{
                    backgroundColor: `rgb(${Math.round(activeComponent.targetR * 255)}, ${Math.round(activeComponent.targetG * 255)}, ${Math.round(activeComponent.targetB * 255)})`,
                  }}
                />
              </button>
            </div>
          )}

          {openLeftControl === 'brush-size' && isBrushActive && (
            <div className="editor-panel-enter rounded-2xl border border-white/[0.12] bg-[#141414]/92 px-1.5 py-2.5 shadow-2xl backdrop-blur-2xl">
              <VerticalHudSlider
                label="Cỡ cọ"
                ariaLabel="Cỡ cọ"
                value={brushSize}
                min={12}
                max={140}
                step={2}
                defaultValue={48}
                formatValue={(v) => `${Math.round(v)}px`}
                onPreview={onBrushSizeChange}
                onCommit={onBrushSizeChange}
              />
            </div>
          )}

          {openLeftControl === 'brush-feather' && isBrushActive && (
            <div className="editor-panel-enter rounded-2xl border border-white/[0.12] bg-[#141414]/92 px-1.5 py-2.5 shadow-2xl backdrop-blur-2xl">
              <VerticalHudSlider
                label="Mềm"
                ariaLabel="Mềm biên cọ"
                value={brushFeather}
                min={0}
                max={100}
                step={1}
                defaultValue={50}
                formatValue={formatUnsigned}
                onPreview={onBrushFeatherChange}
                onCommit={onBrushFeatherChange}
              />
            </div>
          )}

          {openLeftControl === 'brush-flow' && isBrushActive && (
            <div className="editor-panel-enter rounded-2xl border border-white/[0.12] bg-[#141414]/92 px-1.5 py-2.5 shadow-2xl backdrop-blur-2xl">
              <VerticalHudSlider
                label="Đậm"
                ariaLabel="Độ đậm cọ"
                value={brushFlow}
                min={10}
                max={100}
                step={5}
                defaultValue={100}
                formatValue={(v) => `${Math.round(v)}%`}
                onPreview={onBrushFlowChange}
                onCommit={onBrushFlowChange}
              />
            </div>
          )}

          {openLeftControl === 'feather' &&
            activeComponent &&
            (activeComponent.type === 'radial' ||
              activeComponent?.type === 'polygon') && (
              <div className="editor-panel-enter rounded-2xl border border-white/[0.12] bg-[#141414]/92 px-1.5 py-2.5 shadow-2xl backdrop-blur-2xl">
                <VerticalHudSlider
                  label="Mềm"
                  ariaLabel="Mềm biên"
                  value={
                    activeComponent.type === 'polygon' && isPolygonDrafting
                      ? polygonFeather
                      : activeComponent.feather
                  }
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={activeComponent.type === 'radial' ? 50 : 25}
                  formatValue={formatUnsigned}
                  onPreview={(v) => {
                    if (activeComponent.type === 'polygon') {
                      onPolygonFeatherChange(v);
                    }
                    if (
                      activeComponent.type === 'radial' ||
                      !isPolygonDrafting
                    ) {
                      onPreviewComponentPatch(activeComponent.id, {
                        feather: v,
                      });
                    }
                  }}
                  onCommit={(v) => {
                    if (activeComponent.type === 'polygon') {
                      onPolygonFeatherChange(v);
                    }
                    if (
                      activeComponent.type === 'radial' ||
                      !isPolygonDrafting
                    ) {
                      onCommitComponentPatch(activeComponent.id, {
                        feather: v,
                      });
                    }
                  }}
                />
              </div>
            )}

          {openLeftControl === 'luminance' &&
            activeComponent?.type === 'luminance' && (
              <div className="editor-panel-enter flex flex-row items-center gap-1 rounded-2xl border border-white/[0.12] bg-[#141414]/92 px-1.5 py-2.5 shadow-2xl backdrop-blur-2xl">
                <VerticalHudSlider
                  label="Từ"
                  ariaLabel="Từ sáng"
                  value={Math.round(activeComponent.minLuma * 100)}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={55}
                  formatValue={formatUnsigned}
                  onPreview={(v) =>
                    onPreviewComponentPatch(activeComponent.id, {
                      minLuma: Math.min(v / 100, activeComponent.maxLuma),
                    })
                  }
                  onCommit={(v) =>
                    onCommitComponentPatch(activeComponent.id, {
                      minLuma: Math.min(v / 100, activeComponent.maxLuma),
                    })
                  }
                />
                <VerticalHudSlider
                  label="Đến"
                  ariaLabel="Đến sáng"
                  value={Math.round(activeComponent.maxLuma * 100)}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={100}
                  formatValue={formatUnsigned}
                  onPreview={(v) =>
                    onPreviewComponentPatch(activeComponent.id, {
                      maxLuma: Math.max(v / 100, activeComponent.minLuma),
                    })
                  }
                  onCommit={(v) =>
                    onCommitComponentPatch(activeComponent.id, {
                      maxLuma: Math.max(v / 100, activeComponent.minLuma),
                    })
                  }
                />
                <VerticalHudSlider
                  label="Mềm"
                  ariaLabel="Mềm biên khoảng sáng"
                  value={activeComponent.feather}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={30}
                  formatValue={formatUnsigned}
                  onPreview={(v) =>
                    onPreviewComponentPatch(activeComponent.id, { feather: v })
                  }
                  onCommit={(v) =>
                    onCommitComponentPatch(activeComponent.id, { feather: v })
                  }
                />
              </div>
            )}

          {openLeftControl === 'color' && activeComponent?.type === 'color' && (
            <div className="editor-panel-enter flex flex-row items-center gap-1 rounded-2xl border border-white/[0.12] bg-[#141414]/92 px-1.5 py-2.5 shadow-2xl backdrop-blur-2xl">
              <VerticalHudSlider
                label="Rộng"
                ariaLabel="Độ rộng màu"
                value={activeComponent.tolerance}
                min={5}
                max={100}
                step={1}
                defaultValue={35}
                formatValue={formatUnsigned}
                onPreview={(v) =>
                  onPreviewComponentPatch(activeComponent.id, { tolerance: v })
                }
                onCommit={(v) =>
                  onCommitComponentPatch(activeComponent.id, { tolerance: v })
                }
              />
              <VerticalHudSlider
                label="Mềm"
                ariaLabel="Mềm biên khoảng màu"
                value={activeComponent.feather}
                min={0}
                max={100}
                step={1}
                defaultValue={35}
                formatValue={formatUnsigned}
                onPreview={(v) =>
                  onPreviewComponentPatch(activeComponent.id, { feather: v })
                }
                onCommit={(v) =>
                  onCommitComponentPatch(activeComponent.id, { feather: v })
                }
              />
            </div>
          )}
        </div>
      )}

      {/* 3. Floating Bottom-Center Brush Bar (Paint / Erase + Commit Mask once finished) */}
      {isBrushActive && !hideLeftRail && (
        <div
          {...hudPointerProps}
          className="absolute bottom-3 left-1/2 z-20 flex w-max max-w-[calc(100%-24px)] -translate-x-1/2 cursor-default items-center gap-1.5 rounded-full border border-white/[0.14] bg-black/80 p-1.5 shadow-2xl backdrop-blur-xl"
        >
          <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-white/[0.08] p-0.5">
            <button
              type="button"
              onClick={() => onBrushStrokeOpChange('add')}
              className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-all active:scale-95 ${
                brushStrokeOp === 'add'
                  ? 'bg-[#E5A93C] text-black'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <Brush className="h-3.5 w-3.5 shrink-0" />
              <span>Tô</span>
            </button>
            <button
              type="button"
              onClick={() => onBrushStrokeOpChange('subtract')}
              className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-all active:scale-95 ${
                brushStrokeOp === 'subtract'
                  ? 'bg-[#F43F5E] text-white'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <Eraser className="h-3.5 w-3.5 shrink-0" />
              <span>Xóa</span>
            </button>
          </div>

          {brushDraftMode === 'new' && (
            <>
              <button
                type="button"
                disabled={!brushDraftHasStrokes}
                onClick={onCommitBrushDraft}
                className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3.5 text-xs font-semibold text-black transition-all active:scale-95 disabled:bg-white/20 disabled:text-white/40"
              >
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>Tạo mask</span>
              </button>
              <button
                type="button"
                onClick={onCancelBrushDraft}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white/75 hover:text-white active:scale-90"
                title="Hủy"
                aria-label="Hủy"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          {brushDraftMode === 'edit' && brushDraftHasStrokes && (
            <button
              type="button"
              onClick={onCommitBrushDraft}
              className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3.5 text-xs font-semibold text-black transition-all active:scale-95"
            >
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>Cập nhật</span>
            </button>
          )}
        </div>
      )}

      {/* 4. Native BottomSheet Tool Picker (auto-dismisses after selecting tool) */}
      <BottomSheet
        open={pickerOpen}
        onClose={onClosePicker}
        title="Tạo Mask mới"
      >
        <div className="grid grid-cols-3 gap-2.5 pb-1">
          {TOOL_OPTIONS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.type}
                type="button"
                onClick={() => onPickTool(tool.type)}
                className="flex min-h-[82px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-2 py-3 text-center transition-all hover:border-white/[0.15] hover:bg-white/[0.08] active:scale-95"
              >
                <Icon
                  className="h-5 w-5 text-[#E5A93C]"
                  strokeWidth={1.85}
                />
                <span className="text-xs font-semibold leading-tight text-white">
                  {tool.label}
                </span>
                <span className="text-xs leading-tight text-[#8E8E8E]">
                  {tool.desc}
                </span>
              </button>
            );
          })}
        </div>
      </BottomSheet>
      {/* 5. Mobile-friendly BottomSheet Delete Confirmation */}
      <BottomSheet
        open={confirmDeleteMask !== null}
        onClose={() => setConfirmDeleteId(null)}
        title={
          confirmDeleteIndex >= 0
            ? `Xóa Mask ${confirmDeleteIndex + 1}?`
            : 'Xóa Mask?'
        }
      >
        <div className="flex flex-col gap-4 pb-1">
          <p className="text-sm text-[#A3A3A3]">
            Vùng chọn và toàn bộ điều chỉnh của mask này sẽ bị xóa.
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setConfirmDeleteId(null)}
              className="flex min-h-[46px] items-center justify-center rounded-2xl bg-white/[0.08] px-4 text-sm font-semibold text-white transition-all hover:bg-white/[0.14] active:scale-[0.98]"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmDeleteId(null);
                onDeleteMask();
              }}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-[#FF6B6B] px-4 text-sm font-semibold text-white transition-all hover:bg-[#ff5252] active:scale-[0.98]"
            >
              <Trash2 className="h-4 w-4" />
              <span>Xóa Mask</span>
            </button>
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
