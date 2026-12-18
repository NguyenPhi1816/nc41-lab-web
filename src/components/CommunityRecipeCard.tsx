import {
  Bookmark,
  BookmarkCheck,
  Loader2,
  Star,
} from 'lucide-react';

import { getFilmCanisterSrc } from '@/components/FilmCanister';
import { RecipeToneBar } from '@/components/RecipeColorSwatch';
import { resolvePublicAssetUrl } from '@/services/nc41ApiClient';
import type { ApiCommunityRecipe } from '@/types/api';
import {
  DYNAMIC_RANGE_META,
  FILM_STOCK_META,
  WHITE_BALANCE_META,
  WhiteBalanceMode,
} from '@/types/film';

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
  const drLabel =
    recipe.sourceDynamicRangeLabel ||
    DYNAMIC_RANGE_META[recipe.dynamicRange].label;
  const previewSrc = resolvePublicAssetUrl(
    recipe.previewThumbUrl ?? recipe.previewImageUrl
  );

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onOpenDetail(recipe)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenDetail(recipe);
        }
      }}
      className="flex cursor-pointer items-stretch gap-3.5 rounded-2xl border border-[#242424] bg-[#121212] p-3 text-left transition-colors active:bg-[#161616] focus-visible:outline-2 focus-visible:outline-white"
    >
      {/* Left: Square Recipe Preview Cover (or Canister fallback) */}
      <div className="flex h-[116px] w-[116px] shrink-0 items-center justify-center self-center overflow-hidden rounded-xl border border-[#262626] bg-[#0B0B0B]">
        {previewSrc ? (
          <img
            src={previewSrc}
            alt={recipe.name}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <img
            src={getFilmCanisterSrc(recipe.filmStock)}
            alt={filmMeta.displayName}
            className="h-12 w-16 object-contain"
          />
        )}
      </div>

      {/* Right: Recipe Content & Actions */}
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 py-0.5">
        {/* Title & Film/Source */}
        <div className="min-w-0">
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
          <p className="truncate text-xs text-[#8A8A8A]">
            {filmMeta.displayName} · {recipe.sourceName}
          </p>
        </div>

        {/* Deterministic Tone Signature + Key Spec */}
        <div className="flex flex-col gap-1.5">
          <RecipeToneBar
            filmStock={recipe.filmStock}
            wbMode={recipe.wbMode}
            wbKelvin={recipe.wbKelvin}
            wbShiftRed={recipe.wbShiftRed}
            wbShiftBlue={recipe.wbShiftBlue}
            color={recipe.color}
            highlightTone={recipe.highlightTone}
            shadowTone={recipe.shadowTone}
            heightClass="h-1.5"
          />
          <p className="font-mono-tech truncate text-xs tabular-nums text-[#8A8A8A]">
            {wbLabel} · {drLabel}
            {recipe.sensor ? ` · ${recipe.sensor}` : ''}
          </p>
        </div>

        {/* Compact Actions Row */}
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={(e) => {
              e.stopPropagation();
              onSave(recipe);
            }}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors disabled:opacity-50 ${
              isSaved
                ? 'border-[#3A3A3A] bg-[#1C1C1C] text-[#E5A93C]'
                : 'border-[#262626] bg-[#181818] text-[#B8B8B8] active:text-white'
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
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onApply(recipe);
            }}
            className="h-8 flex-1 rounded-xl bg-white px-3 text-xs font-semibold text-black active:opacity-85"
          >
            Thử màu
          </button>
        </div>
      </div>
    </article>
  );
}

export function CommunityRecipeCardSkeleton() {
  return (
    <div className="flex items-stretch gap-3.5 rounded-2xl border border-[#202020] bg-[#121212] p-3">
      <div className="h-[116px] w-[116px] shrink-0 animate-pulse rounded-xl bg-[#1C1C1C]" />
      <div className="flex flex-1 flex-col justify-between gap-2 py-0.5">
        <div className="flex flex-col gap-1.5">
          <div className="h-4 w-2/3 animate-pulse rounded bg-[#222222]" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-[#1B1B1B]" />
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="h-1.5 w-full animate-pulse rounded-full bg-[#1F1F1F]" />
          <div className="h-3 w-3/4 animate-pulse rounded bg-[#1B1B1B]" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 animate-pulse rounded-xl bg-[#1C1C1C]" />
          <div className="h-8 flex-1 animate-pulse rounded-xl bg-[#222222]" />
        </div>
      </div>
    </div>
  );
}
