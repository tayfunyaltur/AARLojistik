import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Inbox,
  LayoutList,
  RefreshCw,
  Table2,
} from 'lucide-react';
import { clsx } from 'clsx';
import { useIsMobile } from '../../hooks/use-media-query';

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  key: string;
  direction: SortDirection;
}

export interface AdaptiveColumn<T> {
  key: string;
  header: string;
  render: (item: T) => ReactNode;
  sortValue?: (item: T) => string | number | Date | null | undefined;
  sortable?: boolean;
  align?: 'left' | 'center' | 'right';
  className?: string;
  headerClassName?: string;
  hideOnMobileCard?: boolean;
  isPrimary?: boolean;
  isSecondary?: boolean;
}

export interface AdaptiveRowAction<T> {
  id: string;
  label: string;
  icon?: ReactNode;
  onClick: (item: T) => void;
  variant?: 'default' | 'danger';
  hidden?: (item: T) => boolean;
  disabled?: (item: T) => boolean;
}

export interface AdaptiveDataViewProps<T> {
  data: ReadonlyArray<T>;
  columns: ReadonlyArray<AdaptiveColumn<T>>;
  keyExtractor: (item: T, index: number) => string;
  renderMobileCard?: (item: T, index: number) => ReactNode;
  actions?: ReadonlyArray<AdaptiveRowAction<T>>;
  onRowClick?: (item: T) => void;
  isLoading?: boolean;
  skeletonCount?: number;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  allowMobileTableToggle?: boolean;
  defaultSortKey?: string;
  defaultSortDirection?: SortDirection;
  sortState?: SortState | null;
  onSortChange?: (next: SortState) => void;
  caption?: string;
  maxTableHeightClass?: string;
  className?: string;
}

function compareSortValues(
  a: string | number | Date | null | undefined,
  b: string | number | Date | null | undefined,
): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() - b.getTime();
  }

  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }

  return String(a).localeCompare(String(b), 'tr-TR', {
    numeric: true,
    sensitivity: 'base',
  });
}

const ALIGN_CLASS: Record<'left' | 'center' | 'right', string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

