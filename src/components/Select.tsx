import { Check, ChevronDown, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SelectProps {
  id?: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md';
  mono?: boolean;
  sheetTitle?: string;
  'aria-label'?: string;
}

interface PopoverRect {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function Select({
  id,
  value,
  options,
  onChange,
  placeholder = 'Chọn...',
  disabled = false,
  className = '',
  size = 'md',
  mono = false,
  sheetTitle,
  'aria-label': ariaLabel,
}: SelectProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [popoverRect, setPopoverRect] = useState<PopoverRect | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const close = useCallback(() => {
    setOpen(false);
    setPopoverRect(null);
  }, []);

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (mobile || !triggerRef.current) {
      setPopoverRect(null);
      return;
    }

    const rect = triggerRef.current.getBoundingClientRect();
    const gap = 6;
    const viewportMargin = 12;
    const spaceBelow = window.innerHeight - rect.bottom - viewportMargin;
    const spaceAbove = rect.top - viewportMargin;
    const width = Math.max(rect.width, 160);
    const left = Math.max(
      viewportMargin,
      Math.min(rect.left, window.innerWidth - width - viewportMargin)
    );

    if (spaceBelow < 200 && spaceAbove > spaceBelow) {
      setPopoverRect({
        bottom: window.innerHeight - rect.top + gap,
        left,
        width,
        maxHeight: Math.max(120, Math.min(280, spaceAbove - gap)),
      });
    } else {
      setPopoverRect({
        top: rect.bottom + gap,
        left,
        width,
        maxHeight: Math.max(120, Math.min(280, spaceBelow - gap)),
      });
    }
  }, []);

  const openMenu = useCallback(() => {
    if (disabled) return;
    updatePosition();
    const currentIdx = options.findIndex((o) => o.value === value && !o.disabled);
    const fallbackIdx = options.findIndex((o) => !o.disabled);
    setHighlightedIndex(currentIdx >= 0 ? currentIdx : fallbackIdx);
    setOpen(true);
  }, [disabled, options, updatePosition, value]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIndex((prev) => {
          for (let step = 1; step <= options.length; step++) {
            const idx = (Math.max(prev, -1) + step) % options.length;
            if (!options[idx]?.disabled) return idx;
          }
          return prev;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIndex((prev) => {
          for (let step = 1; step <= options.length; step++) {
            const base = prev < 0 ? options.length : prev;
            const idx = (base - step + options.length) % options.length;
            if (!options[idx]?.disabled) return idx;
          }
          return prev;
        });
      } else if (e.key === 'Enter' || e.key === ' ') {
        const target = options[highlightedIndex];
        if (target && !target.disabled) {
          e.preventDefault();
          onChange(target.value);
          close();
          triggerRef.current?.focus();
        }
      }
    };

    const onResizeOrScroll = () => {
      updatePosition();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, options, highlightedIndex, onChange, close, updatePosition]);

  useEffect(() => {
    if (!open || !listRef.current || highlightedIndex < 0) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-select-idx="${highlightedIndex}"]`
    );
    el?.scrollIntoView({ block: 'nearest' });
  }, [open, highlightedIndex]);

  const handleTriggerKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      e.key === 'Enter' ||
      e.key === ' '
    ) {
      e.preventDefault();
      if (!open) openMenu();
    }
  };

  const handleSelectOption = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    close();
    triggerRef.current?.focus();
  };

  const sizeClass =
    size === 'sm' ? 'h-8 rounded-lg px-2.5 text-xs' : 'h-10 rounded-xl px-3 text-xs';

  const renderedOptions = (
    <div
      ref={listRef}
      role="listbox"
      aria-label={ariaLabel || sheetTitle}
      className={
        isMobile
          ? 'max-h-[55vh] overflow-y-auto px-1'
          : 'overflow-y-auto p-1'
      }
      style={!isMobile && popoverRect ? { maxHeight: popoverRect.maxHeight } : undefined}
    >
      {options.map((opt, idx) => {
        const isSelected = opt.value === value;
        const isHighlighted = idx === highlightedIndex;
        return (
          <button
            key={opt.value}
            type="button"
            role="option"
            data-select-idx={idx}
            aria-selected={isSelected}
            disabled={opt.disabled}
            onMouseEnter={() => {
              if (!opt.disabled) setHighlightedIndex(idx);
            }}
            onClick={() => handleSelectOption(opt)}
            className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              isMobile ? 'py-3 text-sm' : 'py-2 text-xs'
            } ${
              isSelected
                ? 'bg-white/[0.1] font-semibold text-white'
                : isHighlighted
                  ? 'bg-white/[0.06] text-white'
                  : 'text-[#C8C8C8] hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <span className={`truncate ${mono ? 'font-mono-tech' : ''}`}>
              {opt.label}
            </span>
            {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`flex w-full items-center justify-between gap-2 border bg-[#121212] text-left transition-colors outline-none disabled:cursor-not-allowed disabled:opacity-45 ${sizeClass} ${
          open
            ? 'border-white text-white'
            : 'border-[#262626] text-white hover:border-[#3A3A3A] focus-visible:border-white'
        } ${mono ? 'font-mono-tech' : ''} ${className}`}
      >
        <span
          className={`truncate ${selectedOption ? 'text-white' : 'text-[#707070]'}`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#8A8A8A] transition-transform duration-150 ${
            open ? 'rotate-180 text-white' : ''
          }`}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          isMobile ? (
            <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/65">
              <div
                className="absolute inset-0"
                onClick={close}
                aria-hidden="true"
              />
              <div className="relative z-10 w-full max-w-[480px] rounded-t-3xl border-x border-t border-[#2A2A2A] bg-[#141414] px-4 pb-6 pt-3 shadow-2xl">
                <div className="mx-auto mb-3.5 h-1 w-9 rounded-full bg-[#3A3A3A]" />
                {(sheetTitle || ariaLabel) && (
                  <div className="mb-3 flex items-center justify-between gap-3 px-1">
                    <h3 className="truncate text-sm font-semibold text-white">
                      {sheetTitle || ariaLabel}
                    </h3>
                    <button
                      type="button"
                      onClick={close}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#2A2A2A] bg-[#1A1A1A] text-[#B8B8B8]"
                      aria-label="Đóng"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                {renderedOptions}
              </div>
            </div>
          ) : (
            <div className="fixed inset-0 z-[70]">
              <div
                className="absolute inset-0"
                onClick={close}
                aria-hidden="true"
              />
              {popoverRect && (
                <div
                  style={{
                    top: popoverRect.top,
                    bottom: popoverRect.bottom,
                    left: popoverRect.left,
                    width: popoverRect.width,
                  }}
                  className="fixed z-10 overflow-hidden rounded-xl border border-[#2E2E2E] bg-[#141414] shadow-2xl backdrop-blur-md"
                >
                  {renderedOptions}
                </div>
              )}
            </div>
          ),
          document.body
        )}
    </>
  );
}
