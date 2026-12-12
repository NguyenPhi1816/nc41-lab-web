import { useEffect, useRef } from 'react';

import {
  FILM_STOCK_META,
  ORDERED_FILM_STOCKS,
  type FilmStockId,
} from '@/types/film';

const canisterModules = import.meta.glob<{ default: string }>(
  '../assets/films/*.png',
  { eager: true }
);

export function getFilmCanisterSrc(stockId: FilmStockId): string {
  const fileName = FILM_STOCK_META[stockId].canisterAssetName;
  const key = `../assets/films/${fileName}`;
  return canisterModules[key]?.default ?? '';
}

interface FilmCanisterCardProps {
  stockId: FilmStockId;
  selected?: boolean;
  onClick?: () => void;
}

export function FilmCanisterCard({
  stockId,
  selected = false,
  onClick,
}: FilmCanisterCardProps) {
  const meta = FILM_STOCK_META[stockId];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-w-[76px] shrink-0 flex-col items-center px-1 transition-all duration-100 ${
        selected ? '-translate-y-0.5 opacity-100' : 'opacity-58 hover:opacity-85'
      }`}
    >
      <div
        className={`flex h-[52px] w-[68px] items-center justify-center rounded-lg px-1.5 py-1 ${
          selected
            ? 'border border-white bg-[#121212]'
            : 'border border-transparent bg-transparent'
        }`}
      >
        <img
          src={getFilmCanisterSrc(stockId)}
          alt={meta.displayName}
          className="h-[44px] w-[58px] object-contain"
          draggable={false}
        />
      </div>
      <span
        className={`mt-1.5 whitespace-nowrap text-[11px] leading-[14px] text-white ${
          selected ? 'font-semibold' : 'font-medium'
        }`}
      >
        {meta.displayName}
      </span>
    </button>
  );
}

interface FilmCanisterStripProps {
  selectedStock: FilmStockId;
  onSelect: (stockId: FilmStockId) => void;
  className?: string;
}

export function FilmCanisterStrip({
  selectedStock,
  onSelect,
  className = 'gap-2 px-3',
}: FilmCanisterStripProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Partial<Record<FilmStockId, HTMLDivElement | null>>>(
    {}
  );
  const isInitialMountRef = useRef(true);

  useEffect(() => {
    const container = containerRef.current;
    const item = itemRefs.current[selectedStock];
    if (!container || !item) return;

    const targetLeft =
      item.offsetLeft + item.offsetWidth / 2 - container.clientWidth / 2;
    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
    const clampedLeft = Math.max(0, Math.min(maxScroll, targetLeft));

    container.scrollTo({
      left: clampedLeft,
      behavior: isInitialMountRef.current ? 'auto' : 'smooth',
    });
    isInitialMountRef.current = false;
  }, [selectedStock]);

  return (
    <div
      ref={containerRef}
      className={`no-scrollbar relative flex overflow-x-auto ${className}`}
    >
      {ORDERED_FILM_STOCKS.map((stockId) => (
        <div
          key={stockId}
          ref={(el) => {
            itemRefs.current[stockId] = el;
          }}
          className="shrink-0"
        >
          <FilmCanisterCard
            stockId={stockId}
            selected={selectedStock === stockId}
            onClick={() => onSelect(stockId)}
          />
        </div>
      ))}
    </div>
  );
}