export function AdaptiveDataView<T>({
  data,
  columns,
  keyExtractor,
  renderMobileCard,
  actions,
  onRowClick,
  isLoading = false,
  skeletonCount = 5,
  error = null,
  onRetry,
  emptyTitle = 'Kayıt bulunamadı',
  emptyDescription = 'Mevcut filtrelerle eşleşen bir kayıt yok.',
  emptyAction,
  allowMobileTableToggle = true,
  defaultSortKey,
  defaultSortDirection = 'asc',
  sortState: controlledSort,
  onSortChange,
  caption,
  maxTableHeightClass = 'max-h-[70vh]',
  className,
}: AdaptiveDataViewProps<T>) {
  const isMobile = useIsMobile();
  const [mobileViewMode, setMobileViewMode] = useState<'cards' | 'table'>('cards');
  const [internalSort, setInternalSort] = useState<SortState | null>(
    defaultSortKey
      ? { key: defaultSortKey, direction: defaultSortDirection }
      : null,
  );

  const activeSort = controlledSort !== undefined ? controlledSort : internalSort;

  const handleSort = (columnKey: string) => {
    const nextDirection: SortDirection =
      activeSort?.key === columnKey && activeSort.direction === 'asc'
        ? 'desc'
        : 'asc';
    const nextSort: SortState = { key: columnKey, direction: nextDirection };

    if (onSortChange) {
      onSortChange(nextSort);
    } else {
      setInternalSort(nextSort);
    }
  };

  const sortedData = useMemo(() => {
    if (!activeSort || onSortChange) {
      return data;
    }

    const column = columns.find((col) => col.key === activeSort.key);
    if (!column?.sortValue) {
      return data;
    }

    const getVal = column.sortValue;
    const multiplier = activeSort.direction === 'asc' ? 1 : -1;

    return [...data].sort(
      (a, b) => compareSortValues(getVal(a), getVal(b)) * multiplier,
    );
  }, [activeSort, columns, data, onSortChange]);

  const showTable = !isMobile || mobileViewMode === 'table';
  const hasActions = Boolean(actions && actions.length > 0);

  if (error) {
    return (
      <div
        role="alert"
        className={clsx(
          'rounded-lg border border-red-200 bg-red-50/70 p-6 text-center',
          className,
        )}
      >
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-red-200 bg-white text-red-700">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="mt-3 text-sm font-semibold text-slate-900">
          Veriler yüklenemedi
        </p>
        <p className="mt-1 text-sm text-slate-600">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Tekrar Dene
          </button>
        )}
      </div>
    );
  }

  if (isLoading) {
    if (showTable) {
      return (
        <div
          aria-busy="true"
          aria-label="Veriler yükleniyor"
          className={clsx(
            'overflow-hidden rounded-lg border border-slate-200 bg-white',
            className,
          )}
        >
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50">
                <tr>
                  {columns.map((column) => (
                    <th
                      key={column.key}
                      scope="col"
                      className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500"
                    >
                      {column.header}
                    </th>
                  ))}
                  {hasActions && (
                    <th
                      scope="col"
                      className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500"
                    >
                      İşlemler
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Array.from({ length: skeletonCount }).map((_, rowIndex) => (
                  <tr key={rowIndex}>
                    {columns.map((column) => (
                      <td key={column.key} className="px-4 py-3.5">
                        <div className="h-4 w-24 animate-pulse rounded bg-slate-200" />
                      </td>
                    ))}
                    {hasActions && (
                      <td className="px-4 py-3.5 text-right">
                        <div className="ml-auto h-8 w-16 animate-pulse rounded bg-slate-200" />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    return (
      <div
        aria-busy="true"
        aria-label="Veriler yükleniyor"
        className={clsx('space-y-3', className)}
      >
        {Array.from({ length: skeletonCount }).map((_, index) => (
          <div
            key={index}
            className="rounded-lg border border-slate-200 bg-white p-4"
          >
            <div className="h-4 w-2/5 animate-pulse rounded bg-slate-200" />
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="h-3.5 w-4/5 animate-pulse rounded bg-slate-100" />
              <div className="h-3.5 w-3/5 animate-pulse rounded bg-slate-100" />
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-slate-100" />
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-100" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (sortedData.length === 0) {
    return (
      <div
        className={clsx(
          'rounded-lg border border-slate-200 bg-white px-6 py-12 text-center',
          className,
        )}
      >
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
          <Inbox className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="mt-3 text-sm font-semibold text-slate-900">{emptyTitle}</p>
        {emptyDescription && (
          <p className="mt-1 text-sm text-slate-500">{emptyDescription}</p>
        )}
        {emptyAction && <div className="mt-4 flex justify-center">{emptyAction}</div>}
      </div>
    );
  }

  const primaryColumn = columns.find((col) => col.isPrimary) ?? columns[0];
  const secondaryColumn = columns.find(
    (col) => col.isSecondary && col.key !== primaryColumn?.key,
  );
  const detailColumns = columns.filter(
    (col) =>
      !col.hideOnMobileCard &&
      col.key !== primaryColumn?.key &&
      col.key !== secondaryColumn?.key,
  );

  return (
    <div className={clsx('space-y-3', className)}>
      {isMobile && allowMobileTableToggle && (
        <div className="no-print flex items-center justify-between">
          <p className="text-xs font-medium text-slate-500">
            {sortedData.length} kayıt
          </p>
          <div
            role="group"
            aria-label="Görünüm seçimi"
            className="inline-flex rounded-md border border-slate-200 bg-white p-0.5"
          >
            <button
              type="button"
              onClick={() => setMobileViewMode('cards')}
              aria-pressed={mobileViewMode === 'cards'}
              className={clsx(
                'inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded px-3 text-xs font-medium transition-colors duration-150',
                mobileViewMode === 'cards'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900',
              )}
            >
              <LayoutList className="h-4 w-4" aria-hidden="true" />
              Kartlar
            </button>
            <button
              type="button"
              onClick={() => setMobileViewMode('table')}
              aria-pressed={mobileViewMode === 'table'}
              className={clsx(
                'inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded px-3 text-xs font-medium transition-colors duration-150',
                mobileViewMode === 'table'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900',
              )}
            >
              <Table2 className="h-4 w-4" aria-hidden="true" />
              Tablo
            </button>
          </div>
        </div>
      )}

      {showTable ? (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className={clsx('overflow-auto', maxTableHeightClass)}>
            <table className="min-w-full border-separate border-spacing-0 text-sm">
              {caption && <caption className="sr-only">{caption}</caption>}
              <thead>
                <tr>
                  {columns.map((column) => {
                    const isSortable =
                      column.sortable !== false &&
                      Boolean(column.sortValue || onSortChange);
                    const isSorted = activeSort?.key === column.key;
                    const ariaSort = isSorted
                      ? activeSort.direction === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none';
                    const align = column.align ?? 'left';

                    return (
                      <th
                        key={column.key}
                        scope="col"
                        aria-sort={isSortable ? ariaSort : undefined}
                        className={clsx(
                          'sticky top-0 z-10 whitespace-nowrap border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-600',
                          ALIGN_CLASS[align],
                          column.headerClassName,
                        )}
                      >
                        {isSortable ? (
                          <button
                            type="button"
                            onClick={() => handleSort(column.key)}
                            className={clsx(
                              'inline-flex min-h-[32px] items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-600 transition-colors duration-150 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                              align === 'right' && 'flex-row-reverse',
                            )}
                          >
                            <span>{column.header}</span>
                            {isSorted ? (
                              activeSort.direction === 'asc' ? (
                                <ArrowUp className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />
                              ) : (
                                <ArrowDown className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                            )}
                          </button>
                        ) : (
                          column.header
                        )}
                      </th>
                    );
                  })}
                  {hasActions && (
                    <th
                      scope="col"
                      className="no-print sticky top-0 z-10 whitespace-nowrap border-b border-slate-200 bg-slate-50 px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-600"
                    >
                      İşlemler
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {sortedData.map((item, index) => {
                  const rowKey = keyExtractor(item, index);
                  const visibleActions = actions?.filter(
                    (action) => !action.hidden?.(item),
                  );

                  return (
                    <tr
                      key={rowKey}
                      onClick={onRowClick ? () => onRowClick(item) : undefined}
                      className={clsx(
                        'transition-colors duration-150',
                        onRowClick && 'cursor-pointer hover:bg-slate-50',
                      )}
                    >
                      {columns.map((column) => (
                        <td
                          key={column.key}
                          className={clsx(
                            'whitespace-nowrap border-b border-slate-100 px-4 py-3 text-slate-700',
                            ALIGN_CLASS[column.align ?? 'left'],
                            column.className,
                          )}
                        >
                          {column.render(item)}
                        </td>
                      ))}
                      {hasActions && (
                        <td
                          className="no-print whitespace-nowrap border-b border-slate-100 px-3 py-1.5 text-right"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1">
                            {visibleActions?.map((action) => (
                              <button
                                key={action.id}
                                type="button"
                                disabled={action.disabled?.(item)}
                                onClick={() => action.onClick(item)}
                                aria-label={action.label}
                                title={action.label}
                                className={clsx(
                                  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:pointer-events-none disabled:opacity-40',
                                  action.variant === 'danger'
                                    ? 'text-red-700 hover:bg-red-50'
                                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
                                )}
                              >
                                {action.icon}
                                {!action.icon && <span>{action.label}</span>}
                              </button>
                            ))}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedData.map((item, index) => {
            const rowKey = keyExtractor(item, index);
            if (renderMobileCard) {
              return <div key={rowKey}>{renderMobileCard(item, index)}</div>;
            }

            const visibleActions = actions?.filter(
              (action) => !action.hidden?.(item),
            );

            return (
              <article
                key={rowKey}
                onClick={onRowClick ? () => onRowClick(item) : undefined}
                className={clsx(
                  'rounded-lg border border-slate-200 bg-white p-4 transition-colors duration-150',
                  onRowClick && 'cursor-pointer active:bg-slate-50',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {primaryColumn && (
                      <div className="text-sm font-semibold text-slate-900">
                        {primaryColumn.render(item)}
                      </div>
                    )}
                    {secondaryColumn && (
                      <div className="mt-0.5 text-xs text-slate-500">
                        {secondaryColumn.render(item)}
                      </div>
                    )}
                  </div>
                </div>

                {detailColumns.length > 0 && (
                  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-slate-100 pt-3">
                    {detailColumns.map((column) => (
                      <div key={column.key} className="min-w-0">
                        <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                          {column.header}
                        </dt>
                        <dd className="mt-0.5 truncate text-sm text-slate-800">
                          {column.render(item)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}

                {visibleActions && visibleActions.length > 0 && (
                  <div
                    className="no-print mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {visibleActions.map((action) => (
                      <button
                        key={action.id}
                        type="button"
                        disabled={action.disabled?.(item)}
                        onClick={() => action.onClick(item)}
                        className={clsx(
                          'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:pointer-events-none disabled:opacity-40',
                          action.variant === 'danger'
                            ? 'border-red-200 bg-red-50/60 text-red-700 hover:bg-red-100'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900',
                        )}
                      >
                        {action.icon}
                        <span>{action.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default AdaptiveDataView;
