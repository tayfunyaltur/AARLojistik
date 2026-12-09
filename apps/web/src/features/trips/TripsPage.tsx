import { useId, useMemo, useState } from 'react';
import {
  AlertCircle,
  Lock,
  Pencil,
  Plus,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  calculateFreightAndVat,
  TRIP_STATUS_LABELS,
  TRIP_STATUSES,
  TripStatus,
} from '@aar/shared-domain';
import {
  AdaptiveDataView,
  type AdaptiveColumn,
  type AdaptiveRowAction,
} from '../../components/responsive/AdaptiveDataView';
import { useCustomers } from '../../hooks/use-customers';
import {
  useDeleteTrip,
  useTrips,
  type TripFilters,
  type TripRecord,
} from '../../hooks/use-trips';
import { InvoiceFormSheet } from '../invoices/InvoiceFormSheet';
import { TripFormSheet } from './TripFormSheet';
import { TripInvoiceLinkSheet } from './TripInvoiceLinkSheet';

type InvoicedFilter = 'all' | 'invoiced' | 'uninvoiced';

const STATUS_BADGE_CLASS: Record<TripStatus, string> = {
  PLANNED: 'border-slate-200 bg-slate-100 text-slate-700',
  IN_TRANSIT: 'border-amber-200 bg-amber-50 text-amber-800',
  COMPLETED: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  CANCELLED: 'border-red-200 bg-red-50 text-red-700',
};

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function formatDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

function resolveTripFinancials(trip: TripRecord) {
  if (
    trip.vatAmount !== undefined &&
    trip.withholdAmount !== undefined &&
    trip.netCollectible !== undefined
  ) {
    return {
      baseAmount: trip.freightAmount,
      vatAmount: trip.vatAmount,
      withholdAmount: trip.withholdAmount,
      netCollectible: trip.netCollectible,
    };
  }

  return calculateFreightAndVat({
    weightKg: trip.weightKg,
    ratePerKg: trip.ratePerKg,
    freightAmount: trip.freightAmount,
    vatRate: trip.vatRate,
    withholdMode: trip.withholdMode,
  });
}

function canRelateInvoice(trip: TripRecord): boolean {
  return !trip.invoiceId && trip.status === TripStatus.COMPLETED;
}

function getRelateInvoiceTooltip(trip: TripRecord): string {
  if (trip.invoiceId) {
    return 'Bu sefer zaten bir faturaya bağlı';
  }
  if (trip.status !== TripStatus.COMPLETED) {
    return 'Yalnızca tamamlanmış seferler faturaya bağlanabilir';
  }
  return 'Fatura bağla veya yeni fatura oluştur';
}

