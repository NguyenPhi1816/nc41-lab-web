import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Info,
  Loader2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { getFilmCanisterSrc } from '@/components/FilmCanister';
import { RecipeToneBar, WbShiftMiniGrid } from '@/components/RecipeColorSwatch';
import { isSafeHttpUrl } from '@/services/googleAuth';
import {
  nc41ApiClient,
  resolvePublicAssetUrl,
} from '@/services/nc41ApiClient';
import { useAuthStore } from '@/store/useAuthStore';
import type { ApiCommunityRecipe } from '@/types/api';
import {
  DYNAMIC_RANGE_META,
  EFFECT_STRENGTH_META,
  FILM_STOCK_META,
  GRAIN_MODE_META,
  GRAIN_SIZE_META,
  GrainMode,
  WHITE_BALANCE_META,
  WhiteBalanceMode,
} from '@/types/film';
import { formatEv, formatHalfStep, formatSignedInt } from '@/utils/formatters';

interface CommunityRecipeDetailSheetProps {
  recipe: ApiCommunityRecipe | null;
  open: boolean;
  isSaved: boolean;
  isSaving: boolean;
  hasActiveEditorImage: boolean;
  hasRecentPhoto: boolean;
  onClose: () => void;
  onApply: (recipe: ApiCommunityRecipe) => Promise<void> | void;
  onApplyOnLatestRecent?: (recipe: ApiCommunityRecipe) => Promise<void> | void;
  onSave: (
    recipe: ApiCommunityRecipe,
    customName?: string
  ) => Promise<boolean>;
  onDelete?: (recipe: ApiCommunityRecipe) => Promise<boolean>;
}

function isConvertedCameraWbPreset(recipe: ApiCommunityRecipe): boolean {
  if (!recipe.sourceWbLabel) return false;
  const label = recipe.sourceWbLabel.trim().toLowerCase();
  if (!label) return false;
  if (recipe.wbMode !== WhiteBalanceMode.KELVIN) return false;
  // If sourceWbLabel is already a pure Kelvin number like "5300K", it wasn't converted from a preset
  if (/^\d{3,5}\s*k$/i.test(label)) return false;
  return true;
}

