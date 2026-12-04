import { useCallback, useId, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  INVOICE_PAYMENT_STATUS_LABELS,
  INVOICE_PAYMENT_STATUSES,
  InvoicePaymentStatus,
} from '@aar/shared-domain';
import {
  AdaptiveDataView,
  type AdaptiveColumn,
  type AdaptiveRowAction,
} from '../../components/responsive/AdaptiveDataView';
import { useCustomers } from '../../hooks/use-customers';
import {
  useDeleteInvoice,
  useInvoices,
  useUpdateInvoiceStatus,
  type InvoiceFilters,
  type InvoiceRecord,
} from '../../hooks/use-invoices';
import { InvoiceFormSheet } from './InvoiceFormSheet';

const PAYMENT_STATUS_BADGE_CLASS: Record<InvoicePaymentStatus, string> = {
  UNPAID: 'border-slate-200 bg-slate-100 text-slate-700',
  PARTIAL: 'border-amber-200 bg-amber-50 text-amber-800',
  PAID: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  OVERDUE: 'border-red-200 bg-red-50 text-red-700',
  CANCELLED: 'border-slate-200 bg-slate-50 text-slate-500 line-through',
};

const QUICK_PAYMENT_STATUSES: ReadonlyArray<InvoicePaymentStatus> = [
  InvoicePaymentStatus.UNPAID,
  InvoicePaymentStatus.PARTIAL,
  InvoicePaymentStatus.PAID,
];

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function formatDate(iso?: string | null): string {
  if (!iso) {
    return '—';
  }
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

function resolveRemaining(invoice: InvoiceRecord): number {
  if (invoice.paymentStatus === InvoicePaymentStatus.PAID) {
    return 0;
  }
  if (invoice.remainingAmount !== undefined) {
    return invoice.remainingAmount;
  }
  const paid = invoice.paidAmount ?? 0;
  return Math.max(0, invoice.netCollectible - paid);
}

interface ResolvedInvoiceTrips {
  count: number;
  tripNos: string[];
}

function resolveLinkedTrips(invoice: InvoiceRecord): ResolvedInvoiceTrips {
  if (invoice.trips && invoice.trips.length > 0) {
    const tripNos = invoice.trips.map((trip) => trip.tripNo);
    const count = Math.max(tripNos.length, invoice.tripIds?.length ?? 0);
    return { count, tripNos };
  }
  if (invoice.trip) {
    const count = Math.max(1, invoice.tripIds?.length ?? 0);
    return { count, tripNos: [invoice.trip.tripNo] };
  }
  if (invoice.tripIds && invoice.tripIds.length > 0) {
    return { count: invoice.tripIds.length, tripNos: [] };
  }
  if (invoice.tripId) {
    return { count: 1, tripNos: [] };
  }
  return { count: 0, tripNos: [] };
}

function InvoiceTripBadges({ invoice }: { invoice: InvoiceRecord }) {
  const { count, tripNos } = resolveLinkedTrips(invoice);

  if (count === 0) {
    return <span className="text-slate-400">—</span>;
  }

  if (tripNos.length === 0) {
    return (
      <span className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-700">
        {count} sefer
      </span>
    );
  }

  const tooltip = tripNos.join(', ');

  if (count <= 2 && tripNos.length === count) {
    return (
      <div
        title={tooltip}
        aria-label={`${count} bağlı sefer: ${tooltip}`}
        className="flex flex-wrap items-center gap-1"
      >
        {tripNos.map((tripNo) => (
          <span
            key={tripNo}
            className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700"
          >
            {tripNo}
          </span>
        ))}
      </div>
    );
  }

  const extraCount = count - 1;

  return (
    <div
      title={tooltip}
      aria-label={`${count} bağlı sefer: ${tooltip}`}
      className="inline-flex flex-wrap items-center gap-1"
    >
      <span className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">
        {tripNos[0]}
      </span>
      <span className="inline-flex items-center rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700">
        +{extraCount}
      </span>
    </div>
  );
}

export function InvoicesPage() {
  const searchInputId = useId();
  const statusSelectId = useId();
  const dateFromId = useId();
  const dateToId = useId();

  const [search, setSearch] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    InvoicePaymentStatus | ''
  >('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<InvoiceRecord | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  const queryFilters = useMemo<InvoiceFilters>(
    () => ({
      search: search.trim() || undefined,
      paymentStatus: paymentStatusFilter || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    }),
    [search, paymentStatusFilter, dateFrom, dateTo],
  );

  const invoicesQuery = useInvoices(queryFilters);
  const customersQuery = useCustomers({ limit: 200 });
  const deleteInvoice = useDeleteInvoice();
  const updateInvoiceStatus = useUpdateInvoiceStatus();

  const customerNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const customer of customersQuery.data ?? []) {
      map.set(customer.id, customer.name);
    }
    return map;
  }, [customersQuery.data]);

  const invoices = invoicesQuery.data ?? [];

  const summary = useMemo(() => {
    let totalNet = 0;
    let totalRemaining = 0;

    for (const invoice of invoices) {
      if (invoice.paymentStatus === InvoicePaymentStatus.CANCELLED) {
        continue;
      }
      totalNet += invoice.netCollectible;
      totalRemaining += resolveRemaining(invoice);
    }

    return {
      count: invoices.length,
      totalNet,
      totalRemaining,
    };
  }, [invoices]);

  const hasActiveFilters = Boolean(
    search.trim() || paymentStatusFilter || dateFrom || dateTo,
  );

  const clearFilters = () => {
    setSearch('');
    setPaymentStatusFilter('');
    setDateFrom('');
    setDateTo('');
  };

  const openCreateForm = () => {
    setEditingInvoice(null);
    setActionError(null);
    setIsFormOpen(true);
  };

  const openEditForm = (invoice: InvoiceRecord) => {
    setEditingInvoice(invoice);
    setActionError(null);
    setIsFormOpen(true);
  };

  const handleQuickStatusChange = useCallback(
    async (invoice: InvoiceRecord, nextStatus: InvoicePaymentStatus) => {
      if (invoice.paymentStatus === nextStatus) {
        return;
      }

      setActionError(null);
      setUpdatingStatusId(invoice.id);
      try {
        await updateInvoiceStatus.mutateAsync({
          id: invoice.id,
          paymentStatus: nextStatus,
        });
      } catch (error: unknown) {
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Fatura durumu güncellenemedi.';
        setActionError(message);
      } finally {
        setUpdatingStatusId((current) =>
          current === invoice.id ? null : current,
        );
      }
    },
    [updateInvoiceStatus],
  );

  const handleDeleteInvoice = useCallback(
    async (invoice: InvoiceRecord) => {
      const confirmed = window.confirm(
        `${invoice.invoiceNo} numaralı faturayı silmek istediğinize emin misiniz?`,
      );
      if (!confirmed) {
        return;
      }

      setActionError(null);
      try {
        await deleteInvoice.mutateAsync(invoice.id);
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : 'Fatura silinemedi.';
        setActionError(message);
      }
    },
    [deleteInvoice],
  );

  const columns = useMemo<ReadonlyArray<AdaptiveColumn<InvoiceRecord>>>(
    () => [
      {
        key: 'invoiceNo',
        header: 'Fatura No',
        isPrimary: true,
        sortValue: (invoice) => invoice.invoiceNo,
        render: (invoice) => (
          <span className="font-mono text-xs font-semibold uppercase text-slate-900">
            {invoice.invoiceNo}
          </span>
        ),
      },
      {
        key: 'invoiceDate',
        header: 'Fatura Tarihi',
        isSecondary: true,
        sortValue: (invoice) => invoice.invoiceDate,
        render: (invoice) => (
          <span className="tabular-nums text-slate-600">
            {formatDate(invoice.invoiceDate)}
          </span>
        ),
      },
      {
        key: 'dueDate',
        header: 'Vade',
        sortValue: (invoice) => invoice.dueDate ?? '',
        render: (invoice) => (
          <span className="tabular-nums text-slate-600">
            {formatDate(invoice.dueDate)}
          </span>
        ),
      },
      {
        key: 'paymentStatus',
        header: 'Ödeme Durumu',
        sortValue: (invoice) =>
          INVOICE_PAYMENT_STATUS_LABELS[invoice.paymentStatus],
        render: (invoice) => {
          const isUpdating =
            updatingStatusId === invoice.id || updateInvoiceStatus.isPending;
          const isQuickStatus = QUICK_PAYMENT_STATUSES.includes(
            invoice.paymentStatus,
          );

          return (
            <select
              value={invoice.paymentStatus}
              disabled={isUpdating}
              aria-label={`${invoice.invoiceNo} ödeme durumu`}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => {
                void handleQuickStatusChange(
                  invoice,
                  event.target.value as InvoicePaymentStatus,
                );
              }}
              className={clsx(
                'cursor-pointer rounded border px-2 py-0.5 text-xs font-medium transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-slate-900/20 disabled:cursor-wait disabled:opacity-60',
                PAYMENT_STATUS_BADGE_CLASS[invoice.paymentStatus],
              )}
            >
              {!isQuickStatus && (
                <option value={invoice.paymentStatus} disabled>
                  {INVOICE_PAYMENT_STATUS_LABELS[invoice.paymentStatus]}
                </option>
              )}
              {QUICK_PAYMENT_STATUSES.map((statusOption) => (
                <option key={statusOption} value={statusOption}>
                  {INVOICE_PAYMENT_STATUS_LABELS[statusOption]}
                </option>
              ))}
            </select>
          );
        },
      },
      {
        key: 'customer',
        header: 'Müşteri',
        sortValue: (invoice) =>
          invoice.customerName ?? customerNameById.get(invoice.customerId) ?? '',
        render: (invoice) => (
          <span className="block max-w-[190px] truncate font-medium text-slate-900">
            {invoice.customerName ??
              customerNameById.get(invoice.customerId) ??
              '—'}
          </span>
        ),
      },
      {
        key: 'trips',
        header: 'Seferler',
        align: 'left',
        sortValue: (invoice) => resolveLinkedTrips(invoice).count,
        render: (invoice) => <InvoiceTripBadges invoice={invoice} />,
      },
      {
        key: 'baseAmount',
        header: 'Matrah',
        align: 'right',
        sortValue: (invoice) => invoice.baseAmount,
        render: (invoice) => (
          <span className="tabular-nums text-slate-700">
            {formatCurrency(invoice.baseAmount)}
          </span>
        ),
      },
      {
        key: 'tax',
        header: 'KDV / Tevkifat',
        align: 'right',
        sortValue: (invoice) => invoice.vatAmount,
        render: (invoice) => (
          <div className="text-right tabular-nums">
            <div className="text-xs text-slate-700">
              {formatCurrency(invoice.vatAmount)}
            </div>
            {invoice.withholdAmount > 0 && (
              <div className="text-[11px] text-amber-700">
                -{formatCurrency(invoice.withholdAmount)}
              </div>
            )}
          </div>
        ),
      },
      {
        key: 'netCollectible',
        header: 'Net Tahsilat',
        align: 'right',
        sortValue: (invoice) => invoice.netCollectible,
        render: (invoice) => (
          <span className="font-semibold tabular-nums text-slate-900">
            {formatCurrency(invoice.netCollectible)}
          </span>
        ),
      },
      {
        key: 'remaining',
        header: 'Kalan',
        align: 'right',
        sortValue: (invoice) => resolveRemaining(invoice),
        render: (invoice) => {
          const remaining = resolveRemaining(invoice);
          return (
            <span
              className={clsx(
                'tabular-nums font-medium',
                remaining > 0 ? 'text-slate-900' : 'text-emerald-700',
              )}
            >
              {formatCurrency(remaining)}
            </span>
          );
        },
      },
    ],
    [
      customerNameById,
      handleQuickStatusChange,
      updateInvoiceStatus.isPending,
      updatingStatusId,
    ],
  );

  const actions = useMemo<ReadonlyArray<AdaptiveRowAction<InvoiceRecord>>>(
    () => [
      {
        id: 'mark-paid',
        label: 'Ödendi İşaretle',
        icon: (
          <CheckCircle2
            className="h-4 w-4 text-emerald-700"
            aria-hidden="true"
          />
        ),
        hidden: (invoice) => invoice.paymentStatus === InvoicePaymentStatus.PAID,
        disabled: (invoice) =>
          updatingStatusId === invoice.id || updateInvoiceStatus.isPending,
        onClick: (invoice) => {
          void handleQuickStatusChange(invoice, InvoicePaymentStatus.PAID);
        },
      },
      {
        id: 'mark-unpaid',
        label: 'Ödenmedi Yap',
        icon: (
          <RotateCcw className="h-4 w-4 text-amber-700" aria-hidden="true" />
        ),
        hidden: (invoice) => invoice.paymentStatus !== InvoicePaymentStatus.PAID,
        disabled: (invoice) =>
          updatingStatusId === invoice.id || updateInvoiceStatus.isPending,
        onClick: (invoice) => {
          void handleQuickStatusChange(invoice, InvoicePaymentStatus.UNPAID);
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
        disabled: () => deleteInvoice.isPending,
        onClick: (invoice) => {
          void handleDeleteInvoice(invoice);
        },
      },
    ],
    [
      deleteInvoice.isPending,
      handleDeleteInvoice,
      handleQuickStatusChange,
      updateInvoiceStatus.isPending,
      updatingStatusId,
    ],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Faturalar
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Sefer faturalandırma, KDV-tevkifat özeti ve tahsilat durumu takibi.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="no-print inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Yeni Fatura
        </button>
      </div>

      {!invoicesQuery.isLoading && !invoicesQuery.error && invoices.length > 0 && (
        <dl className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Toplam Fatura
            </dt>
            <dd className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
              {summary.count}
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
          <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Kalan Bakiye
            </dt>
            <dd className="mt-0.5 truncate text-base font-semibold tabular-nums text-slate-900">
              {formatCurrency(summary.totalRemaining)}
            </dd>
          </div>
        </dl>
      )}

      <section
        aria-label="Fatura filtreleri"
        className="no-print rounded-lg border border-slate-200 bg-white p-3.5"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <label htmlFor={searchInputId} className="sr-only">
              Fatura ara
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
                placeholder="Fatura no veya müşteri ara..."
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
          </div>

          <div className="lg:col-span-3">
            <label htmlFor={statusSelectId} className="sr-only">
              Ödeme durumu filtresi
            </label>
            <select
              id={statusSelectId}
              value={paymentStatusFilter}
              onChange={(event) =>
                setPaymentStatusFilter(
                  event.target.value as InvoicePaymentStatus | '',
                )
              }
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              <option value="">Tüm Ödeme Durumları</option>
              {INVOICE_PAYMENT_STATUSES.map((statusOption) => (
                <option key={statusOption} value={statusOption}>
                  {INVOICE_PAYMENT_STATUS_LABELS[statusOption]}
                </option>
              ))}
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
        data={invoices}
        columns={columns}
        keyExtractor={(invoice) => invoice.id}
        actions={actions}
        onRowClick={openEditForm}
        defaultSortKey="invoiceDate"
        defaultSortDirection="desc"
        caption="Fatura listesi"
        isLoading={invoicesQuery.isLoading}
        error={invoicesQuery.error?.message ?? null}
        onRetry={() => {
          void invoicesQuery.refetch();
        }}
        emptyTitle="Fatura bulunamadı"
        emptyDescription={
          hasActiveFilters
            ? 'Seçili filtrelerle eşleşen bir fatura yok.'
            : 'Henüz oluşturulmuş fatura bulunmuyor. Tamamlanmış bir seferden fatura kesebilirsiniz.'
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
              Yeni Fatura Oluştur
            </button>
          )
        }
        renderMobileCard={(invoice) => {
          const customerName =
            invoice.customerName ??
            customerNameById.get(invoice.customerId) ??
            '—';
          const remaining = resolveRemaining(invoice);
          const tripCount = resolveLinkedTrips(invoice).count;
          const isStatusUpdating =
            updatingStatusId === invoice.id || updateInvoiceStatus.isPending;
          const isQuickStatus = QUICK_PAYMENT_STATUSES.includes(
            invoice.paymentStatus,
          );

          return (
            <article
              onClick={() => openEditForm(invoice)}
              className="cursor-pointer rounded-lg border border-slate-200 bg-white p-4 transition-colors duration-150 active:bg-slate-50"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-sm font-semibold uppercase text-slate-900">
                      {invoice.invoiceNo}
                    </span>
                    <select
                      value={invoice.paymentStatus}
                      disabled={isStatusUpdating}
                      aria-label={`${invoice.invoiceNo} ödeme durumu`}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => {
                        void handleQuickStatusChange(
                          invoice,
                          event.target.value as InvoicePaymentStatus,
                        );
                      }}
                      className={clsx(
                        'cursor-pointer rounded border px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-slate-900/20 disabled:cursor-wait disabled:opacity-60',
                        PAYMENT_STATUS_BADGE_CLASS[invoice.paymentStatus],
                      )}
                    >
                      {!isQuickStatus && (
                        <option value={invoice.paymentStatus} disabled>
                          {INVOICE_PAYMENT_STATUS_LABELS[invoice.paymentStatus]}
                        </option>
                      )}
                      {QUICK_PAYMENT_STATUSES.map((statusOption) => (
                        <option key={statusOption} value={statusOption}>
                          {INVOICE_PAYMENT_STATUS_LABELS[statusOption]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="mt-1 truncate text-sm font-medium text-slate-800">
                    {customerName}
                  </p>
                </div>

                <div className="shrink-0 text-right">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                    Net Tahsilat
                  </p>
                  <p className="text-sm font-bold tabular-nums text-slate-900">
                    {formatCurrency(invoice.netCollectible)}
                  </p>
                </div>
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs">
                <div className="min-w-0">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                    Fatura Tarihi
                  </dt>
                  <dd className="mt-0.5 tabular-nums text-slate-700">
                    {formatDate(invoice.invoiceDate)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                    Vade
                  </dt>
                  <dd className="mt-0.5 tabular-nums text-slate-700">
                    {formatDate(invoice.dueDate)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                    Kalan Tutar
                  </dt>
                  <dd
                    className={clsx(
                      'mt-0.5 font-semibold tabular-nums',
                      remaining > 0 ? 'text-slate-900' : 'text-emerald-700',
                    )}
                  >
                    {formatCurrency(remaining)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] uppercase tracking-wide text-slate-400">
                    {tripCount > 1 ? `Bağlı Seferler (${tripCount})` : 'Bağlı Sefer'}
                  </dt>
                  <dd className="mt-0.5 text-slate-700">
                    <InvoiceTripBadges invoice={invoice} />
                  </dd>
                </div>
              </dl>

              <div
                className="no-print mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3"
                onClick={(event) => event.stopPropagation()}
              >
                {invoice.paymentStatus === InvoicePaymentStatus.PAID ? (
                  <button
                    type="button"
                    disabled={isStatusUpdating}
                    onClick={() => {
                      void handleQuickStatusChange(
                        invoice,
                        InvoicePaymentStatus.UNPAID,
                      );
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50/70 px-3 text-xs font-medium text-amber-800 transition-colors duration-150 hover:bg-amber-100 disabled:pointer-events-none disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Ödenmedi Yap
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isStatusUpdating}
                    onClick={() => {
                      void handleQuickStatusChange(
                        invoice,
                        InvoicePaymentStatus.PAID,
                      );
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50/70 px-3 text-xs font-medium text-emerald-800 transition-colors duration-150 hover:bg-emerald-100 disabled:pointer-events-none disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Ödendi İşaretle
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEditForm(invoice)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Düzenle
                </button>
                <button
                  type="button"
                  disabled={deleteInvoice.isPending}
                  onClick={() => {
                    void handleDeleteInvoice(invoice);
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

      <InvoiceFormSheet
        open={isFormOpen}
        onOpenChange={setIsFormOpen}
        invoice={editingInvoice}
      />
    </div>
  );
}

export default InvoicesPage;
