import { Loader2, Share2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { getFilmCanisterSrc } from '@/components/FilmCanister';
import { RecipeToneBar } from '@/components/RecipeColorSwatch';
import { ApiError, nc41ApiClient } from '@/services/nc41ApiClient';
import { useAuthStore } from '@/store/useAuthStore';
import { useBackendStore } from '@/store/useBackendStore';
import { useDarkroomStore } from '@/store/useDarkroomStore';
import type { ApiCommunityRecipe } from '@/types/api';
import type { CustomRecipe } from '@/types/darkroom';
import {
  DYNAMIC_RANGE_META,
  DYNAMIC_RANGE_MODES,
  DynamicRangeMode,
  EFFECT_STRENGTH_META,
  EFFECT_STRENGTH_OPTIONS,
  EffectStrength,
  FILM_STOCK_META,
  FilmStockId,
  GRAIN_MODE_META,
  GRAIN_MODE_OPTIONS,
  GRAIN_SIZE_META,
  GRAIN_SIZE_OPTIONS,
  GrainMode,
  GrainSizeMode,
  ORDERED_FILM_STOCKS,
  WHITE_BALANCE_META,
  WHITE_BALANCE_MODES,
  WhiteBalanceMode,
} from '@/types/film';
import { formatHalfStep, formatSignedInt } from '@/utils/formatters';

const SENSOR_PRESETS = [
  'X-Trans V',
  'X-Trans IV',
  'X-Trans III',
  'X-Trans II',
  'Bayer / GFX',
];

const LIGHTING_PRESETS: { value: string; label: string }[] = [
  { value: 'Daylight', label: 'Ban ngày' },
  { value: 'Golden Hour', label: 'Giờ vàng' },
  { value: 'Overcast', label: 'Trời râm' },
  { value: 'Night', label: 'Ban đêm' },
  { value: 'All-Day', label: 'Cả ngày' },
  { value: 'Indoor', label: 'Trong nhà' },
];

const SUGGESTED_TAGS = [
  'street',
  'portrait',
  'warm',
  'kodak',
  'cinematic',
  'travel',
  'vintage',
  'night',
];

interface CommunityRecipePublishModalProps {
  open: boolean;
  customRecipe?: CustomRecipe | null;
  onClose: () => void;
  onPublished?: (created: ApiCommunityRecipe) => void;
}

function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of raw.split(',')) {
    const clean = part
      .trim()
      .replace(/^#+/, '')
      .toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    list.push(clean);
    if (list.length >= 10) break;
  }
  return list;
}

