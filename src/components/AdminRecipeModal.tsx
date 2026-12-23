import { Loader2, Save, Star, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';

import { getFilmCanisterSrc } from '@/components/FilmCanister';
import { Select } from '@/components/Select';
import { RecipeToneBar } from '@/components/RecipeColorSwatch';
import { adminApiClient } from '@/services/adminApiClient';
import { ApiError } from '@/services/nc41ApiClient';
import {
  CommunityRecipeSource,
  CommunityRecipeStatus,
  type AdminCommunityRecipe,
  type AdminCreateCommunityRecipeRequest,
} from '@/types/api';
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

interface AdminRecipeModalProps {
  open: boolean;
  recipe: AdminCommunityRecipe | null;
  onClose: () => void;
  onSaved: (saved: AdminCommunityRecipe, mode: 'create' | 'edit') => void;
}

function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of raw.split(',')) {
    const clean = part.trim().replace(/^#+/, '').toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    list.push(clean);
    if (list.length >= 8) break;
  }
  return list;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function AdminRecipeModal({
  open,
  recipe,
  onClose,
  onSaved,
}: AdminRecipeModalProps) {
  const isEdit = Boolean(recipe);

  const [name, setName] = useState(recipe?.name ?? '');
  const [authorName, setAuthorName] = useState(
    recipe?.authorName ?? 'NC41 Admin'
  );
  const [source, setSource] = useState<CommunityRecipeSource>(
    (recipe?.source as CommunityRecipeSource) ?? CommunityRecipeSource.COMMUNITY
  );
  const [sourceName, setSourceName] = useState(
    recipe?.sourceName ?? 'NC41 Community'
  );
  const [sourceUrl, setSourceUrl] = useState(recipe?.sourceUrl ?? '');
  const [status, setStatus] = useState<CommunityRecipeStatus>(
    recipe?.status ?? CommunityRecipeStatus.PUBLISHED
  );
  const [featured, setFeatured] = useState(recipe?.featured ?? false);
  const [sourceLikesCount, setSourceLikesCount] = useState(
    recipe?.sourceLikesCount ?? 0
  );
  const [sensor, setSensor] = useState(recipe?.sensor ?? 'X-Trans V');
  const [cameraModel, setCameraModel] = useState(recipe?.cameraModel ?? '');
  const [lighting, setLighting] = useState(recipe?.lighting ?? 'All-Day');
  const [tagsInput, setTagsInput] = useState(recipe?.tags.join(', ') ?? '');
  const [summary, setSummary] = useState(recipe?.summary ?? '');

  // Fujifilm Q-Menu params
  const [filmStock, setFilmStock] = useState<FilmStockId>(
    recipe?.filmStock ?? FilmStockId.CLASSIC_NEG
  );
  const [dynamicRange, setDynamicRange] = useState<DynamicRangeMode>(
    recipe?.dynamicRange ?? DynamicRangeMode.DR400
  );
  const [wbMode, setWbMode] = useState<WhiteBalanceMode>(
    recipe?.wbMode ?? WhiteBalanceMode.KELVIN
  );
  const [wbKelvin, setWbKelvin] = useState(recipe?.wbKelvin ?? 5500);
  const [wbShiftRed, setWbShiftRed] = useState(recipe?.wbShiftRed ?? 0);
  const [wbShiftBlue, setWbShiftBlue] = useState(recipe?.wbShiftBlue ?? 0);
  const [highlightTone, setHighlightTone] = useState(
    recipe?.highlightTone ?? 0
  );
  const [shadowTone, setShadowTone] = useState(recipe?.shadowTone ?? 0);
  const [color, setColor] = useState(recipe?.color ?? 0);
  const [colorChromeEffect, setColorChromeEffect] = useState<EffectStrength>(
    recipe?.colorChromeEffect ?? EffectStrength.OFF
  );
  const [colorChromeBlue, setColorChromeBlue] = useState<EffectStrength>(
    recipe?.colorChromeBlue ?? EffectStrength.OFF
  );
  const [clarity, setClarity] = useState(recipe?.clarity ?? 0);
  const [sharpness, setSharpness] = useState(recipe?.sharpness ?? 0);
  const [noiseReduction, setNoiseReduction] = useState(
    recipe?.noiseReduction ?? 0
  );
  const [grain, setGrain] = useState<GrainMode>(
    recipe?.grain ?? GrainMode.OFF
  );
  const [grainSize, setGrainSize] = useState<GrainSizeMode>(
    recipe?.grainSize ?? GrainSizeMode.SMALL
  );
  const [includeExposure, setIncludeExposure] = useState(
    recipe?.includeExposure ?? false
  );
  const [exposureEv, setExposureEv] = useState(recipe?.exposureEv ?? 0);

  // Source notes
  const [sourceWbLabel, setSourceWbLabel] = useState(
    recipe?.sourceWbLabel ?? ''
  );
  const [sourceDynamicRangeLabel, setSourceDynamicRangeLabel] = useState(
    recipe?.sourceDynamicRangeLabel ?? ''
  );
  const [sourceExposureNote, setSourceExposureNote] = useState(
    recipe?.sourceExposureNote ?? ''
  );
  const [sourceIsoNote, setSourceIsoNote] = useState(
    recipe?.sourceIsoNote ?? ''
  );

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const handleSourceChange = (nextSource: CommunityRecipeSource) => {
    setSource(nextSource);
    if (
      !sourceName ||
      sourceName === 'NC41 Community' ||
      sourceName === 'Fujifilm X Weekly' ||
      sourceName === 'FUJISTYLE'
    ) {
      setSourceName(
        nextSource === CommunityRecipeSource.FUJIXWEEKLY
          ? 'Fujifilm X Weekly'
          : nextSource === CommunityRecipeSource.FUJISTYLE
            ? 'FUJISTYLE'
            : 'NC41 Community'
      );
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Vui lòng nhập tên công thức.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    const payload: AdminCreateCommunityRecipeRequest = {
      name: trimmedName,
      authorName: authorName.trim() || 'NC41 Admin',
      source,
      sourceName: sourceName.trim() || 'NC41 Community',
      sourceUrl: sourceUrl.trim() || undefined,
      status,
      featured,
      sourceLikesCount: Math.max(0, Math.round(sourceLikesCount)),
      sensor: sensor.trim() || undefined,
      cameraModel: cameraModel.trim() || undefined,
      lighting: lighting.trim() || undefined,
      tags: parseTagsInput(tagsInput),
      summary: summary.trim() || undefined,
      filmStock,
      includeExposure,
      exposureEv: includeExposure ? clamp(exposureEv, -3, 3) : 0,
      dynamicRange,
      highlightTone: clamp(highlightTone, -2, 4),
      shadowTone: clamp(shadowTone, -2, 4),
      color: clamp(color, -4, 4),
      colorChromeEffect,
      colorChromeBlue,
      wbMode,
      wbKelvin: clamp(Math.round(wbKelvin), 2500, 10000),
      wbShiftRed: clamp(Math.round(wbShiftRed), -9, 9),
      wbShiftBlue: clamp(Math.round(wbShiftBlue), -9, 9),
      clarity: clamp(clarity, -5, 5),
      sharpness: clamp(sharpness, -4, 4),
      noiseReduction: clamp(noiseReduction, -4, 4),
      grain,
      grainSize,
      sourceWbLabel: sourceWbLabel.trim() || undefined,
      sourceDynamicRangeLabel: sourceDynamicRangeLabel.trim() || undefined,
      sourceExposureNote: sourceExposureNote.trim() || undefined,
      sourceIsoNote: sourceIsoNote.trim() || undefined,
    };

    try {
      const saved =
        isEdit && recipe
          ? await adminApiClient.updateCommunityRecipe(recipe.id, payload)
          : await adminApiClient.createCommunityRecipe(payload);
      onSaved(saved, isEdit ? 'edit' : 'create');
    } catch (err) {
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Không thể lưu công thức.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'h-9 w-full rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-3 text-sm text-white placeholder-[#666666] outline-none focus:border-white';
  const labelClass = 'text-xs font-medium text-[#9A9A9A]';

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-xs">
      <div
        className="absolute inset-0"
        onClick={() => {
          if (!submitting) onClose();
        }}
        aria-hidden="true"
      />

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-[780px] flex-col overflow-hidden rounded-2xl border border-[#2A2A2A] bg-[#111111] shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[#222222] px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={getFilmCanisterSrc(filmStock)}
              alt={FILM_STOCK_META[filmStock].displayName}
              className="h-8 w-[42px] shrink-0 object-contain"
            />
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-white">
                {isEdit ? `Chỉnh sửa: ${recipe?.name}` : 'Thêm công thức cộng đồng'}
              </h2>
              <p className="font-mono-tech truncate text-xs text-[#8A8A8A]">
                {FILM_STOCK_META[filmStock].displayName} ·{' '}
                {wbMode === WhiteBalanceMode.KELVIN
                  ? `${wbKelvin}K`
                  : WHITE_BALANCE_META[wbMode].shortLabel}{' '}
                R{formatSignedInt(wbShiftRed)} B{formatSignedInt(wbShiftBlue)}{' '}
                · H {formatHalfStep(highlightTone)} / S{' '}
                {formatHalfStep(shadowTone)}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#2A2A2A] bg-[#181818] text-[#B8B8B8] hover:text-white"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Swatch Bar */}
        <div className="shrink-0 border-b border-[#222222] px-6 py-2.5">
          <RecipeToneBar
            filmStock={filmStock}
            wbMode={wbMode}
            wbKelvin={wbKelvin}
            wbShiftRed={wbShiftRed}
            wbShiftBlue={wbShiftBlue}
            color={color}
            highlightTone={highlightTone}
            shadowTone={shadowTone}
            heightClass="h-2"
          />
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div className="flex flex-col gap-6">
            {errorMsg && (
              <div className="rounded-xl border border-[#D93F3F]/40 bg-[#D93F3F]/10 px-4 py-2.5 text-xs text-[#FF8A8A]">
                {errorMsg}
              </div>
            )}

            {/* Metadata Section */}
            <section className="flex flex-col gap-3.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#7A7A7A]">
                Thông tin & Trạng thái
              </h3>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-name" className={labelClass}>
                    Tên công thức *
                  </label>
                  <input
                    id="admin-r-name"
                    type="text"
                    required
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Classic Cuban Negative"
                    className={inputClass}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-author" className={labelClass}>
                    Tác giả
                  </label>
                  <input
                    id="admin-r-author"
                    type="text"
                    maxLength={80}
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-source" className={labelClass}>
                    Nguồn
                  </label>
                  <Select
                    id="admin-r-source"
                    size="sm"
                    sheetTitle="Nguồn"
                    value={source}
                    onChange={(val) =>
                      handleSourceChange(val as CommunityRecipeSource)
                    }
                    className="h-9"
                    options={[
                      {
                        value: CommunityRecipeSource.COMMUNITY,
                        label: 'NC41 Community',
                      },
                      {
                        value: CommunityRecipeSource.FUJIXWEEKLY,
                        label: 'Fujifilm X Weekly',
                      },
                      {
                        value: CommunityRecipeSource.FUJISTYLE,
                        label: 'FUJISTYLE',
                      },
                    ]}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-source-name" className={labelClass}>
                    Tên nguồn hiển thị
                  </label>
                  <input
                    id="admin-r-source-name"
                    type="text"
                    maxLength={60}
                    value={sourceName}
                    onChange={(e) => setSourceName(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-status" className={labelClass}>
                    Trạng thái
                  </label>
                  <Select
                    id="admin-r-status"
                    size="sm"
                    sheetTitle="Trạng thái"
                    value={status}
                    onChange={(val) => setStatus(val as CommunityRecipeStatus)}
                    className="h-9"
                    options={[
                      {
                        value: CommunityRecipeStatus.PUBLISHED,
                        label: 'Published (Hiển thị)',
                      },
                      {
                        value: CommunityRecipeStatus.PENDING,
                        label: 'Pending (Chờ duyệt)',
                      },
                      {
                        value: CommunityRecipeStatus.ARCHIVED,
                        label: 'Archived (Đã ẩn)',
                      },
                    ]}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className={labelClass}>Nổi bật</span>
                  <button
                    type="button"
                    aria-pressed={featured}
                    onClick={() => setFeatured((prev) => !prev)}
                    className={`flex h-9 items-center justify-between rounded-lg border px-3 text-sm font-medium transition-colors ${
                      featured
                        ? 'border-[#E5A93C] bg-[#E5A93C]/12 text-[#F4CA73]'
                        : 'border-[#2A2A2A] bg-[#0A0A0A] text-[#9A9A9A]'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Star
                        className={`h-4 w-4 ${featured ? 'fill-[#E5A93C] text-[#E5A93C]' : ''}`}
                      />
                      {featured ? 'Đang gắn Nổi bật' : 'Bình thường'}
                    </span>
                    <span className="font-mono-tech text-xs">
                      {featured ? 'ON' : 'OFF'}
                    </span>
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-sensor" className={labelClass}>
                    Cảm biến
                  </label>
                  <input
                    id="admin-r-sensor"
                    type="text"
                    maxLength={40}
                    value={sensor}
                    onChange={(e) => setSensor(e.target.value)}
                    placeholder="X-Trans V"
                    className={inputClass}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-camera" className={labelClass}>
                    Máy ảnh
                  </label>
                  <input
                    id="admin-r-camera"
                    type="text"
                    maxLength={60}
                    value={cameraModel}
                    onChange={(e) => setCameraModel(e.target.value)}
                    placeholder="X100VI, X-T5..."
                    className={inputClass}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-lighting" className={labelClass}>
                    Ánh sáng
                  </label>
                  <input
                    id="admin-r-lighting"
                    type="text"
                    maxLength={40}
                    value={lighting}
                    onChange={(e) => setLighting(e.target.value)}
                    placeholder="Daylight, Golden Hour..."
                    className={inputClass}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-likes" className={labelClass}>
                    Lượt thích nguồn gốc
                  </label>
                  <input
                    id="admin-r-likes"
                    type="number"
                    min={0}
                    max={1000000}
                    value={sourceLikesCount}
                    onChange={(e) =>
                      setSourceLikesCount(
                        Math.max(0, Number.parseInt(e.target.value, 10) || 0)
                      )
                    }
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-source-url" className={labelClass}>
                    Source URL
                  </label>
                  <input
                    id="admin-r-source-url"
                    type="url"
                    maxLength={500}
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://fujixweekly.com/..."
                    className={inputClass}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-tags" className={labelClass}>
                    Tags (phân tách dấu phẩy, tối đa 8)
                  </label>
                  <input
                    id="admin-r-tags"
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="warm, street, kodak"
                    className={`${inputClass} font-mono-tech`}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="admin-r-summary" className={labelClass}>
                  Mô tả ngắn
                </label>
                <textarea
                  id="admin-r-summary"
                  rows={2}
                  maxLength={300}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  className="w-full resize-none rounded-lg border border-[#2A2A2A] bg-[#0A0A0A] px-3 py-2 text-sm text-white placeholder-[#666666] outline-none focus:border-white"
                />
              </div>
            </section>

            {/* Fujifilm Parameters Section */}
            <section className="flex flex-col gap-3.5 border-t border-[#222222] pt-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#7A7A7A]">
                Thông số Fujifilm Q-Menu
              </h3>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="col-span-2 flex flex-col gap-1.5">
                  <label htmlFor="admin-r-stock" className={labelClass}>
                    Film Simulation
                  </label>
                  <Select
                    id="admin-r-stock"
                    size="sm"
                    sheetTitle="Film Simulation"
                    value={filmStock}
                    onChange={(val) => setFilmStock(val as FilmStockId)}
                    className="h-9"
                    options={ORDERED_FILM_STOCKS.map((stock) => ({
                      value: stock,
                      label: FILM_STOCK_META[stock].displayName,
                    }))}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-dr" className={labelClass}>
                    Dynamic Range
                  </label>
                  <Select
                    id="admin-r-dr"
                    size="sm"
                    sheetTitle="Dynamic Range"
                    value={dynamicRange}
                    onChange={(val) =>
                      setDynamicRange(val as DynamicRangeMode)
                    }
                    className="h-9"
                    options={DYNAMIC_RANGE_MODES.map((dr) => ({
                      value: dr,
                      label: DYNAMIC_RANGE_META[dr].label,
                    }))}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-wb" className={labelClass}>
                    White Balance
                  </label>
                  <Select
                    id="admin-r-wb"
                    size="sm"
                    sheetTitle="White Balance"
                    value={wbMode}
                    onChange={(val) => setWbMode(val as WhiteBalanceMode)}
                    className="h-9"
                    options={WHITE_BALANCE_MODES.map((m) => ({
                      value: m,
                      label: WHITE_BALANCE_META[m].fullLabel,
                    }))}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-kelvin" className={labelClass}>
                    WB Kelvin
                  </label>
                  <input
                    id="admin-r-kelvin"
                    type="number"
                    min={2500}
                    max={10000}
                    step={100}
                    disabled={wbMode !== WhiteBalanceMode.KELVIN}
                    value={wbKelvin}
                    onChange={(e) =>
                      setWbKelvin(Number.parseInt(e.target.value, 10) || 5500)
                    }
                    className={`${inputClass} font-mono-tech disabled:opacity-45`}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-wbr" className={labelClass}>
                    WB Shift Red (-9..+9)
                  </label>
                  <input
                    id="admin-r-wbr"
                    type="number"
                    min={-9}
                    max={9}
                    value={wbShiftRed}
                    onChange={(e) =>
                      setWbShiftRed(Number.parseInt(e.target.value, 10) || 0)
                    }
                    className={`${inputClass} font-mono-tech`}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-wbb" className={labelClass}>
                    WB Shift Blue (-9..+9)
                  </label>
                  <input
                    id="admin-r-wbb"
                    type="number"
                    min={-9}
                    max={9}
                    value={wbShiftBlue}
                    onChange={(e) =>
                      setWbShiftBlue(Number.parseInt(e.target.value, 10) || 0)
                    }
                    className={`${inputClass} font-mono-tech`}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-color" className={labelClass}>
                    Color (-4..+4)
                  </label>
                  <input
                    id="admin-r-color"
                    type="number"
                    min={-4}
                    max={4}
                    step={1}
                    value={color}
                    onChange={(e) =>
                      setColor(Number.parseFloat(e.target.value) || 0)
                    }
                    className={`${inputClass} font-mono-tech`}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-hl" className={labelClass}>
                    Highlight (-2..+4)
                  </label>
                  <input
                    id="admin-r-hl"
                    type="number"
                    min={-2}
                    max={4}
                    step={0.5}
                    value={highlightTone}
                    onChange={(e) =>
                      setHighlightTone(Number.parseFloat(e.target.value) || 0)
                    }
                    className={`${inputClass} font-mono-tech`}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-sh" className={labelClass}>
                    Shadow (-2..+4)
                  </label>
                  <input
                    id="admin-r-sh"
                    type="number"
                    min={-2}
                    max={4}
                    step={0.5}
                    value={shadowTone}
                    onChange={(e) =>
                      setShadowTone(Number.parseFloat(e.target.value) || 0)
                    }
                    className={`${inputClass} font-mono-tech`}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-clarity" className={labelClass}>
                    Clarity (-5..+5)
                  </label>
                  <input
                    id="admin-r-clarity"
                    type="number"
                    min={-5}
                    max={5}
                    step={1}
                    value={clarity}
                    onChange={(e) =>
                      setClarity(Number.parseFloat(e.target.value) || 0)
                    }
                    className={`${inputClass} font-mono-tech`}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-sharp" className={labelClass}>
                    Sharpness (-4..+4)
                  </label>
                  <input
                    id="admin-r-sharp"
                    type="number"
                    min={-4}
                    max={4}
                    step={1}
                    value={sharpness}
                    onChange={(e) =>
                      setSharpness(Number.parseFloat(e.target.value) || 0)
                    }
                    className={`${inputClass} font-mono-tech`}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-nr" className={labelClass}>
                    Noise Reduct. (-4..+4)
                  </label>
                  <input
                    id="admin-r-nr"
                    type="number"
                    min={-4}
                    max={4}
                    step={1}
                    value={noiseReduction}
                    onChange={(e) =>
                      setNoiseReduction(Number.parseFloat(e.target.value) || 0)
                    }
                    className={`${inputClass} font-mono-tech`}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-cce" className={labelClass}>
                    Color Chrome
                  </label>
                  <Select
                    id="admin-r-cce"
                    size="sm"
                    sheetTitle="Color Chrome"
                    value={colorChromeEffect}
                    onChange={(val) =>
                      setColorChromeEffect(val as EffectStrength)
                    }
                    className="h-9"
                    options={EFFECT_STRENGTH_OPTIONS.map((opt) => ({
                      value: opt,
                      label: EFFECT_STRENGTH_META[opt].label,
                    }))}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-ccb" className={labelClass}>
                    Chrome FX Blue
                  </label>
                  <Select
                    id="admin-r-ccb"
                    size="sm"
                    sheetTitle="Chrome FX Blue"
                    value={colorChromeBlue}
                    onChange={(val) =>
                      setColorChromeBlue(val as EffectStrength)
                    }
                    className="h-9"
                    options={EFFECT_STRENGTH_OPTIONS.map((opt) => ({
                      value: opt,
                      label: EFFECT_STRENGTH_META[opt].label,
                    }))}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-grain" className={labelClass}>
                    Grain Effect
                  </label>
                  <Select
                    id="admin-r-grain"
                    size="sm"
                    sheetTitle="Grain Effect"
                    value={grain}
                    onChange={(val) => setGrain(val as GrainMode)}
                    className="h-9"
                    options={GRAIN_MODE_OPTIONS.map((opt) => ({
                      value: opt,
                      label: GRAIN_MODE_META[opt].label,
                    }))}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-grain-size" className={labelClass}>
                    Grain Size
                  </label>
                  <Select
                    id="admin-r-grain-size"
                    size="sm"
                    sheetTitle="Grain Size"
                    disabled={grain === GrainMode.OFF}
                    value={grainSize}
                    onChange={(val) => setGrainSize(val as GrainSizeMode)}
                    className="h-9"
                    options={GRAIN_SIZE_OPTIONS.map((opt) => ({
                      value: opt,
                      label: GRAIN_SIZE_META[opt].label,
                    }))}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className={labelClass}>Cố định Exposure</span>
                  <button
                    type="button"
                    onClick={() => setIncludeExposure((prev) => !prev)}
                    className={`h-9 rounded-lg border px-3 text-left text-xs font-medium ${
                      includeExposure
                        ? 'border-white bg-[#1A1A1A] text-white'
                        : 'border-[#2A2A2A] bg-[#0A0A0A] text-[#8A8A8A]'
                    }`}
                  >
                    {includeExposure ? 'Có (Bật)' : 'Auto (Tắt)'}
                  </button>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-ev" className={labelClass}>
                    Exposure EV (-3..+3)
                  </label>
                  <input
                    id="admin-r-ev"
                    type="number"
                    min={-3}
                    max={3}
                    step={0.3}
                    disabled={!includeExposure}
                    value={exposureEv}
                    onChange={(e) =>
                      setExposureEv(Number.parseFloat(e.target.value) || 0)
                    }
                    className={`${inputClass} font-mono-tech disabled:opacity-45`}
                  />
                </div>
              </div>
            </section>

            {/* Original Camera Notes */}
            <section className="flex flex-col gap-3.5 border-t border-[#222222] pt-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#7A7A7A]">
                Ghi chú thông số gốc (tùy chọn)
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-swb" className={labelClass}>
                    WB gốc
                  </label>
                  <input
                    id="admin-r-swb"
                    type="text"
                    maxLength={60}
                    value={sourceWbLabel}
                    onChange={(e) => setSourceWbLabel(e.target.value)}
                    placeholder="Daylight"
                    className={inputClass}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-sdr" className={labelClass}>
                    DR gốc
                  </label>
                  <input
                    id="admin-r-sdr"
                    type="text"
                    maxLength={40}
                    value={sourceDynamicRangeLabel}
                    onChange={(e) =>
                      setSourceDynamicRangeLabel(e.target.value)
                    }
                    placeholder="DR-Auto"
                    className={inputClass}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-sexp" className={labelClass}>
                    Phơi sáng
                  </label>
                  <input
                    id="admin-r-sexp"
                    type="text"
                    maxLength={80}
                    value={sourceExposureNote}
                    onChange={(e) => setSourceExposureNote(e.target.value)}
                    placeholder="+1/3 to +2/3"
                    className={inputClass}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="admin-r-siso" className={labelClass}>
                    ISO khuyến nghị
                  </label>
                  <input
                    id="admin-r-siso"
                    type="text"
                    maxLength={120}
                    value={sourceIsoNote}
                    onChange={(e) => setSourceIsoNote(e.target.value)}
                    placeholder="Auto, up to 6400"
                    className={inputClass}
                  />
                </div>
              </div>
            </section>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-3 border-t border-[#222222] bg-[#111111] px-6 py-4">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl border border-[#2A2A2A] bg-[#1A1A1A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#222222] disabled:opacity-50"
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
              <Save className="h-3.5 w-3.5" />
            )}
            {submitting
              ? 'Đang lưu...'
              : isEdit
                ? 'Lưu thay đổi'
                : 'Tạo công thức'}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
