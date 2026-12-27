import {
  Brush,
  Check,
  Circle,
  Contrast,
  Copy,
  Eye,
  EyeOff,
  Minus,
  MoveVertical,
  Pentagon,
  Pipette,
  Plus,
  SunMedium,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';

import { LightroomSlider } from './LightroomSlider';
import {
  MAX_LOCAL_MASKS,
  type LocalMaskAdjustments,
  type LocalMaskComponent,
  type LocalMaskLayer,
  type LocalMaskOperation,
  type LocalMaskToolType,
} from '@/types/localMask';

export type MaskEditorSubTab = 'LIGHT' | 'COLOR' | 'EFFECTS' | 'MASK';

export type MaskPickerMode = 'new' | 'add' | 'subtract' | null;

interface MaskingPanelProps {
  hasImage: boolean;
  masks: LocalMaskLayer[];
  activeMaskId: string | null;
  activeComponentId: string | null;
  activeSubTab: MaskEditorSubTab;
  pickerMode: MaskPickerMode;
  showOverlay: boolean;
  brushSize: number;
  brushFeather: number;
  brushFlow: number;
  polygonFeather: number;
  draftPolygonPointsCount: number;
  onSelectMask: (maskId: string) => void;
  onSelectComponent: (componentId: string) => void;
  onDeleteComponent: (componentId: string) => void;
  onSubTabChange: (tab: MaskEditorSubTab) => void;
  onOpenPicker: (mode: Exclude<MaskPickerMode, null>) => void;
  onCancelPicker: () => void;
  onPickTool: (tool: LocalMaskToolType, mode: Exclude<MaskPickerMode, null>) => void;
  onToggleOverlay: () => void;
  onToggleInvertMask: () => void;
  onToggleEnableMask: () => void;
  onDuplicateMask: () => void;
  onDeleteMask: () => void;
  onPreviewAdjustment: (patch: Partial<LocalMaskAdjustments>) => void;
  onCommitAdjustment: (patch: Partial<LocalMaskAdjustments>) => void;
  onPreviewComponentPatch: (
    componentId: string,
    patch: Partial<LocalMaskComponent>
  ) => void;
  onCommitComponentPatch: (
    componentId: string,
    patch: Partial<LocalMaskComponent>
  ) => void;
  onBrushSizeChange: (size: number) => void;
  onBrushFeatherChange: (feather: number) => void;
  onBrushFlowChange: (flow: number) => void;
  onPolygonFeatherChange: (feather: number) => void;
  onUndoDraftPoint: () => void;
  onClosePolygon: () => void;
}

const TOOL_OPTIONS: readonly {
  type: LocalMaskToolType;
  label: string;
  icon: typeof Brush;
}[] = [
  { type: 'linear', label: 'Tuyến tính', icon: MoveVertical },
  { type: 'radial', label: 'Hình tròn', icon: Circle },
  { type: 'brush', label: 'Cọ vẽ', icon: Brush },
  { type: 'polygon', label: 'Đa giác', icon: Pentagon },
  { type: 'luminance', label: 'Khoảng sáng', icon: SunMedium },
  { type: 'color', label: 'Khoảng màu', icon: Pipette },
];

const COMPONENT_LABELS: Record<LocalMaskToolType, string> = {
  linear: 'Tuyến tính',
  radial: 'Hình tròn',
  brush: 'Cọ vẽ',
  polygon: 'Đa giác',
  luminance: 'Ánh sáng',
  color: 'Màu sắc',
};

const SUB_TABS: readonly { id: MaskEditorSubTab; label: string }[] = [
  { id: 'LIGHT', label: 'Ánh sáng' },
  { id: 'COLOR', label: 'Màu sắc' },
  { id: 'EFFECTS', label: 'Hiệu ứng' },
  { id: 'MASK', label: 'Vùng chọn' },
];

function formatEv(v: number): string {
  if (Math.abs(v) < 0.005) return '0.00';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
}

function formatSigned(v: number): string {
  const r = Math.round(v);
  if (r === 0) return '0';
  return `${r > 0 ? '+' : ''}${r}`;
}

function formatUnsigned(v: number): string {
  return `${Math.round(v)}`;
}

export function MaskingPanel({
  hasImage,
  masks,
  activeMaskId,
  activeComponentId,
  activeSubTab,
  pickerMode,
  showOverlay,
  brushSize,
  brushFeather,
  brushFlow,
  polygonFeather,
  draftPolygonPointsCount,
  onSelectMask,
  onSelectComponent,
  onDeleteComponent,
  onSubTabChange,
  onOpenPicker,
  onCancelPicker,
  onPickTool,
  onToggleOverlay,
  onToggleInvertMask,
  onToggleEnableMask,
  onDuplicateMask,
  onDeleteMask,
  onPreviewAdjustment,
  onCommitAdjustment,
  onPreviewComponentPatch,
  onCommitComponentPatch,
  onBrushSizeChange,
  onBrushFeatherChange,
  onBrushFlowChange,
  onPolygonFeatherChange,
  onUndoDraftPoint,
  onClosePolygon,
}: MaskingPanelProps) {
  if (!hasImage) {
    return (
      <div className="py-4 text-center text-xs text-[#A3A3A3]">
        Mở ảnh để sử dụng mặt nạ Mask
      </div>
    );
  }

  const activeMask =
    masks.find((m) => m.id === activeMaskId) ?? masks[masks.length - 1] ?? null;
  const effectivePickerMode: MaskPickerMode =
    pickerMode ?? (masks.length === 0 ? 'new' : null);

  // Mode A: Clean Lightroom Tool Picker Grid
  if (effectivePickerMode) {
    const title =
      effectivePickerMode === 'new'
        ? 'Tạo Mask mới'
        : effectivePickerMode === 'add'
          ? 'Thêm vào Mask'
          : 'Bớt khỏi Mask';

    return (
      <div className="editor-panel-enter flex flex-col gap-2.5 py-0.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-white">{title}</span>
          {masks.length > 0 && (
            <button
              type="button"
              onClick={onCancelPicker}
              className="flex h-7 items-center gap-1 rounded-full bg-white/[0.08] px-2.5 text-xs text-[#D4D4D4] active:scale-95"
            >
              <X className="h-3.5 w-3.5" />
              <span>Hủy</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          {TOOL_OPTIONS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.type}
                type="button"
                onClick={() => onPickTool(tool.type, effectivePickerMode)}
                className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-2 py-3 text-white transition-all hover:bg-white/[0.08] active:scale-95"
              >
                <Icon className="h-4 w-4 text-[#E5A93C]" />
                <span className="text-[11px] font-medium leading-none text-[#E5E5E5]">
                  {tool.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (!activeMask) return null;

  const activeComponent =
    activeMask.components.find((c) => c.id === activeComponentId) ??
    activeMask.components[activeMask.components.length - 1] ??
    null;

  const adj = activeMask.adjustments;

  return (
    <div className="editor-panel-enter flex flex-col gap-2">
      {/* Row 1: Mask Layer Strip + Quick Controls */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={masks.length >= MAX_LOCAL_MASKS}
          onClick={() => onOpenPicker('new')}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-black transition-all active:scale-90 disabled:opacity-35"
          title="Tạo Mask mới"
          aria-label="Tạo Mask mới"
        >
          <Plus className="h-4 w-4" />
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar">
          {masks.map((m, idx) => {
            const isSelected = m.id === activeMask.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMask(m.id)}
                className={`flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold transition-all active:scale-95 ${
                  isSelected
                    ? 'bg-[#E5A93C] text-black'
                    : 'bg-white/[0.07] text-[#C8C8C8] hover:text-white'
                } ${!m.enabled ? 'opacity-45 line-through' : ''}`}
              >
                <span>M{idx + 1}</span>
                {m.inverted && (
                  <Contrast className="h-3 w-3 shrink-0 opacity-80" />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onToggleOverlay}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all active:scale-90 ${
            showOverlay
              ? 'bg-[#EF4444]/20 text-[#EF4444]'
              : 'bg-white/[0.08] text-[#A8A8A8]'
          }`}
          title={showOverlay ? 'Ẩn lớp phủ Mask' : 'Hiện lớp phủ Mask'}
          aria-label={showOverlay ? 'Ẩn lớp phủ Mask' : 'Hiện lớp phủ Mask'}
        >
          {showOverlay ? (
            <Eye className="h-3.5 w-3.5" />
          ) : (
            <EyeOff className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={onToggleInvertMask}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all active:scale-90 ${
            activeMask.inverted
              ? 'bg-[#E5A93C]/20 text-[#E5A93C]'
              : 'bg-white/[0.08] text-[#A8A8A8]'
          }`}
          title="Đảo ngược Mask"
          aria-label="Đảo ngược Mask"
        >
          <Contrast className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onDeleteMask}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#FF6B6B] transition-all active:scale-90"
          title="Xóa Mask này"
          aria-label="Xóa Mask này"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Row 2: 4 Clean Lightroom Sub-tabs */}
      <div className="grid grid-cols-4 gap-0.5 rounded-xl bg-white/[0.06] p-0.5">
        {SUB_TABS.map((tab) => {
          const isAct = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSubTabChange(tab.id)}
              className={`h-8 rounded-lg text-[11px] font-semibold transition-all active:scale-95 ${
                isAct
                  ? 'bg-white text-black'
                  : 'text-[#A8A8A8] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Row 3: Contextual Sub-tab Content (clean, zero clipping) */}
      {activeSubTab === 'LIGHT' && (
        <div className="flex flex-col gap-0.5">
          <LightroomSlider
            compact
            label="Phơi sáng"
            value={adj.exposure}
            min={-4}
            max={4}
            step={0.05}
            defaultValue={0}
            formatValue={formatEv}
            onPreview={(v) => onPreviewAdjustment({ exposure: v })}
            onCommit={(v) => onCommitAdjustment({ exposure: v })}
          />
          <LightroomSlider
            compact
            label="Tương phản"
            value={adj.contrast}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatSigned}
            onPreview={(v) => onPreviewAdjustment({ contrast: v })}
            onCommit={(v) => onCommitAdjustment({ contrast: v })}
          />
          <LightroomSlider
            compact
            label="Vùng sáng"
            value={adj.highlights}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatSigned}
            onPreview={(v) => onPreviewAdjustment({ highlights: v })}
            onCommit={(v) => onCommitAdjustment({ highlights: v })}
          />
          <LightroomSlider
            compact
            label="Vùng tối"
            value={adj.shadows}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatSigned}
            onPreview={(v) => onPreviewAdjustment({ shadows: v })}
            onCommit={(v) => onCommitAdjustment({ shadows: v })}
          />
          <LightroomSlider
            compact
            label="Trắng"
            value={adj.whites}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatSigned}
            onPreview={(v) => onPreviewAdjustment({ whites: v })}
            onCommit={(v) => onCommitAdjustment({ whites: v })}
          />
          <LightroomSlider
            compact
            label="Đen"
            value={adj.blacks}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatSigned}
            onPreview={(v) => onPreviewAdjustment({ blacks: v })}
            onCommit={(v) => onCommitAdjustment({ blacks: v })}
          />
        </div>
      )}

      {activeSubTab === 'COLOR' && (
        <div className="flex flex-col gap-0.5">
          <LightroomSlider
            compact
            label="Nhiệt độ"
            value={adj.temp}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatSigned}
            onPreview={(v) => onPreviewAdjustment({ temp: v })}
            onCommit={(v) => onCommitAdjustment({ temp: v })}
          />
          <LightroomSlider
            compact
            label="Sắc thái"
            value={adj.tint}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatSigned}
            onPreview={(v) => onPreviewAdjustment({ tint: v })}
            onCommit={(v) => onCommitAdjustment({ tint: v })}
          />
          <LightroomSlider
            compact
            label="Bão hòa"
            value={adj.saturation}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatSigned}
            onPreview={(v) => onPreviewAdjustment({ saturation: v })}
            onCommit={(v) => onCommitAdjustment({ saturation: v })}
          />
        </div>
      )}

      {activeSubTab === 'EFFECTS' && (
        <div className="flex flex-col gap-0.5">
          <LightroomSlider
            compact
            label="Độ trong"
            value={adj.clarity}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatSigned}
            onPreview={(v) => onPreviewAdjustment({ clarity: v })}
            onCommit={(v) => onCommitAdjustment({ clarity: v })}
          />
          <LightroomSlider
            compact
            label="Khử mù"
            value={adj.dehaze}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatSigned}
            onPreview={(v) => onPreviewAdjustment({ dehaze: v })}
            onCommit={(v) => onCommitAdjustment({ dehaze: v })}
          />
          <LightroomSlider
            compact
            label="Độ nét"
            value={adj.sharpness}
            min={0}
            max={100}
            step={1}
            defaultValue={0}
            formatValue={formatUnsigned}
            onPreview={(v) => onPreviewAdjustment({ sharpness: v })}
            onCommit={(v) => onCommitAdjustment({ sharpness: v })}
          />
        </div>
      )}

      {activeSubTab === 'MASK' && (
        <div className="flex flex-col gap-2">
          {/* Add / Subtract / Duplicate / Enable bar */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenPicker('add')}
              className="flex h-8 flex-1 items-center justify-center gap-1 rounded-xl bg-white/[0.08] text-xs font-medium text-white active:scale-95"
            >
              <Plus className="h-3.5 w-3.5 text-[#E5A93C]" />
              <span>Thêm</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenPicker('subtract')}
              className="flex h-8 flex-1 items-center justify-center gap-1 rounded-xl bg-white/[0.08] text-xs font-medium text-white active:scale-95"
            >
              <Minus className="h-3.5 w-3.5 text-[#F43F5E]" />
              <span>Bớt</span>
            </button>
            <button
              type="button"
              onClick={onToggleEnableMask}
              className={`flex h-8 items-center justify-center rounded-xl px-2.5 text-xs font-medium active:scale-95 ${
                activeMask.enabled
                  ? 'bg-white/[0.08] text-[#D4D4D4]'
                  : 'bg-[#E5A93C]/20 text-[#E5A93C]'
              }`}
            >
              {activeMask.enabled ? 'Đang bật' : 'Đang tắt'}
            </button>
            <button
              type="button"
              disabled={masks.length >= MAX_LOCAL_MASKS}
              onClick={onDuplicateMask}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] text-[#D4D4D4] active:scale-95 disabled:opacity-35"
              title="Nhân bản Mask"
              aria-label="Nhân bản Mask"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Component pills inside this mask */}
          {activeMask.components.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {activeMask.components.map((comp) => {
                const isSel = activeComponent?.id === comp.id;
                const opBadge: LocalMaskOperation = comp.op;
                return (
                  <div
                    key={comp.id}
                    className={`flex h-7 shrink-0 items-center gap-1 rounded-full pl-2.5 pr-1 text-[11px] font-medium ${
                      isSel
                        ? 'bg-white text-black'
                        : 'bg-white/[0.07] text-[#C8C8C8]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectComponent(comp.id)}
                      className="flex items-center gap-1"
                    >
                      <span
                        className={
                          opBadge === 'subtract'
                            ? 'font-bold text-[#F43F5E]'
                            : 'font-bold text-[#E5A93C]'
                        }
                      >
                        {opBadge === 'subtract' ? '−' : '+'}
                      </span>
                      <span>{COMPONENT_LABELS[comp.type]}</span>
                    </button>
                    {activeMask.components.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteComponent(comp.id)}
                        className="flex h-5 w-5 items-center justify-center rounded-full opacity-70 hover:opacity-100"
                        aria-label="Xóa thành phần"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Contextual controls for active component */}
          {draftPolygonPointsCount > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-1.5">
              <span className="text-xs text-[#C4C4C4]">
                {draftPolygonPointsCount < 3
                  ? `${draftPolygonPointsCount} điểm (tối thiểu 3)`
                  : `${draftPolygonPointsCount} điểm · chạm điểm đầu để đóng`}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onUndoDraftPoint}
                  className="flex h-7 items-center gap-1 rounded-lg bg-white/[0.1] px-2 text-xs text-white active:scale-95"
                >
                  <Undo2 className="h-3 w-3" />
                  <span>Lùi</span>
                </button>
                {draftPolygonPointsCount >= 3 && (
                  <button
                    type="button"
                    onClick={onClosePolygon}
                    className="flex h-7 items-center gap-1 rounded-lg bg-[#E5A93C] px-2.5 text-xs font-semibold text-black active:scale-95"
                  >
                    <Check className="h-3 w-3" />
                    <span>Xong</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {activeComponent?.type === 'linear' && (
            <p className="text-center text-[11px] text-[#A3A3A3]">
              Kéo điểm đầu, giữa hoặc cuối trên ảnh để xoay và chỉnh độ mềm biên
            </p>
          )}

          {activeComponent?.type === 'radial' && (
            <div className="rounded-xl bg-white/[0.04] px-3 py-0.5">
              <LightroomSlider
                compact
                label="Mềm biên"
                value={activeComponent.feather}
                min={0}
                max={100}
                step={1}
                defaultValue={50}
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

          {activeComponent?.type === 'brush' && (
            <div className="flex flex-col gap-0.5 rounded-xl bg-white/[0.04] px-3 py-0.5">
              <LightroomSlider
                compact
                label="Cỡ cọ"
                value={brushSize}
                min={12}
                max={140}
                step={2}
                defaultValue={48}
                formatValue={(v) => `${Math.round(v)}px`}
                onPreview={onBrushSizeChange}
                onCommit={onBrushSizeChange}
              />
              <LightroomSlider
                compact
                label="Mềm biên"
                value={brushFeather}
                min={0}
                max={100}
                step={1}
                defaultValue={50}
                formatValue={formatUnsigned}
                onPreview={onBrushFeatherChange}
                onCommit={onBrushFeatherChange}
              />
              <LightroomSlider
                compact
                label="Độ đậm"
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

          {activeComponent?.type === 'polygon' && (
            <div className="rounded-xl bg-white/[0.04] px-3 py-0.5">
              <LightroomSlider
                compact
                label="Mềm biên"
                value={
                  draftPolygonPointsCount > 0
                    ? polygonFeather
                    : activeComponent.feather
                }
                min={0}
                max={100}
                step={1}
                defaultValue={25}
                formatValue={formatUnsigned}
                onPreview={(v) => {
                  onPolygonFeatherChange(v);
                  if (draftPolygonPointsCount === 0) {
                    onPreviewComponentPatch(activeComponent.id, { feather: v });
                  }
                }}
                onCommit={(v) => {
                  onPolygonFeatherChange(v);
                  if (draftPolygonPointsCount === 0) {
                    onCommitComponentPatch(activeComponent.id, { feather: v });
                  }
                }}
              />
            </div>
          )}

          {activeComponent?.type === 'luminance' && (
            <div className="flex flex-col gap-0.5 rounded-xl bg-white/[0.04] px-3 py-0.5">
              <LightroomSlider
                compact
                label="Từ mức sáng"
                value={Math.round(activeComponent.minLuma * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={50}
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
              <LightroomSlider
                compact
                label="Đến mức sáng"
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
              <LightroomSlider
                compact
                label="Mềm biên"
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

          {activeComponent?.type === 'color' && (
            <div className="flex flex-col gap-0.5 rounded-xl bg-white/[0.04] px-3 py-1">
              <div className="flex items-center justify-between py-0.5">
                <span className="text-[11px] text-[#A3A3A3]">
                  Chạm lên ảnh để chấm màu mục tiêu
                </span>
                <span
                  className="h-5 w-5 rounded-full border-2 border-white shadow"
                  style={{
                    backgroundColor: `rgb(${Math.round(activeComponent.targetR * 255)}, ${Math.round(activeComponent.targetG * 255)}, ${Math.round(activeComponent.targetB * 255)})`,
                  }}
                />
              </div>
              <LightroomSlider
                compact
                label="Độ rộng màu"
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
              <LightroomSlider
                compact
                label="Mềm biên"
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
    </div>
  );
}