export function CommunityRecipePublishModal({
  open,
  customRecipe = null,
  onClose,
  onPublished,
}: CommunityRecipePublishModalProps) {
  const authUser = useAuthStore((s) => s.user);
  const runWithServerReady = useBackendStore((s) => s.runWithServerReady);
  const showToast = useDarkroomStore((s) => s.showToast);

  const isFromCustom = Boolean(customRecipe);

  // Recipe parameters (used in direct create mode)
  const [name, setName] = useState('');
  const [filmStock, setFilmStock] = useState<FilmStockId>(
    FilmStockId.CLASSIC_NEG
  );
  const [dynamicRange, setDynamicRange] = useState<DynamicRangeMode>(
    DynamicRangeMode.DR400
  );
  const [wbMode, setWbMode] = useState<WhiteBalanceMode>(
    WhiteBalanceMode.KELVIN
  );
  const [wbKelvin, setWbKelvin] = useState(5500);
  const [wbShiftRed, setWbShiftRed] = useState(2);
  const [wbShiftBlue, setWbShiftBlue] = useState(-4);
  const [highlightTone, setHighlightTone] = useState(-1);
  const [shadowTone, setShadowTone] = useState(0.5);
  const [color, setColor] = useState(1);
  const [colorChromeEffect, setColorChromeEffect] = useState<EffectStrength>(
    EffectStrength.STRONG
  );
  const [colorChromeBlue, setColorChromeBlue] = useState<EffectStrength>(
    EffectStrength.WEAK
  );
  const [clarity, setClarity] = useState(0);
  const [sharpness, setSharpness] = useState(-1);
  const [noiseReduction, setNoiseReduction] = useState(-4);
  const [grain, setGrain] = useState<GrainMode>(GrainMode.WEAK);
  const [grainSize, setGrainSize] = useState<GrainSizeMode>(
    GrainSizeMode.SMALL
  );
  const [includeExposure, setIncludeExposure] = useState(false);
  const [exposureEv, setExposureEv] = useState(0);

  // Community metadata (shared by both publish-from-custom and direct create)
  const [summary, setSummary] = useState('');
  const [sensor, setSensor] = useState('X-Trans IV');
  const [cameraModel, setCameraModel] = useState('');
  const [lighting, setLighting] = useState('All-Day');
  const [tagsInput, setTagsInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const previewStock = customRecipe ? customRecipe.filmStock : filmStock;
  const previewWbMode = customRecipe ? customRecipe.wbMode : wbMode;
  const previewWbKelvin = customRecipe ? customRecipe.wbKelvin : wbKelvin;
  const previewWbShiftRed = customRecipe ? customRecipe.wbShiftRed : wbShiftRed;
  const previewWbShiftBlue = customRecipe
    ? customRecipe.wbShiftBlue
    : wbShiftBlue;
  const previewColor = customRecipe ? customRecipe.color : color;
  const previewHighlight = customRecipe
    ? customRecipe.highlightTone
    : highlightTone;
  const previewShadow = customRecipe ? customRecipe.shadowTone : shadowTone;

  const activeTags = parseTagsInput(tagsInput);

  const toggleSuggestedTag = (tag: string) => {
    const current = parseTagsInput(tagsInput);
    if (current.includes(tag)) {
      setTagsInput(current.filter((t) => t !== tag).join(', '));
    } else if (current.length < 10) {
      setTagsInput([...current, tag].join(', '));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!isFromCustom && !name.trim()) {
      setFormError('Vui lòng nhập tên cho công thức màu.');
      return;
    }

    const tags = parseTagsInput(tagsInput);
    const trimmedSummary = summary.trim() || undefined;
    const trimmedCamera = cameraModel.trim() || undefined;
    const trimmedSensor = sensor.trim() || undefined;
    const trimmedLighting = lighting.trim() || undefined;
    const authorName = authUser?.displayName?.trim() || undefined;

    setSubmitting(true);
    try {
      const { executed, result } = await runWithServerReady(async () => {
        if (customRecipe) {
          return nc41ApiClient.publishFromCustomRecipe(customRecipe.id, {
            summary: trimmedSummary,
            sensor: trimmedSensor,
            cameraModel: trimmedCamera,
            lighting: trimmedLighting,
            tags,
            authorName,
          });
        }

        return nc41ApiClient.createCommunityRecipe({
          name: name.trim(),
          filmStock,
          includeExposure,
          exposureEv: includeExposure ? exposureEv : 0,
          dynamicRange,
          highlightTone,
          shadowTone,
          color,
          colorChromeEffect,
          colorChromeBlue,
          wbMode,
          wbKelvin,
          wbShiftRed,
          wbShiftBlue,
          clarity,
          sharpness,
          noiseReduction,
          grain,
          grainSize,
          summary: trimmedSummary,
          sensor: trimmedSensor,
          cameraModel: trimmedCamera,
          lighting: trimmedLighting,
          tags,
          authorName,
        });
      });

      if (!executed || !result) {
        setSubmitting(false);
        return;
      }

      showToast(`Đã chia sẻ "${result.name}" lên Công thức cộng đồng`);
      onPublished?.(result);
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Không thể đăng công thức lên cộng đồng.';
      setFormError(msg);
      showToast(`Chia sẻ thất bại: ${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs">
      <div
        className="absolute inset-0"
        onClick={() => {
          if (!submitting) onClose();
        }}
        aria-hidden="true"
      />

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="relative z-10 flex max-h-[92dvh] w-full max-w-[480px] flex-col overflow-hidden rounded-t-3xl border-x border-t border-[#2A2A2A] bg-[#111111] shadow-2xl"
      >
        <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-[#3A3A3A]" />

        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#222222] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-white">
              {isFromCustom
                ? 'Chia sẻ công thức lên cộng đồng'
                : 'Đóng góp công thức mới'}
            </h2>
            <p className="mt-0.5 text-xs text-[#8A8A8A]">
              {isFromCustom
                ? 'Thêm mô tả máy ảnh và bối cảnh ánh sáng để cộng đồng dễ tìm kiếm.'
                : 'Tạo công thức giả lập màu film Fujifilm và chia sẻ với cộng đồng NC41 Lab.'}
            </p>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#2A2A2A] bg-[#1A1A1A] text-[#B8B8B8] hover:text-white"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="flex flex-col gap-4">
            {/* Live Preview Header */}
            <div className="flex flex-col gap-2.5 rounded-xl border border-[#242424] bg-[#161616] p-3.5">
              <div className="flex items-center gap-3">
                <img
                  src={getFilmCanisterSrc(previewStock)}
                  alt={FILM_STOCK_META[previewStock].displayName}
                  className="h-8 w-[42px] shrink-0 object-contain"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">
                    {customRecipe?.name || name.trim() || 'Tên công thức mới'}
                  </p>
                  <p className="font-mono-tech truncate text-[11px] tabular-nums text-[#9A9A9A]">
                    {FILM_STOCK_META[previewStock].displayName} ·{' '}
                    {previewWbMode === WhiteBalanceMode.KELVIN
                      ? `${previewWbKelvin}K`
                      : WHITE_BALANCE_META[previewWbMode].shortLabel}{' '}
                    R{formatSignedInt(previewWbShiftRed)} B
                    {formatSignedInt(previewWbShiftBlue)} · H{' '}
                    {formatHalfStep(previewHighlight)} / S{' '}
                    {formatHalfStep(previewShadow)}
                  </p>
                </div>
              </div>
              <RecipeToneBar
                filmStock={previewStock}
                wbMode={previewWbMode}
                wbKelvin={previewWbKelvin}
                wbShiftRed={previewWbShiftRed}
                wbShiftBlue={previewWbShiftBlue}
                color={previewColor}
                highlightTone={previewHighlight}
                shadowTone={previewShadow}
                heightClass="h-2"
              />
            </div>

            {formError && (
              <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                {formError}
              </div>
            )}

            {/* Direct Create: Full Fujifilm Recipe Fields */}
            {!isFromCustom && (
              <div className="flex flex-col gap-3.5 border-b border-[#222222] pb-4">
                <div className="grid grid-cols-1 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="cr-name"
                      className="text-xs font-medium text-[#B8B8B8]"
                    >
                      Tên công thức *
                    </label>
                    <input
                      id="cr-name"
                      type="text"
                      required
                      maxLength={60}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="VD: Classic Cuban Neg."
                      className="rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-3 py-2.5 text-xs text-white placeholder-[#666666] outline-none focus:border-white"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="cr-stock"
                      className="text-xs font-medium text-[#B8B8B8]"
                    >
                      Giả lập film
                    </label>
                    <select
                      id="cr-stock"
                      value={filmStock}
                      onChange={(e) =>
                        setFilmStock(e.target.value as FilmStockId)
                      }
                      className="rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-3 py-2.5 text-xs text-white outline-none focus:border-white"
                    >
                      {ORDERED_FILM_STOCKS.map((stock) => (
                        <option key={stock} value={stock}>
                          {FILM_STOCK_META[stock].displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* WB & DR row */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="cr-dr"
                      className="text-xs font-medium text-[#B8B8B8]"
                    >
                      Dải tương phản
                    </label>
                    <select
                      id="cr-dr"
                      value={dynamicRange}
                      onChange={(e) =>
                        setDynamicRange(e.target.value as DynamicRangeMode)
                      }
                      className="font-mono-tech rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-2.5 py-2 text-xs text-white outline-none focus:border-white"
                    >
                      {DYNAMIC_RANGE_MODES.map((dr) => (
                        <option key={dr} value={dr}>
                          {DYNAMIC_RANGE_META[dr].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="cr-wb-mode"
                      className="text-xs font-medium text-[#B8B8B8]"
                    >
                      Cân bằng trắng
                    </label>
                    <select
                      id="cr-wb-mode"
                      value={wbMode}
                      onChange={(e) =>
                        setWbMode(e.target.value as WhiteBalanceMode)
                      }
                      className="rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-2.5 py-2 text-xs text-white outline-none focus:border-white"
                    >
                      {WHITE_BALANCE_MODES.map((mode) => (
                        <option key={mode} value={mode}>
                          {WHITE_BALANCE_META[mode].fullLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="cr-kelvin"
                      className="text-xs font-medium text-[#B8B8B8]"
                    >
                      Kelvin (K)
                    </label>
                    <input
                      id="cr-kelvin"
                      type="number"
                      min={2500}
                      max={10000}
                      step={100}
                      disabled={wbMode !== WhiteBalanceMode.KELVIN}
                      value={wbKelvin}
                      onChange={(e) =>
                        setWbKelvin(
                          Math.max(
                            2500,
                            Math.min(10000, Number(e.target.value) || 5500)
                          )
                        )
                      }
                      className="font-mono-tech rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-2.5 py-2 text-xs tabular-nums text-white outline-none focus:border-white disabled:opacity-40"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="cr-wbr"
                        className="text-xs font-medium text-[#B8B8B8]"
                      >
                        WB R
                      </label>
                      <input
                        id="cr-wbr"
                        type="number"
                        min={-9}
                        max={9}
                        step={1}
                        value={wbShiftRed}
                        onChange={(e) =>
                          setWbShiftRed(
                            Math.max(-9, Math.min(9, Number(e.target.value) || 0))
                          )
                        }
                        className="font-mono-tech rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-2 text-xs tabular-nums text-white outline-none focus:border-white"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="cr-wbb"
                        className="text-xs font-medium text-[#B8B8B8]"
                      >
                        WB B
                      </label>
                      <input
                        id="cr-wbb"
                        type="number"
                        min={-9}
                        max={9}
                        step={1}
                        value={wbShiftBlue}
                        onChange={(e) =>
                          setWbShiftBlue(
                            Math.max(-9, Math.min(9, Number(e.target.value) || 0))
                          )
                        }
                        className="font-mono-tech rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-2 text-xs tabular-nums text-white outline-none focus:border-white"
                      />
                    </div>
                  </div>
                </div>

                {/* Tone & Detail Numeric Row */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cr-hl"
                      className="text-[11px] text-[#8E8E8E]"
                    >
                      Vùng sáng
                    </label>
                    <input
                      id="cr-hl"
                      type="number"
                      min={-2}
                      max={4}
                      step={0.5}
                      value={highlightTone}
                      onChange={(e) =>
                        setHighlightTone(
                          Math.max(-2, Math.min(4, Number(e.target.value) || 0))
                        )
                      }
                      className="font-mono-tech rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1.5 text-xs tabular-nums text-white outline-none focus:border-white"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cr-sh"
                      className="text-[11px] text-[#8E8E8E]"
                    >
                      Vùng tối
                    </label>
                    <input
                      id="cr-sh"
                      type="number"
                      min={-2}
                      max={4}
                      step={0.5}
                      value={shadowTone}
                      onChange={(e) =>
                        setShadowTone(
                          Math.max(-2, Math.min(4, Number(e.target.value) || 0))
                        )
                      }
                      className="font-mono-tech rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1.5 text-xs tabular-nums text-white outline-none focus:border-white"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cr-color"
                      className="text-[11px] text-[#8E8E8E]"
                    >
                      Độ màu
                    </label>
                    <input
                      id="cr-color"
                      type="number"
                      min={-4}
                      max={4}
                      step={1}
                      value={color}
                      onChange={(e) =>
                        setColor(
                          Math.max(-4, Math.min(4, Number(e.target.value) || 0))
                        )
                      }
                      className="font-mono-tech rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1.5 text-xs tabular-nums text-white outline-none focus:border-white"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cr-sharp"
                      className="text-[11px] text-[#8E8E8E]"
                    >
                      Độ nét
                    </label>
                    <input
                      id="cr-sharp"
                      type="number"
                      min={-4}
                      max={4}
                      step={1}
                      value={sharpness}
                      onChange={(e) =>
                        setSharpness(
                          Math.max(-4, Math.min(4, Number(e.target.value) || 0))
                        )
                      }
                      className="font-mono-tech rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1.5 text-xs tabular-nums text-white outline-none focus:border-white"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cr-nr"
                      className="text-[11px] text-[#8E8E8E]"
                    >
                      Giảm nhiễu
                    </label>
                    <input
                      id="cr-nr"
                      type="number"
                      min={-4}
                      max={4}
                      step={1}
                      value={noiseReduction}
                      onChange={(e) =>
                        setNoiseReduction(
                          Math.max(-4, Math.min(4, Number(e.target.value) || 0))
                        )
                      }
                      className="font-mono-tech rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1.5 text-xs tabular-nums text-white outline-none focus:border-white"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cr-clarity"
                      className="text-[11px] text-[#8E8E8E]"
                    >
                      Độ trong
                    </label>
                    <input
                      id="cr-clarity"
                      type="number"
                      min={-5}
                      max={5}
                      step={1}
                      value={clarity}
                      onChange={(e) =>
                        setClarity(
                          Math.max(-5, Math.min(5, Number(e.target.value) || 0))
                        )
                      }
                      className="font-mono-tech rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1.5 text-xs tabular-nums text-white outline-none focus:border-white"
                    />
                  </div>
                </div>

                {/* Effects & Grain Row */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cr-cce"
                      className="text-[11px] text-[#8E8E8E]"
                    >
                      Hiệu ứng Chrome
                    </label>
                    <select
                      id="cr-cce"
                      value={colorChromeEffect}
                      onChange={(e) =>
                        setColorChromeEffect(e.target.value as EffectStrength)
                      }
                      className="rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1.5 text-xs text-white outline-none focus:border-white"
                    >
                      {EFFECT_STRENGTH_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {EFFECT_STRENGTH_META[opt].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cr-ccb"
                      className="text-[11px] text-[#8E8E8E]"
                    >
                      Hiệu ứng xanh
                    </label>
                    <select
                      id="cr-ccb"
                      value={colorChromeBlue}
                      onChange={(e) =>
                        setColorChromeBlue(e.target.value as EffectStrength)
                      }
                      className="rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1.5 text-xs text-white outline-none focus:border-white"
                    >
                      {EFFECT_STRENGTH_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {EFFECT_STRENGTH_META[opt].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cr-grain"
                      className="text-[11px] text-[#8E8E8E]"
                    >
                      Hạt film
                    </label>
                    <select
                      id="cr-grain"
                      value={grain}
                      onChange={(e) => setGrain(e.target.value as GrainMode)}
                      className="rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1.5 text-xs text-white outline-none focus:border-white"
                    >
                      {GRAIN_MODE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {GRAIN_MODE_META[opt].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="cr-grain-size"
                      className="text-[11px] text-[#8E8E8E]"
                    >
                      Cỡ hạt
                    </label>
                    <select
                      id="cr-grain-size"
                      disabled={grain === GrainMode.OFF}
                      value={grainSize}
                      onChange={(e) =>
                        setGrainSize(e.target.value as GrainSizeMode)
                      }
                      className="rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1.5 text-xs text-white outline-none focus:border-white disabled:opacity-40"
                    >
                      {GRAIN_SIZE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {GRAIN_SIZE_META[opt].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Optional Exposure EV */}
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#222222] bg-[#151515] px-3 py-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#CCCCCC]">
                    <input
                      type="checkbox"
                      checked={includeExposure}
                      onChange={(e) => setIncludeExposure(e.target.checked)}
                      className="h-4 w-4 accent-white"
                    />
                    Gồm bù phơi sáng (EV)
                  </label>
                  {includeExposure && (
                    <input
                      type="number"
                      min={-3}
                      max={3}
                      step={0.3}
                      value={exposureEv}
                      onChange={(e) =>
                        setExposureEv(
                          Math.max(-3, Math.min(3, Number(e.target.value) || 0))
                        )
                      }
                      className="font-mono-tech w-20 rounded-lg border border-[#2A2A2A] bg-[#0D0D0D] px-2 py-1 text-right text-xs tabular-nums text-white outline-none focus:border-white"
                    />
                  )}
                </div>
              </div>
            )}

            {/* Community Metadata Section */}
            <div className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="cr-summary"
                  className="text-xs font-medium text-[#B8B8B8]"
                >
                  Mô tả ngắn
                </label>
                <textarea
                  id="cr-summary"
                  rows={2}
                  maxLength={280}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="VD: Tông màu ấm áp kiểu phim nhựa cổ điển, hợp chụp nắng chiều và ảnh đời thường."
                  className="resize-none rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-3 py-2.5 text-xs leading-relaxed text-white placeholder-[#666666] outline-none focus:border-white"
                />
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="cr-sensor"
                    className="text-xs font-medium text-[#B8B8B8]"
                  >
                    Cảm biến
                  </label>
                  <select
                    id="cr-sensor"
                    value={sensor}
                    onChange={(e) => setSensor(e.target.value)}
                    className="rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-3 py-2.5 text-xs text-white outline-none focus:border-white"
                  >
                    {SENSOR_PRESETS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="cr-camera"
                    className="text-xs font-medium text-[#B8B8B8]"
                  >
                    Máy ảnh
                  </label>
                  <input
                    id="cr-camera"
                    type="text"
                    maxLength={40}
                    value={cameraModel}
                    onChange={(e) => setCameraModel(e.target.value)}
                    placeholder="VD: X100VI, X-T5..."
                    className="rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-3 py-2.5 text-xs text-white placeholder-[#666666] outline-none focus:border-white"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="cr-lighting"
                    className="text-xs font-medium text-[#B8B8B8]"
                  >
                    Điều kiện ánh sáng
                  </label>
                  <select
                    id="cr-lighting"
                    value={lighting}
                    onChange={(e) => setLighting(e.target.value)}
                    className="rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-3 py-2.5 text-xs text-white outline-none focus:border-white"
                  >
                    {LIGHTING_PRESETS.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label
                  htmlFor="cr-tags"
                  className="text-xs font-medium text-[#B8B8B8]"
                >
                  Thẻ (phân tách bằng dấu phẩy)
                </label>
                <input
                  id="cr-tags"
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="warm, street, vintage, kodak"
                  className="font-mono-tech rounded-xl border border-[#2A2A2A] bg-[#0D0D0D] px-3 py-2.5 text-xs text-white placeholder-[#666666] outline-none focus:border-white"
                />
                <div className="flex flex-wrap gap-1.5">
                  {SUGGESTED_TAGS.map((tag) => {
                    const selected = activeTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleSuggestedTag(tag)}
                        className={`font-mono-tech rounded-md border px-2 py-1 text-[11px] transition-colors ${
                          selected
                            ? 'border-white bg-white text-black'
                            : 'border-[#2A2A2A] bg-[#161616] text-[#9A9A9A] hover:text-white'
                        }`}
                      >
                        #{tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[#222222] bg-[#111111] px-5 py-3.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl border border-[#2A2A2A] bg-[#1A1A1A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#222222]"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-black active:opacity-85 disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Share2 className="h-3.5 w-3.5" />
            )}
            {submitting
              ? 'Đang đăng...'
              : isFromCustom
                ? 'Chia sẻ ngay'
                : 'Đăng lên Cộng đồng'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