export function TripsPage() {
  const searchInputId = useId();
  const statusSelectId = useId();
  const invoicedSelectId = useId();
  const dateFromId = useId();
  const dateToId = useId();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<TripStatus | ''>('');
  const [invoicedFilter, setInvoicedFilter] = useState<InvoicedFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState<TripRecord | null>(null);
  const [linkingTrip, setLinkingTrip] = useState<TripRecord | null>(null);
  const [creatingInvoiceForTrip, setCreatingInvoiceForTrip] =
    useState<TripRecord | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const queryFilters = useMemo<TripFilters>(
    () => ({
      search: search.trim() || undefined,
      status: statusFilter || undefined,
      invoiced:
        invoicedFilter === 'all' ? undefined : invoicedFilter === 'invoiced',
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    }),
    [search, statusFilter, invoicedFilter, dateFrom, dateTo],
  );

  const tripsQuery = useTrips(queryFilters);
  const customersQuery = useCustomers({ limit: 200 });
  const deleteTrip = useDeleteTrip();

  const customerNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const customer of customersQuery.data ?? []) {
      map.set(customer.id, customer.name);
    }
    return map;
  }, [customersQuery.data]);

  const trips = tripsQuery.data ?? [];

  const summary = useMemo(() => {
    let totalNet = 0;
    let invoicedCount = 0;

    for (const trip of trips) {
      totalNet += resolveTripFinancials(trip).netCollectible;
      if (trip.invoiceId) {
        invoicedCount += 1;
      }
    }

    return {
      count: trips.length,
      invoicedCount,
      totalNet,
    };
  }, [trips]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      statusFilter ||
      invoicedFilter !== 'all' ||
      dateFrom ||
      dateTo,
  );

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('');
    setInvoicedFilter('all');
    setDateFrom('');
    setDateTo('');
  };

  const openCreateForm = () => {
    setEditingTrip(null);
    setActionError(null);
    setIsFormOpen(true);
  };

  const openEditForm = (trip: TripRecord) => {
    setEditingTrip(trip);
    setActionError(null);
    setIsFormOpen(true);
  };

  const handleDeleteTrip = async (trip: TripRecord) => {
    if (trip.invoiceId) {
      return;
    }

    const confirmed = window.confirm(
      `${trip.tripNo} numaralı seferi silmek istediğinize emin misiniz?`,
    );
    if (!confirmed) {
      return;
    }

    setActionError(null);
    try {
      await deleteTrip.mutateAsync(trip.id);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Sefer silinemedi.';
      setActionError(message);
    }
  };

  const columns = useMemo<ReadonlyArray<AdaptiveColumn<TripRecord>>>(
    () => [
      {
        key: 'tripNo',
        header: 'Sefer No',
        isPrimary: true,
        sortValue: (trip) => trip.tripNo,
        render: (trip) => (
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-slate-900">
              {trip.tripNo}
            </span>
            {trip.invoiceId && (
              <span
                title="Faturalandı (Kilitli)"
                className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800"
              >
                <Lock className="h-3 w-3" aria-hidden="true" />
                Faturalı
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'tripDate',
        header: 'Tarih',
        isSecondary: true,
        sortValue: (trip) => trip.tripDate,
        render: (trip) => (
          <span className="tabular-nums text-slate-600">
            {formatDate(trip.tripDate)}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Durum',
        sortValue: (trip) => TRIP_STATUS_LABELS[trip.status],
        render: (trip) => (
          <span
            className={clsx(
              'inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium',
              STATUS_BADGE_CLASS[trip.status],
            )}
          >
            {TRIP_STATUS_LABELS[trip.status]}
          </span>
        ),
      },
      {
        key: 'customer',
        header: 'Müşteri',
        sortValue: (trip) =>
          trip.customerName ?? customerNameById.get(trip.customerId) ?? '',
        render: (trip) => (
          <span className="block max-w-[180px] truncate font-medium text-slate-900">
            {trip.customerName ??
              customerNameById.get(trip.customerId) ??
              '—'}
          </span>
        ),
      },
      {
        key: 'route',
        header: 'Güzergâh',
        sortValue: (trip) => `${trip.origin} ${trip.destination}`,
        render: (trip) => (
          <span className="block max-w-[200px] truncate text-slate-700">
            {trip.origin} → {trip.destination}
          </span>
        ),
      },
      {
        key: 'plate',
        header: 'Plaka',
        sortValue: (trip) => trip.plateSnapshot ?? '',
        render: (trip) => (
          <span className="font-mono text-xs font-semibold uppercase tracking-wide text-slate-800">
            {trip.plateSnapshot ? trip.plateSnapshot.toUpperCase() : '—'}
          </span>
        ),
      },
      {
        key: 'driver',
        header: 'Sürücü',
        sortValue: (trip) => trip.driverNameSnapshot ?? '',
        render: (trip) => (
          <span className="block max-w-[140px] truncate text-slate-600">
            {trip.driverNameSnapshot ?? '—'}
          </span>
        ),
      },
      {
        key: 'weightKg',
        header: 'Tonaj (KG)',
        align: 'right',
        sortValue: (trip) => trip.weightKg ?? 0,
        render: (trip) => (
          <span className="tabular-nums text-slate-600">
            {trip.weightKg != null ? `${formatNumber(trip.weightKg)} kg` : '—'}
          </span>
        ),
      },
      {
        key: 'freightAmount',
        header: 'Navlun',
        align: 'right',
        sortValue: (trip) => resolveTripFinancials(trip).baseAmount,
        render: (trip) => (
          <span className="tabular-nums text-slate-700">
            {formatCurrency(resolveTripFinancials(trip).baseAmount)}
          </span>
        ),
      },
      {
        key: 'tax',
        header: 'KDV / Tevkifat',
        align: 'right',
        sortValue: (trip) => resolveTripFinancials(trip).vatAmount,
        render: (trip) => {
          const fin = resolveTripFinancials(trip);
          return (
            <div className="text-right tabular-nums">
              <div className="text-xs text-slate-700">
                {formatCurrency(fin.vatAmount)}
              </div>
              {fin.withholdAmount > 0 && (
                <div className="text-[11px] text-amber-700">
                  -{formatCurrency(fin.withholdAmount)}
                </div>
              )}
            </div>
          );
        },
      },
      {
        key: 'netCollectible',
        header: 'Net Tahsilat',
        align: 'right',
        sortValue: (trip) => resolveTripFinancials(trip).netCollectible,
        render: (trip) => (
          <span className="font-semibold tabular-nums text-slate-900">
            {formatCurrency(resolveTripFinancials(trip).netCollectible)}
          </span>
        ),
      },
    ],
    [customerNameById],
  );

  const actions = useMemo<ReadonlyArray<AdaptiveRowAction<TripRecord>>>(
    () => [
      {
        id: 'relate-invoice',
        label: 'Fatura Bağla',
        icon: <Receipt className="h-4 w-4" aria-hidden="true" />,
        disabled: (trip) => !canRelateInvoice(trip),
        onClick: (trip) => {
          setActionError(null);
          setLinkingTrip(trip);
        },
      },
      {
        id: 'edit',
        label: 'Düzenle',
        icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
        onClick: openEditForm,
      },
      {
        id: 'delete',
        label: 'Sil',
        icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
        variant: 'danger',
        disabled: (trip) => Boolean(trip.invoiceId) || deleteTrip.isPending,
        onClick: (trip) => {
          void handleDeleteTrip(trip);
        },
      },
    ],
    [deleteTrip.isPending],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Seferler
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Sefer planlama, navlun hesaplama ve faturalama durumu takibi.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="no-print inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Yeni Sefer
        </button>
      </div>

      {!tripsQuery.isLoading && !tripsQuery.error && trips.length > 0 && (
        <dl className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Toplam Sefer
            </dt>
            <dd className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
              {summary.count}
            </dd>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Faturalı
            </dt>
            <dd className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
              {summary.invoicedCount}
            </dd>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Net Tahsilat
            </dt>
            <dd className="mt-0.5 truncate text-base font-semibold tabular-nums text-slate-900">
              {formatCurrency(summary.totalNet)}
            </dd>
          </div>
        </dl>
      )}

      <section
        aria-label="Sefer filtreleri"
        className="no-print rounded-lg border border-slate-200 bg-white p-3.5"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <label htmlFor={searchInputId} className="sr-only">
              Sefer ara
            </label>
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                id={searchInputId}
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Sefer no, plaka, müşteri veya güzergâh ara..."
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor={statusSelectId} className="sr-only">
              Durum filtresi
            </label>
            <select
              id={statusSelectId}
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as TripStatus | '')
              }
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              <option value="">Tüm Durumlar</option>
              {TRIP_STATUSES.map((statusOption) => (
                <option key={statusOption} value={statusOption}>
                  {TRIP_STATUS_LABELS[statusOption]}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor={invoicedSelectId} className="sr-only">
              Fatura durumu filtresi
            </label>
            <select
              id={invoicedSelectId}
              value={invoicedFilter}
              onChange={(event) =>
                setInvoicedFilter(event.target.value as InvoicedFilter)
              }
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              <option value="all">Fatura: Tümü</option>
              <option value="uninvoiced">Faturasız</option>
              <option value="invoiced">Faturalı</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor={dateFromId} className="sr-only">
              Başlangıç tarihi
            </label>
            <input
              id={dateFromId}
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              aria-label="Başlangıç tarihi"
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div className="lg:col-span-2">
            <label htmlFor={dateToId} className="sr-only">
              Bitiş tarihi
            </label>
            <input
              id={dateToId}
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              aria-label="Bitiş tarihi"
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>
        </div>

        {hasActiveFilters && (
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Filtreleri Temizle
            </button>
          </div>
        )}
      </section>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {actionError}
          </span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Hatayı kapat"
            className="rounded p-1 hover:bg-red-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <AdaptiveDataView
        data={trips}
        columns={columns}
        keyExtractor={(trip) => trip.id}
        actions={actions}
        onRowClick={openEditForm}
        defaultSortKey="tripDate"
        defaultSortDirection="desc"
        caption="Sefer listesi"
        isLoading={tripsQuery.isLoading}
        error={tripsQuery.error?.message ?? null}
        onRetry={() => {
          void tripsQuery.refetch();
        }}
        emptyTitle="Sefer bulunamadı"
        emptyDescription={
          hasActiveFilters
            ? 'Seçili filtrelerle eşleşen bir sefer yok.'
            : 'Henüz kayıtlı sefer bulunmuyor. İlk seferi oluşturarak başlayın.'
        }
        emptyAction={
          hasActiveFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50"
            >
              Filtreleri Temizle
            </button>
          ) : (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Yeni Sefer Oluştur
            </button>
          )
        }
        renderMobileCard={(trip) => {
          const fin = resolveTripFinancials(trip);
          const customerName =
            trip.customerName ?? customerNameById.get(trip.customerId) ?? '—';
          const isInvoiced = Boolean(trip.invoiceId);

          return (
            <article
              onClick={() => openEditForm(trip)}
              className="cursor-pointer rounded-lg border border-slate-200 bg-white p-4 transition-colors duration-150 active:bg-slate-50"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-sm font-semibold text-slate-900">
                      {trip.tripNo}
                    </span>
                    <span
                      className={clsx(
                        'inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium',
                        STATUS_BADGE_CLASS[trip.status],
                      )}
                    >
                      {TRIP_STATUS_LABELS[trip.status]}
                    </span>
                    {isInvoiced && (
                      <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        Faturalı
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-sm font-medium text-slate-800">
                    {trip.origin} → {trip.destination}
                  </p>
                </div>

                <div className="shrink-0 text-right">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                    Net Tahsilat
                  </p>
                  <p className="text-sm font-bold tabular-nums text-slate-900">
                    {formatCurrency(fin.netCollectible)}
                  </p>
                </div>
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs">
                <div className="min-w-0">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                    Müşteri
                  </dt>
                  <dd className="mt-0.5 truncate font-medium text-slate-800">
                    {customerName}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                    Plaka
                  </dt>
                  <dd className="mt-0.5 font-mono font-semibold uppercase text-slate-800">
                    {trip.plateSnapshot ? trip.plateSnapshot.toUpperCase() : '—'}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                    Tarih
                  </dt>
                  <dd className="mt-0.5 tabular-nums text-slate-600">
                    {formatDate(trip.tripDate)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                    Sürücü
                  </dt>
                  <dd className="mt-0.5 truncate text-slate-600">
                    {trip.driverNameSnapshot ?? '—'}
                  </dd>
                </div>
              </dl>

              <div
                className="no-print mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3"
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  disabled={!canRelateInvoice(trip)}
                  title={getRelateInvoiceTooltip(trip)}
                  onClick={() => {
                    setActionError(null);
                    setLinkingTrip(trip);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40"
                >
                  <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                  Fatura Bağla
                </button>
                <button
                  type="button"
                  onClick={() => openEditForm(trip)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Düzenle
                </button>
                <button
                  type="button"
                  disabled={isInvoiced || deleteTrip.isPending}
                  onClick={() => {
                    void handleDeleteTrip(trip);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-red-200 bg-red-50/60 px-3 text-xs font-medium text-red-700 transition-colors duration-150 hover:bg-red-100 disabled:pointer-events-none disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Sil
                </button>
              </div>
            </article>
          );
        }}
      />

      <TripFormSheet
        open={isFormOpen}
        onOpenChange={setIsFormOpen}
        trip={editingTrip}
      />

      <TripInvoiceLinkSheet
        open={Boolean(linkingTrip)}
        onOpenChange={(open) => {
          if (!open) {
            setLinkingTrip(null);
          }
        }}
        trip={linkingTrip}
        customerName={
          linkingTrip
            ? (linkingTrip.customerName ??
              customerNameById.get(linkingTrip.customerId))
            : undefined
        }
        onCreateNewInvoice={(trip) => {
          setLinkingTrip(null);
          setCreatingInvoiceForTrip(trip);
        }}
      />

      <InvoiceFormSheet
        open={Boolean(creatingInvoiceForTrip)}
        onOpenChange={(open) => {
          if (!open) {
            setCreatingInvoiceForTrip(null);
          }
        }}
        initialTrip={creatingInvoiceForTrip}
      />
    </div>
  );
}

export default TripsPage;
