import { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  FileText,
  Link2,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  INVOICE_PAYMENT_STATUS_LABELS,
  norm,
  type InvoicePaymentStatus,
} from '@aar/shared-domain';
import {
  useInvoices,
  useLinkTripToInvoice,
  type InvoiceRecord,
} from '../../hooks/use-invoices';
import type { TripRecord } from '../../hooks/use-trips';

export interface TripInvoiceLinkSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trip: TripRecord | null;
  customerName?: string;
  onCreateNewInvoice: (trip: TripRecord) => void;
  onLinked?: (invoice: InvoiceRecord) => void;
}

const PAYMENT_STATUS_BADGE_CLASS: Record<InvoicePaymentStatus, string> = {
  UNPAID: 'border-slate-200 bg-slate-100 text-slate-700',
  PARTIAL: 'border-amber-200 bg-amber-50 text-amber-800',
  PAID: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  OVERDUE: 'border-red-200 bg-red-50 text-red-700',
  CANCELLED: 'border-slate-200 bg-slate-50 text-slate-500 line-through',
};

function formatTry(amount: number): string {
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

function resolveLinkedTripCount(invoice: InvoiceRecord): number {
  const tripIdsCount = invoice.tripIds?.length ?? 0;
  const tripsCount = invoice.trips?.length ?? (invoice.trip ? 1 : 0);
  const singleTripCount = invoice.tripId ? 1 : 0;
  return Math.max(tripIdsCount, tripsCount, singleTripCount);
}

function resolveExistingTripIds(invoice: InvoiceRecord): string[] {
  if (invoice.tripIds) {
    return invoice.tripIds;
  }
  if (invoice.trips) {
    return invoice.trips.map((linkedTrip) => linkedTrip.id);
  }
  if (invoice.trip?.id) {
    return [invoice.trip.id];
  }
  if (invoice.tripId) {
    return [invoice.tripId];
  }
  return [];
}

function matchesInvoiceQuery(
  invoice: InvoiceRecord,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) {
    return true;
  }

  const tripNos =
    invoice.trips && invoice.trips.length > 0
      ? invoice.trips.map((linkedTrip) => linkedTrip.tripNo)
      : invoice.trip?.tripNo
        ? [invoice.trip.tripNo]
        : [];

  const haystack = norm(
    [invoice.invoiceNo, formatDate(invoice.invoiceDate), ...tripNos].join(' '),
  );

  return haystack.includes(normalizedQuery);
}

