import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, RefreshCw, Search, X } from 'lucide-react';
import { clsx } from 'clsx';
import { norm } from '@aar/shared-domain';

export interface SearchableSheetOption {
  value: string;
  label: string;
  subtitle?: string;
  meta?: string;
  badge?: string;
  keywords?: ReadonlyArray<string>;
  disabled?: boolean;
}

export interface SearchableBottomSheetProps<
  T extends SearchableSheetOption = SearchableSheetOption,
> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  options: ReadonlyArray<T>;
  selectedValue?: string | null;
  onSelect: (option: T) => void;
  searchPlaceholder?: string;
  emptyText?: string;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  allowClear?: boolean;
  onClear?: () => void;
  clearLabel?: string;
  renderOption?: (option: T, isSelected: boolean) => ReactNode;
  filterFn?: (option: T, normalizedQuery: string) => boolean;
}

export function SearchableBottomSheet<
  T extends SearchableSheetOption = SearchableSheetOption,
>({
  open,
  onOpenChange,
  title,
  description,
  options,
  selectedValue,
  onSelect,
  searchPlaceholder = 'Ara...',
  emptyText = 'Eşleşen kayıt bulunamadı',
  isLoading = false,
  error = null,
  onRetry,
  allowClear = false,
  onClear,
  clearLabel = 'Seçimi Temizle',
  renderOption,
  filterFn,
}: SearchableBottomSheetProps<T>) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const touchStartYRef = useRef<number | null>(null);
  const titleId = useId();
  const searchInputId = useId();
  const listboxId = useId();

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
      setDragOffsetY(0);
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 40);

    const handleGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        onOpenChange(false);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [open, onOpenChange]);

  const filteredOptions = useMemo(() => {
    const normalizedQuery = norm(query);
    if (!normalizedQuery) {
      return options;
    }

    return options.filter((option) => {
      if (filterFn) {
        return filterFn(option, normalizedQuery);
      }

      const haystack = [
        option.label,
        option.subtitle,
        option.meta,
        option.badge,
        ...(option.keywords ?? []),
      ]
        .filter(Boolean)
        .join(' ');

      return norm(haystack).includes(normalizedQuery);
    });
  }, [filterFn, options, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  const handleSelectOption = (option: T) => {
    if (option.disabled) {
      return;
    }
    onSelect(option);
    onOpenChange(false);
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (filteredOptions.length === 0) {
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filteredOptions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) =>
        prev === 0 ? filteredOptions.length - 1 : prev - 1,
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = filteredOptions[activeIndex];
      if (target && !target.disabled) {
        handleSelectOption(target);
      }
    }
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = event.touches[0]?.clientY ?? null;
  };

  const handleTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null) {
      return;
    }
    const currentY = event.touches[0]?.clientY ?? touchStartYRef.current;
    const delta = currentY - touchStartYRef.current;
    if (delta > 0) {
      setDragOffsetY(delta);
    }
  };

  const handleTouchEnd = () => {
    if (dragOffsetY > 96) {
      onOpenChange(false);
    }
    setDragOffsetY(0);
    touchStartYRef.current = null;
  };

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4">
      <div
        className="fixed inset-0 bg-slate-950/45 transition-opacity"
        aria-hidden="true"
        onClick={() => onOpenChange(false)}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{
          transform: dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
        }}
        className="relative z-10 flex max-h-[88dvh] w-full flex-col rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] transition-transform duration-150 md:max-h-[75vh] md:max-w-lg md:rounded-xl md:pb-0"
      >
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          className="flex justify-center pt-2.5 pb-1 md:hidden"
        >
          <span className="h-1.5 w-10 rounded-full bg-slate-300" />
        </div>

        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="truncate text-base font-semibold tracking-tight text-slate-900"
            >
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-xs text-slate-500">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Kapat"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="border-b border-slate-200 px-4 py-3">
          <label htmlFor={searchInputId} className="sr-only">
            {searchPlaceholder}
          </label>
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              id={searchInputId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={searchPlaceholder}
              autoComplete="off"
              aria-controls={listboxId}
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-11 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Aramayı temizle"
                className="absolute right-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-2">
          {error ? (
            <div role="alert" className="px-4 py-8 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-700">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mt-2.5 text-sm font-medium text-slate-900">
                Liste yüklenemedi
              </p>
              <p className="mt-1 text-xs text-slate-500">{error}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Tekrar Dene
                </button>
              )}
            </div>
          ) : isLoading ? (
            <div aria-busy="true" className="space-y-2 p-2">
              {Array.from({ length: 5 }).map((_, index) => (
                <div
                  key={index}
                  className="flex min-h-[52px] items-center justify-between rounded-lg border border-slate-100 px-3 py-2"
                >
                  <div className="space-y-1.5">
                    <div className="h-4 w-40 animate-pulse rounded bg-slate-200" />
                    <div className="h-3 w-24 animate-pulse rounded bg-slate-100" />
                  </div>
                  <div className="h-4 w-12 animate-pulse rounded bg-slate-100" />
                </div>
              ))}
            </div>
          ) : filteredOptions.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-medium text-slate-700">{emptyText}</p>
              {query.trim().length > 0 && (
                <p className="mt-1 text-xs text-slate-500">
                  &ldquo;{query.trim()}&rdquo; için sonuç bulunamadı.
                </p>
              )}
            </div>
          ) : (
            <ul id={listboxId} role="listbox" className="space-y-1">
              {filteredOptions.map((option, index) => {
                const isSelected = selectedValue === option.value;
                const isHighlighted = index === activeIndex;

                return (
                  <li
                    key={option.value}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled}
                  >
                    <button
                      type="button"
                      disabled={option.disabled}
                      onClick={() => handleSelectOption(option)}
                      onMouseEnter={() => setActiveIndex(index)}
                      className={clsx(
                        'flex min-h-[48px] w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:pointer-events-none disabled:opacity-45',
                        isSelected
                          ? 'bg-slate-900 text-white'
                          : isHighlighted
                            ? 'bg-slate-100 text-slate-900'
                            : 'text-slate-900 hover:bg-slate-50',
                      )}
                    >
                      {renderOption ? (
                        renderOption(option, isSelected)
                      ) : (
                        <>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-medium">
                                {option.label}
                              </span>
                              {option.badge && (
                                <span
                                  className={clsx(
                                    'shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium',
                                    isSelected
                                      ? 'bg-white/15 text-white'
                                      : 'bg-slate-100 text-slate-600',
                                  )}
                                >
                                  {option.badge}
                                </span>
                              )}
                            </div>
                            {option.subtitle && (
                              <p
                                className={clsx(
                                  'mt-0.5 truncate text-xs',
                                  isSelected ? 'text-slate-300' : 'text-slate-500',
                                )}
                              >
                                {option.subtitle}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {option.meta && (
                              <span
                                className={clsx(
                                  'text-xs font-medium tabular-nums',
                                  isSelected ? 'text-slate-200' : 'text-slate-500',
                                )}
                              >
                                {option.meta}
                              </span>
                            )}
                            {isSelected && (
                              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                            )}
                          </div>
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {allowClear && selectedValue && onClear && (
          <div className="border-t border-slate-200 px-4 py-2.5">
            <button
              type="button"
              onClick={() => {
                onClear();
                onOpenChange(false);
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50"
            >
              {clearLabel}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export default SearchableBottomSheet;
