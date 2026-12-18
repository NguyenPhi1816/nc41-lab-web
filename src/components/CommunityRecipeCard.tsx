import {
  Bookmark,
  BookmarkCheck,
  Heart,
  Loader2,
  SlidersHorizontal,
  Star,
} from 'lucide-react';

import { getFilmCanisterSrc } from '@/components/FilmCanister';
import { RecipeToneBar } from '@/components/RecipeColorSwatch';
import type { ApiCommunityRecipe } from '@/types/api';
import {
  DYNAMIC_RANGE_META,
  FILM_STOCK_META,
  WHITE_BALANCE_META,
  WhiteBalanceMode,
} from '@/types/film';
import { formatHalfStep, formatSignedInt } from '@/utils/formatters';

interface CommunityRecipeCardProps {
  recipe: ApiCommunityRecipe;
  isSaved: boolean;
  isSaving: boolean;
  onOpenDetail: (recipe: ApiCommunityRecipe) => void;
  onApply: (recipe: ApiCommunityRecipe) => void;
  onSave: (recipe: ApiCommunityRecipe) => void;
}

export function CommunityRecipeCard({
  recipe,
  isSaved,
  isSaving,
  onOpenDetail,
  onApply,
  onSave,
}: CommunityRecipeCardProps) {
  const filmMeta = FILM_STOCK_META[recipe.filmStock];
  const wbLabel =
    recipe.sourceWbLabel ||
    (recipe.wbMode === WhiteBalanceMode.KELVIN
      ? `${recipe.wbKelvin}K`
      : WHITE_BALANCE_META[recipe.wbMode].shortLabel);
  const wbShift = `R${formatSignedInt(recipe.wbShiftRed)} B${formatSignedInt(recipe.wbShiftBlue)}`;
  const drLabel =
    recipe.sourceDynamicRangeLabel ||
    DYNAMIC_RANGE_META[recipe.dynamicRange].label;
  const toneColorSpec = `${formatHalfStep(recipe.highlightTone)} / ${formatHalfStep(recipe.shadowTone)} / ${formatSignedInt(Math.round(recipe.color))}`;
  const hardwareLabel =
    recipe.cameraModel && recipe.sensor
      ? `${recipe.sensor} · ${recipe.cameraModel}`
      : recipe.sensor || recipe.cameraModel || 'Fujifilm';

  return (
    <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#242424] bg-[#111111] transition-colors hover:border-[#3A3A3A]">
      {/* Clickable Top & Spec Body */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenDetail(recipe)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenDetail(recipe);
          }
        }}
        className="flex flex-1 cursor-pointer flex-col gap-3.5 p-4 text-left focus-visible:outline-2 focus-visible:outline-white"
      >
        {/* Title & Quiet Metadata */}
        <div className="flex items-start gap-3">
          <img
            src={getFilmCanisterSrc(recipe.filmStock)}
            alt={filmMeta.displayName}
            className="mt-0.5 h-8 w-[42px] shrink-0 object-contain"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-[15px] font-semibold tracking-tight text-white">
                {recipe.name}
              </h3>
              {recipe.featured && (
                <Star
                  className="h-3.5 w-3.5 shrink-0 fill-[#E5A93C] text-[#E5A93C]"
                  aria-label="Nổi bật"
                />
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-[#9A9A9A]">
              <span className="text-[#D4D4D4]">{filmMeta.displayName}</span>
              <span aria-hidden="true"> · </span>
              <span>{recipe.sourceName}</span>
            </p>
            <p className="truncate text-[11px] text-[#7A7A7A]">
              {recipe.authorName}
              {recipe.lighting ? ` · ${recipe.lighting}` : ''}
            </p>
          </div>
        </div>

        {/* Deterministic Film + WB Tone Bar */}
        <RecipeToneBar
          filmStock={recipe.filmStock}
          wbMode={recipe.wbMode}
          wbKelvin={recipe.wbKelvin}
          wbShiftRed={recipe.wbShiftRed}
          wbShiftBlue={recipe.wbShiftBlue}
          color={recipe.color}
          highlightTone={recipe.highlightTone}
          shadowTone={recipe.shadowTone}
          heightClass="h-2"
        />

        {/* Optional Summary */}
        {recipe.summary && (
          <p className="line-clamp-2 text-xs leading-relaxed text-[#A8A8A8]">
            {recipe.summary}
          </p>
        )}

        {/* Hairline 2x2 Camera Spec Readout */}
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#222222] bg-[#222222]">
          <div className="flex flex-col gap-0.5 bg-[#151515] px-2.5 py-2">
            <span className="text-[10px] text-[#7A7A7A]">WB & Shift</span>
            <span className="font-mono-tech truncate text-[11px] font-medium tabular-nums text-white">
              {wbLabel} · {wbShift}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 bg-[#151515] px-2.5 py-2">
            <span className="text-[10px] text-[#7A7A7A]">Dynamic Range</span>
            <span className="font-mono-tech truncate text-[11px] font-medium tabular-nums text-white">
              {drLabel}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 bg-[#151515] px-2.5 py-2">
            <span className="text-[10px] text-[#7A7A7A]">H / S / Color</span>
            <span className="font-mono-tech truncate text-[11px] font-medium tabular-nums text-white">
              {toneColorSpec}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 bg-[#151515] px-2.5 py-2">
            <span className="text-[10px] text-[#7A7A7A]">Cảm biến / Máy</span>
            <span className="font-mono-tech truncate text-[11px] font-medium tabular-nums text-white">
              {hardwareLabel}
            </span>
          </div>
        </div>

        {/* Quiet Unboxed Counts */}
        <div className="flex items-center justify-between gap-2 pt-0.5 font-mono-tech text-[11px] tabular-nums text-[#8A8A8A]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Bookmark className="h-3 w-3" />
              {recipe.saveCount}
            </span>
            {recipe.sourceLikesCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <Heart className="h-3 w-3" />
                {recipe.sourceLikesCount}
              </span>
            )}
          </div>
          {recipe.tags.length > 0 && (
            <span className="truncate text-[10px] text-[#6E6E6E]">
              {recipe.tags
                .slice(0, 2)
                .map((t) => `#${t}`)
                .join(' ')}
            </span>
          )}
        </div>
      </div>

      {/* Quick Actions Footer */}
      <div className="flex items-center gap-2 border-t border-[#1E1E1E] px-4 py-3">
        <button
          type="button"
          onClick={() => onApply(recipe)}
          className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white px-3 py-2 text-xs font-semibold text-black transition-opacity active:opacity-85"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
          Thử màu ngay
        </button>

        <button
          type="button"
          disabled={isSaving}
          onClick={() => onSave(recipe)}
          className={`flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
            isSaved
              ? 'border-[#3A3A3A] bg-[#1C1C1C] text-[#E5A93C]'
              : 'border-[#2A2A2A] bg-[#171717] text-white hover:bg-[#222222]'
          }`}
          aria-label={isSaved ? 'Đã lưu về bộ của tôi' : 'Lưu về bộ của tôi'}
        >
          {isSaving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : isSaved ? (
            <BookmarkCheck className="h-3.5 w-3.5" />
          ) : (
            <Bookmark className="h-3.5 w-3.5" />
          )}
          {isSaved ? 'Đã lưu' : 'Lưu'}
        </button>
      </div>
    </article>
  );
}

export function CommunityRecipeCardSkeleton() {
  return (
    <div className="flex flex-col gap-3.5 rounded-2xl border border-[#202020] bg-[#111111] p-4">
      <div className="flex items-start gap-3">
        <div className="h-8 w-[42px] animate-pulse rounded bg-[#1E1E1E]" />
        <div className="flex flex-1 flex-col gap-1.5">
          <div className="h-4 w-2/3 animate-pulse rounded bg-[#222222]" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-[#1B1B1B]" />
        </div>
      </div>
      <div className="h-2 w-full animate-pulse rounded-full bg-[#1F1F1F]" />
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#202020] bg-[#202020]">
        <div className="h-12 animate-pulse bg-[#151515]" />
        <div className="h-12 animate-pulse bg-[#151515]" />
        <div className="h-12 animate-pulse bg-[#151515]" />
        <div className="h-12 animate-pulse bg-[#151515]" />
      </div>
      <div className="flex gap-2 pt-1">
        <div className="h-10 flex-1 animate-pulse rounded-xl bg-[#222222]" />
        <div className="h-10 w-20 animate-pulse rounded-xl bg-[#1A1A1A]" />
      </div>
    </div>
  );
}