export function TripInvoiceLinkSheet({
  open,
  onOpenChange,
  trip,
  customerName,
  onCreateNewInvoice,
  onLinked,
}: TripInvoiceLinkSheetProps) {
  const titleId = useId();
  const searchInputId = useId();

  const [searchQuery, setSearchQuery] = useState('');
  const [linkingInvoiceId, setLinkingInvoiceId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);

  const invoicesQuery = useInvoices(
    {
      customerId: trip?.customerId,
      limit: 200,
    },
    { enabled: open && Boolean(trip?.customerId) },
  );
  const linkTripToInvoice = useLinkTripToInvoice();

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      setLinkingInvoiceId(null);
      setLinkError(null);
      return;
    }

    setSearchQuery('');
    setLinkingInvoiceId(null);
    setLinkError(null);
    linkTripToInvoice.reset();
  }, [open, trip?.id]);

  useEffect(() => {
    if (!open || !trip) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onOpenChange(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, trip, onOpenChange]);

  const invoices = invoicesQuery.data ?? [];

  const filteredInvoices = useMemo(() => {
    const normalizedQuery = norm(searchQuery);
    if (!normalizedQuery) {
      return invoices;
    }
    return invoices.filter((invoice) =>
      matchesInvoiceQuery(invoice, normalizedQuery),
    );
  }, [invoices, searchQuery]);

  if (!open || !trip || typeof document === 'undefined') {
    return null;
  }

  const resolvedCustomerName =
    customerName ?? trip.customerName ?? trip.customer?.name ?? '—';
  const origin = trip.origin || trip.fromLocation || '—';
  const destination = trip.destination || trip.toLocation || '—';
  const tripAmount =
    trip.netCollectible !== undefined && Number.isFinite(trip.netCollectible)
      ? trip.netCollectible
      : trip.freightAmount;

  const isLinkingAny = linkingInvoiceId !== null;
  const activeError = linkError ?? linkTripToInvoice.error?.message ?? null;

  const handleCreateNew = () => {
    onOpenChange(false);
    onCreateNewInvoice(trip);
  };

  const handleLinkInvoice = async (invoice: InvoiceRecord) => {
    setLinkError(null);
    setLinkingInvoiceId(invoice.id);

    try {
      const updated = await linkTripToInvoice.mutateAsync({
        invoiceId: invoice.id,
        existingTripIds: resolveExistingTripIds(invoice),
        tripId: trip.id,
      });
      onLinked?.(updated);
      onOpenChange(false);
    } catch (error: unknown) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Sefer faturaya bağlanırken bir hata oluştu.';
      setLinkError(message);
    } finally {
      setLinkingInvoiceId(null);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-40 flex items-end justify-center md:items-center md:p-4">
      <div
        className="fixed inset-0 bg-slate-950/45 transition-opacity"
        aria-hidden="true"
        onClick={() => onOpenChange(false)}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white md:max-h-[85vh] md:max-w-xl md:rounded-xl"
      >
        <div className="border-b border-slate-200 px-4 py-3.5 md:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id={titleId}
                className="truncate text-base font-semibold tracking-tight text-slate-900"
              >
                Fatura İlişkilendir
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Bu sefer için yeni fatura oluşturabilir veya müşterinin mevcut
                bir faturasına bağlayabilirsiniz.
              </p>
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

          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-900">
                  {trip.tripNo}
                </span>
                <span className="truncate text-xs font-medium text-slate-700">
                  {origin} &rarr; {destination}
                </span>
              </div>
              <p className="truncate text-xs text-slate-500">
                {resolvedCustomerName}
              </p>
            </div>

            <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
              {formatTry(tripAmount)}
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 md:px-6">
          <div>
            <button
              type="button"
              disabled={isLinkingAny}
              onClick={handleCreateNew}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Yeni Fatura Oluştur
            </button>
          </div>

          {activeError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span className="flex-1">{activeError}</span>
            </div>
          )}

          <section aria-label="Mevcut Faturaya Bağla" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Mevcut Faturaya Bağla
              </h3>
              {!invoicesQuery.isLoading && !invoicesQuery.error && (
                <span className="text-xs tabular-nums text-slate-500">
                  {filteredInvoices.length} fatura
                </span>
              )}
            </div>

            <div className="relative flex items-center">
              <label htmlFor={searchInputId} className="sr-only">
                Fatura ara
              </label>
              <Search
                className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                id={searchInputId}
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Fatura no, tarih veya bağlı sefer no ile ara..."
                autoComplete="off"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>

            {invoicesQuery.isLoading ? (
              <div
                aria-live="polite"
                className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3"
              >
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Müşteri faturaları yükleniyor...</span>
                </div>
                <div className="space-y-2">
                  <div className="h-14 animate-pulse rounded-md bg-slate-200/70" />
                  <div className="h-14 animate-pulse rounded-md bg-slate-200/70" />
                </div>
              </div>
            ) : invoicesQuery.error ? (
              <div
                role="alert"
                className="flex flex-col items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50/70 p-3.5 sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-2 text-xs text-red-700">
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {invoicesQuery.error.message ||
                      'Faturalar yüklenirken bir hata oluştu.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void invoicesQuery.refetch();
                  }}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 text-xs font-medium text-red-700 transition-colors duration-150 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Tekrar Dene
                </button>
              </div>
            ) : invoices.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center">
                <FileText
                  className="h-6 w-6 text-slate-400"
                  aria-hidden="true"
                />
                <p className="mt-2 max-w-sm text-xs text-slate-600">
                  Bu müşteriye ait kayıtlı fatura bulunamadı. Yukarıdan yeni
                  fatura oluşturabilirsiniz.
                </p>
              </div>
            ) : filteredInvoices.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-7 text-center">
                <p className="text-xs text-slate-600">
                  &ldquo;{searchQuery.trim()}&rdquo; ile eşleşen fatura
                  bulunamadı.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mt-2.5 inline-flex min-h-[36px] items-center rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                >
                  Aramayı Temizle
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
                {filteredInvoices.map((invoice) => {
                  const linkedCount = resolveLinkedTripCount(invoice);
                  const isThisLinking = linkingInvoiceId === invoice.id;
                  const statusLabel =
                    INVOICE_PAYMENT_STATUS_LABELS[invoice.paymentStatus];
                  const statusClass =
                    PAYMENT_STATUS_BADGE_CLASS[invoice.paymentStatus];

                  return (
                    <li
                      key={invoice.id}
                      className="flex flex-col gap-3 px-3.5 py-3 transition-colors duration-150 hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold tabular-nums text-slate-900">
                            {invoice.invoiceNo}
                          </span>
                          <span
                            className={clsx(
                              'inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium',
                              statusClass,
                            )}
                          >
                            {statusLabel}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500">
                          <span className="tabular-nums">
                            {formatDate(invoice.invoiceDate)}
                          </span>
                          <span aria-hidden="true">&middot;</span>
                          <span className="tabular-nums">
                            {linkedCount} sefer
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <span className="text-sm font-semibold tabular-nums text-slate-900">
                          {formatTry(invoice.netCollectible)}
                        </span>

                        <button
                          type="button"
                          disabled={isLinkingAny}
                          aria-busy={isThisLinking}
                          onClick={() => {
                            void handleLinkInvoice(invoice);
                          }}
                          className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 transition-colors duration-150 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isThisLinking ? (
                            <>
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                              <span>Bağlanıyor...</span>
                            </>
                          ) : (
                            <>
                              <Link2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Bağla</span>
                            </>
                          )}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