export function CommunityRecipeDetailSheet({
  recipe: initialRecipe,
  open,
  isSaved,
  isSaving,
  hasActiveEditorImage,
  hasRecentPhoto,
  onClose,
  onApply,
  onApplyOnLatestRecent,
  onSave,
  onDelete,
}: CommunityRecipeDetailSheetProps) {
  const authUser = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [detailRecipe, setDetailRecipe] = useState<ApiCommunityRecipe | null>(
    null
  );
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [loadedFullUrl, setLoadedFullUrl] = useState<string | null>(null);

  const activeRecipe =
    detailRecipe && initialRecipe && detailRecipe.id === initialRecipe.id
      ? detailRecipe
      : initialRecipe;

  useEffect(() => {
    if (!open || !initialRecipe) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, initialRecipe, onClose]);

  useEffect(() => {
    if (!open || !initialRecipe) return;
    const controller = new AbortController();
    const idOrSlug = initialRecipe.slug || initialRecipe.id;
    let active = true;

    const loadDetail = async () => {
      setLoadingDetail(true);
      try {
        const fresh = await nc41ApiClient.getCommunityRecipeDetail(
          idOrSlug,
          controller.signal
        );
        if (active) {
          setDetailRecipe(fresh);
        }
      } catch {
        // Keep initialRecipe data from list if detail fetch fails
      } finally {
        if (active) {
          setLoadingDetail(false);
        }
      }
    };

    void loadDetail();
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, initialRecipe]);

  if (!open || !activeRecipe || typeof document === 'undefined') {
    return null;
  }

  const isOwner = Boolean(
    isAuthenticated &&
      authUser?.id &&
      activeRecipe.submittedByUserId &&
      activeRecipe.submittedByUserId === authUser.id
  );

  const wbDisplay =
    activeRecipe.wbMode === WhiteBalanceMode.KELVIN
      ? `${activeRecipe.wbKelvin}K`
      : WHITE_BALANCE_META[activeRecipe.wbMode].fullLabel;

  const grainDisplay =
    activeRecipe.grain === GrainMode.OFF
      ? 'Tắt'
      : `${GRAIN_MODE_META[activeRecipe.grain].label} · ${GRAIN_SIZE_META[activeRecipe.grainSize].label}`;

  const qMenuCells: { code: string; label: string; value: string }[] = [
    {
      code: 'FILM',
      label: 'Giả lập film',
      value: FILM_STOCK_META[activeRecipe.filmStock].displayName,
    },
    {
      code: 'DR',
      label: 'Dải tương phản',
      value:
        activeRecipe.sourceDynamicRangeLabel ||
        DYNAMIC_RANGE_META[activeRecipe.dynamicRange].label,
    },
    {
      code: 'GRAIN',
      label: 'Hiệu ứng hạt',
      value: grainDisplay,
    },
    {
      code: 'CCE',
      label: 'Hiệu ứng Chrome',
      value: EFFECT_STRENGTH_META[activeRecipe.colorChromeEffect].label,
    },
    {
      code: 'CCB',
      label: 'Hiệu ứng xanh',
      value: EFFECT_STRENGTH_META[activeRecipe.colorChromeBlue].label,
    },
    {
      code: 'WB',
      label: 'Cân bằng trắng',
      value: wbDisplay,
    },
    {
      code: 'SHIFT',
      label: 'Dịch chuyển WB',
      value: `R${formatSignedInt(activeRecipe.wbShiftRed)} B${formatSignedInt(activeRecipe.wbShiftBlue)}`,
    },
    {
      code: 'H',
      label: 'Vùng sáng',
      value: formatHalfStep(activeRecipe.highlightTone),
    },
    {
      code: 'S',
      label: 'Vùng tối',
      value: formatHalfStep(activeRecipe.shadowTone),
    },
    {
      code: 'COLOR',
      label: 'Độ màu',
      value: formatSignedInt(Math.round(activeRecipe.color)),
    },
    {
      code: 'SHARP',
      label: 'Độ nét',
      value: formatSignedInt(Math.round(activeRecipe.sharpness)),
    },
    {
      code: 'NR',
      label: 'Giảm nhiễu',
      value: formatSignedInt(Math.round(activeRecipe.noiseReduction)),
    },
    {
      code: 'CL',
      label: 'Độ trong (Clarity)',
      value: formatSignedInt(Math.round(activeRecipe.clarity)),
    },
    {
      code: 'EV',
      label: 'Phơi sáng',
      value: activeRecipe.includeExposure
        ? `${formatEv(activeRecipe.exposureEv)} EV`
        : 'Tự động / Không cố định',
    },
  ];

  const hasCameraNotes = Boolean(
    activeRecipe.sourceWbLabel ||
      activeRecipe.sourceDynamicRangeLabel ||
      activeRecipe.sourceExposureNote ||
      activeRecipe.sourceIsoNote
  );
  const convertedWbPreset = isConvertedCameraWbPreset(activeRecipe);
  const safeSourceUrl =
    activeRecipe.sourceUrl && isSafeHttpUrl(activeRecipe.sourceUrl)
      ? activeRecipe.sourceUrl
      : null;
  const previewFullSrc = resolvePublicAssetUrl(activeRecipe.previewImageUrl);
  const previewThumbSrc = resolvePublicAssetUrl(activeRecipe.previewThumbUrl);
  const detailPreviewSrc = previewFullSrc ?? previewThumbSrc;
  const hasSeparateThumb = Boolean(
    previewFullSrc && previewThumbSrc && previewFullSrc !== previewThumbSrc
  );
  const isFullLoaded = Boolean(
    previewFullSrc && loadedFullUrl === previewFullSrc
  );

  const handleDeleteConfirm = async () => {
    if (!onDelete || deleting) return;
    setDeleting(true);
    try {
      const ok = await onDelete(activeRecipe);
      if (ok) {
        setConfirmDelete(false);
        onClose();
      }
    } finally {
      setDeleting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs">
      <div
        className="absolute inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={activeRecipe.name}
        className="relative z-10 flex max-h-[92dvh] w-full max-w-[480px] flex-col overflow-hidden rounded-t-3xl border-x border-t border-[#2A2A2A] bg-[#111111] shadow-2xl"
      >
        {/* Mobile grab handle */}
        <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-[#3A3A3A]" />

        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#222222] px-5 pb-4 pt-4">
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            <img
              src={getFilmCanisterSrc(activeRecipe.filmStock)}
              alt={FILM_STOCK_META[activeRecipe.filmStock].displayName}
              className="mt-0.5 h-10 w-[52px] shrink-0 object-contain"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-lg font-semibold tracking-tight text-white">
                  {activeRecipe.name}
                </h2>
                {loadingDetail && (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#7A7A7A]" />
                )}
              </div>

              {/* Quiet unboxed metadata line */}
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#9A9A9A]">
                <span className="font-medium text-white/90">
                  {FILM_STOCK_META[activeRecipe.filmStock].displayName}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeRecipe.sourceName}</span>
                <span aria-hidden="true">·</span>
                <span>{activeRecipe.authorName}</span>
                {activeRecipe.sensor && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tech text-[11px]">
                      {activeRecipe.sensor}
                    </span>
                  </>
                )}
                {activeRecipe.cameraModel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tech text-[11px]">
                      {activeRecipe.cameraModel}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#2A2A2A] bg-[#1A1A1A] text-[#B8B8B8] transition-colors hover:text-white"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="flex flex-col gap-5">
            {detailPreviewSrc && (
              <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-[#262626] bg-[#0A0A0A]">
                {hasSeparateThumb && previewThumbSrc && !isFullLoaded && (
                  <img
                    src={previewThumbSrc}
                    alt=""
                    aria-hidden="true"
                    className="h-full w-full object-cover"
                  />
                )}
                <img
                  src={detailPreviewSrc}
                  alt={activeRecipe.name}
                  onLoad={() => {
                    if (previewFullSrc) {
                      setLoadedFullUrl(previewFullSrc);
                    }
                  }}
                  className={`h-full w-full object-cover transition-opacity duration-200 ${
                    hasSeparateThumb
                      ? `absolute inset-0 ${isFullLoaded ? 'opacity-100' : 'opacity-0'}`
                      : ''
                  }`}
                />
              </div>
            )}

            {/* Tone Swatch + WB Shift Reticle */}
            <div className="flex flex-col gap-3">
              <RecipeToneBar
                filmStock={activeRecipe.filmStock}
                wbMode={activeRecipe.wbMode}
                wbKelvin={activeRecipe.wbKelvin}
                wbShiftRed={activeRecipe.wbShiftRed}
                wbShiftBlue={activeRecipe.wbShiftBlue}
                color={activeRecipe.color}
                highlightTone={activeRecipe.highlightTone}
                shadowTone={activeRecipe.shadowTone}
                heightClass="h-3"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <WbShiftMiniGrid
                  wbShiftRed={activeRecipe.wbShiftRed}
                  wbShiftBlue={activeRecipe.wbShiftBlue}
                />

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-tech text-xs tabular-nums text-[#9A9A9A]">
                  {activeRecipe.lighting && (
                    <span>Ánh sáng: {activeRecipe.lighting}</span>
                  )}
                  <span>{activeRecipe.saveCount} lượt lưu</span>
                  {activeRecipe.sourceLikesCount > 0 && (
                    <span>{activeRecipe.sourceLikesCount} thích gốc</span>
                  )}
                </div>
              </div>

              {activeRecipe.summary && (
                <p className="text-sm leading-relaxed text-[#CCCCCC]">
                  {activeRecipe.summary}
                </p>
              )}

              {activeRecipe.tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-tech text-[11px] text-[#8A8A8A]">
                  {activeRecipe.tags.map((tag) => (
                    <span key={tag}>#{tag}</span>
                  ))}
                </div>
              )}
            </div>

            {/* Fujifilm Q-Menu Parameter Grid */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold tracking-wide text-[#B8B8B8]">
                  Bảng thông số Fujifilm Q-Menu
                </h3>
                <span className="font-mono-tech text-[11px] tabular-nums text-[#7A7A7A]">
                  14 thông số
                </span>
              </div>

              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#262626] bg-[#262626]">
                {qMenuCells.map((cell) => (
                  <div
                    key={cell.code}
                    className="flex flex-col justify-between gap-1 bg-[#141414] px-3 py-2.5"
                  >
                    <span className="text-[11px] text-[#808080]">
                      {cell.label}
                    </span>
                    <span className="font-mono-tech truncate text-xs font-semibold tabular-nums text-white">
                      {cell.value}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {/* Original Camera Notes */}
            {hasCameraNotes && (
              <section className="flex flex-col gap-2 rounded-xl border border-[#262626] bg-[#161616] p-3.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Info className="h-3.5 w-3.5 text-[#E5A93C]" />
                  <span>Ghi chú thông số gốc trên máy ảnh</span>
                </div>

                {convertedWbPreset && (
                  <p className="text-xs leading-relaxed text-amber-200/90">
                    Công thức WB gốc trên máy ({activeRecipe.sourceWbLabel}) đã
                    được quy đổi sang nhiệt độ màu{' '}
                    <span className="font-mono-tech font-semibold tabular-nums">
                      {activeRecipe.wbKelvin}K
                    </span>{' '}
                    để hiển thị chính xác trong bộ xử lý NC41 Lab.
                  </p>
                )}

                <div className="grid grid-cols-1 gap-1.5 pt-0.5 text-xs">
                  {activeRecipe.sourceWbLabel && (
                    <div className="flex items-center justify-between gap-2 border-b border-[#222222] pb-1">
                      <span className="text-[#8A8A8A]">WB gốc</span>
                      <span className="font-mono-tech tabular-nums text-white">
                        {activeRecipe.sourceWbLabel}
                      </span>
                    </div>
                  )}
                  {activeRecipe.sourceDynamicRangeLabel && (
                    <div className="flex items-center justify-between gap-2 border-b border-[#222222] pb-1">
                      <span className="text-[#8A8A8A]">DR gốc</span>
                      <span className="font-mono-tech tabular-nums text-white">
                        {activeRecipe.sourceDynamicRangeLabel}
                      </span>
                    </div>
                  )}
                  {activeRecipe.sourceExposureNote && (
                    <div className="flex items-center justify-between gap-2 border-b border-[#222222] pb-1">
                      <span className="text-[#8A8A8A]">Phơi sáng</span>
                      <span className="font-mono-tech tabular-nums text-white">
                        {activeRecipe.sourceExposureNote}
                      </span>
                    </div>
                  )}
                  {activeRecipe.sourceIsoNote && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#8A8A8A]">ISO khuyến nghị</span>
                      <span className="font-mono-tech tabular-nums text-white">
                        {activeRecipe.sourceIsoNote}
                      </span>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Credit & Source Link */}
            <section className="flex flex-wrap items-center justify-between gap-2 border-t border-[#222222] pt-3.5 text-xs text-[#8E8E8E]">
              <div>
                Nguồn:{' '}
                <span className="font-medium text-white">
                  {activeRecipe.authorName}
                </span>{' '}
                · {activeRecipe.sourceName}
              </div>

              {safeSourceUrl && (
                <a
                  href={safeSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-white underline underline-offset-4 hover:text-[#E5A93C]"
                >
                  Xem bài gốc
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </section>

            {/* Owner Delete Confirmation */}
            {isOwner && onDelete && (
              <div className="flex items-center justify-between gap-3 border-t border-[#222222] pt-3">
                {confirmDelete ? (
                  <>
                    <span className="text-xs text-[#FF8A8A]">
                      Xác nhận xóa bài đăng khỏi cộng đồng?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-lg border border-[#2E2E2E] bg-[#1A1A1A] px-3 py-1.5 text-xs font-medium text-white"
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleDeleteConfirm()}
                        className="rounded-lg bg-[#E5484D] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {deleting ? 'Đang xóa...' : 'Xóa bài đăng'}
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FF7A7A] hover:text-[#FF9E9E]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Xóa bài đăng của tôi
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Action Footer */}
        <div className="flex shrink-0 flex-col gap-2 border-t border-[#222222] bg-[#111111] px-5 py-3.5">
          <button
            type="button"
            onClick={() => void onApply(activeRecipe)}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-xs font-semibold text-black transition-opacity active:opacity-85"
          >
            <SlidersHorizontal className="h-4 w-4" />
            {hasActiveEditorImage
              ? 'Áp dụng vào ảnh đang sửa'
              : 'Thử màu trong trình sửa'}
          </button>

          {!hasActiveEditorImage && hasRecentPhoto && onApplyOnLatestRecent && (
            <button
              type="button"
              onClick={() => void onApplyOnLatestRecent(activeRecipe)}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[#2E2E2E] bg-[#1A1A1A] px-3.5 py-3 text-xs font-medium text-white transition-colors hover:bg-[#222222]"
            >
              Thử trên ảnh gần nhất
            </button>
          )}

          <button
            type="button"
            disabled={isSaving}
            onClick={() => void onSave(activeRecipe)}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-4 py-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
              isSaved
                ? 'border-[#3A3A3A] bg-[#1D1D1D] text-[#E5A93C]'
                : 'border-[#2E2E2E] bg-[#1A1A1A] text-white hover:bg-[#242424]'
            }`}
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : isSaved ? (
              <BookmarkCheck className="h-3.5 w-3.5" />
            ) : (
              <Bookmark className="h-3.5 w-3.5" />
            )}
            {isSaved ? 'Lưu bản mới' : 'Lưu vào Công thức của tôi'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
