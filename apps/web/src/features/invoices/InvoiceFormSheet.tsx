import {
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  ChevronRight,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  calculateFreightAndVat,
  INVOICE_PAYMENT_STATUS_LABELS,
  INVOICE_PAYMENT_STATUSES,
  InvoicePaymentStatus,
  norm,
  TripStatus,
  VAT_RATES,
  WITHHOLD_MODE_LABELS,
  WITHHOLD_MODES,
  WithholdMode,
  type CreateInvoiceDto,
  type UpdateInvoiceDto,
  type VatRate,
} from '@aar/shared-domain';
import {
  SearchableBottomSheet,
  type SearchableSheetOption,
} from '../../components/responsive/SearchableBottomSheet';
import { StickyCalculationBar } from '../../components/responsive/StickyCalculationBar';
import { TurkishNumberInput } from '../../components/responsive/TurkishNumberInput';
import { useCustomers } from '../../hooks/use-customers';
import {
  useCreateInvoice,
  useUpdateInvoice,
  type InvoiceRecord,
} from '../../hooks/use-invoices';
import { useTrips, type TripRecord } from '../../hooks/use-trips';

export interface InvoiceFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice?: InvoiceRecord | null;
  onSuccess?: (saved: InvoiceRecord) => void;
}

type ActivePicker = 'customer' | 'trip' | null;

interface InvoiceFormValues {
  invoiceNo: string;
  invoiceDate: string;
  dueDate: string;
  customerId: string;
  tripIds: string[];
  baseAmount: number | null;
  vatRate: VatRate;
  withholdMode: WithholdMode;
  paymentStatus: InvoicePaymentStatus;
  notes: string;
}

function getTodayDateString(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

function toDateInputValue(iso?: string | null): string {
  if (!iso) {
    return '';
  }
  return iso.length >= 10 ? iso.slice(0, 10) : '';
}

function addDays(dateStr: string, days: number): string {
  if (!dateStr || days <= 0) {
    return dateStr;
  }
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return dateStr;
  }
  parsed.setDate(parsed.getDate() + days);
  const offsetMs = parsed.getTimezoneOffset() * 60_000;
  return new Date(parsed.getTime() - offsetMs).toISOString().slice(0, 10);
}

function formatTry(amount: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function getTripBaseAmount(trip: TripRecord): number {
  if (Number.isFinite(trip.freightAmount) && trip.freightAmount > 0) {
    return trip.freightAmount;
  }
  return calculateFreightAndVat({
    weightKg: trip.weightKg,
    ratePerKg: trip.ratePerKg,
    freightAmount: trip.freightAmount,
    vatRate: trip.vatRate,
    withholdMode: trip.withholdMode,
  }).baseAmount;
}

function matchesTripQuery(trip: TripRecord, normalizedQuery: string): boolean {
  if (!normalizedQuery) {
    return true;
  }
  const tripNoNorm = norm(trip.tripNo);
  const tripNoDigits = trip.tripNo.replace(/\D/g, '');
  const lastSixDigits = tripNoDigits.slice(-6);
  const queryDigits = normalizedQuery.replace(/\D/g, '');

  if (
    tripNoNorm.includes(normalizedQuery) ||
    (queryDigits.length > 0 &&
      (tripNoDigits.endsWith(queryDigits) || lastSixDigits.includes(queryDigits)))
  ) {
    return true;
  }

  const haystack = norm(
    [
      trip.customerName ?? '',
      trip.origin,
      trip.destination,
      trip.plateSnapshot ?? '',
      trip.waybillNo ?? '',
    ].join(' '),
  );
  return haystack.includes(normalizedQuery);
}

function createInitialValues(invoice?: InvoiceRecord | null): InvoiceFormValues {
  if (!invoice) {
    return {
      invoiceNo: '',
      invoiceDate: getTodayDateString(),
      dueDate: '',
      customerId: '',
      tripIds: [],
      baseAmount: null,
      vatRate: 20,
      withholdMode: WithholdMode.AUTO,
      paymentStatus: InvoicePaymentStatus.UNPAID,
      notes: '',
    };
  }

  const existingTripIds =
    invoice.tripIds && invoice.tripIds.length > 0
      ? invoice.tripIds
      : invoice.tripId
        ? [invoice.tripId]
        : [];

  return {
    invoiceNo: invoice.invoiceNo,
    invoiceDate: toDateInputValue(invoice.invoiceDate) || getTodayDateString(),
    dueDate: toDateInputValue(invoice.dueDate),
    customerId: invoice.customerId,
    tripIds: existingTripIds,
    baseAmount: invoice.baseAmount,
    vatRate: invoice.vatRate,
    withholdMode: invoice.withholdMode,
    paymentStatus: invoice.paymentStatus,
    notes: invoice.notes ?? '',
  };
}

export function InvoiceFormSheet({
  open,
  onOpenChange,
  invoice = null,
  onSuccess,
}: InvoiceFormSheetProps) {
  const isEditing = Boolean(invoice);

  const formId = useId();
  const titleId = useId();
  const invoiceNoId = useId();
  const invoiceDateId = useId();
  const dueDateId = useId();
  const tripQuickSearchId = useId();
  const notesInputId = useId();

  const [values, setValues] = useState<InvoiceFormValues>(() =>
    createInitialValues(invoice),
  );
  const [tripQuickQuery, setTripQuickQuery] = useState('');
  const [activePicker, setActivePicker] = useState<ActivePicker>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const customersQuery = useCustomers({ isActive: true, limit: 200 });
  const uninvoicedTripsQuery = useTrips({
    status: TripStatus.COMPLETED,
    invoiced: false,
    limit: 200,
  });

  const createInvoice = useCreateInvoice();
  const updateInvoice = useUpdateInvoice();

  useEffect(() => {
    if (!open) {
      setActivePicker(null);
      setTripQuickQuery('');
      setValidationError(null);
      return;
    }

    setValues(createInitialValues(invoice));
    setTripQuickQuery('');
    setValidationError(null);
    createInvoice.reset();
    updateInvoice.reset();
  }, [open, invoice]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activePicker === null) {
        onOpenChange(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, activePicker, onOpenChange]);

  const customers = customersQuery.data ?? [];
  const uninvoicedTrips = uninvoicedTripsQuery.data ?? [];

  const customerMap = useMemo(() => {
    const map = new Map<string, (typeof customers)[number]>();
    for (const customer of customers) {
      map.set(customer.id, customer);
    }
    return map;
  }, [customers]);

  const tripMap = useMemo(() => {
    const map = new Map<string, TripRecord>();
    for (const trip of uninvoicedTrips) {
      map.set(trip.id, trip);
    }
    return map;
  }, [uninvoicedTrips]);

  const selectedCustomer = values.customerId
    ? customerMap.get(values.customerId) ?? null
    : null;

  const selectedTrips = useMemo(
    () =>
      values.tripIds
        .map((id) => tripMap.get(id))
        .filter((item): item is TripRecord => Boolean(item)),
    [values.tripIds, tripMap],
  );

  const quickMatchingTrips = useMemo(() => {
    const normalized = norm(tripQuickQuery);
    if (!normalized) {
      return [];
    }
    return uninvoicedTrips
      .filter((trip) => matchesTripQuery(trip, normalized))
      .slice(0, 5);
  }, [tripQuickQuery, uninvoicedTrips]);

  const customerOptions = useMemo<SearchableSheetOption[]>(
    () =>
      customers.map((customer) => {
        const paymentTermDays = customer.paymentTermDays ?? 0;
        return {
          value: customer.id,
          label: customer.name,
          subtitle:
            [customer.taxOffice, customer.taxNumber]
              .filter(Boolean)
              .join(' · ') || undefined,
          meta: paymentTermDays > 0 ? `${paymentTermDays} gün vade` : 'Peşin',
          keywords: [customer.taxNumber ?? '', customer.phone ?? ''].filter(
            Boolean,
          ),
        };
      }),
    [customers],
  );

  const tripOptions = useMemo<SearchableSheetOption[]>(
    () =>
      uninvoicedTrips.map((trip) => {
        const customerName =
          trip.customerName ?? customerMap.get(trip.customerId)?.name ?? '';
        const base = getTripBaseAmount(trip);
        const lastSix = trip.tripNo.replace(/\D/g, '').slice(-6);
        return {
          value: trip.id,
          label: trip.tripNo,
          subtitle: [
            customerName,
            `${trip.origin} → ${trip.destination}`,
            trip.plateSnapshot?.toUpperCase(),
          ]
            .filter(Boolean)
            .join(' · '),
          meta: formatTry(base),
          badge: lastSix ? `#${lastSix}` : undefined,
          keywords: [
            trip.tripNo,
            lastSix,
            customerName,
            trip.origin,
            trip.destination,
            trip.plateSnapshot ?? '',
          ].filter(Boolean),
        };
      }),
    [uninvoicedTrips, customerMap],
  );

  const calculation = useMemo(
    () =>
      calculateFreightAndVat({
        freightAmount: values.baseAmount ?? 0,
        vatRate: values.vatRate,
        withholdMode: values.withholdMode,
      }),
    [values.baseAmount, values.vatRate, values.withholdMode],
  );

  const applySelectedTrip = (trip: TripRecord) => {
    const customer = customerMap.get(trip.customerId);
    setValues((prev) => {
      const sameCustomer =
        prev.customerId === '' || prev.customerId === trip.customerId;
      const nextTripIds = sameCustomer
        ? prev.tripIds.includes(trip.id)
          ? prev.tripIds
          : [...prev.tripIds, trip.id]
        : [trip.id];

      const summedBase = nextTripIds.reduce((acc, id) => {
        const matched = id === trip.id ? trip : tripMap.get(id);
        return acc + (matched ? getTripBaseAmount(matched) : 0);
      }, 0);

      const paymentTermDays = customer?.paymentTermDays ?? 0;
      const nextDueDate =
        prev.dueDate ||
        (paymentTermDays > 0 ? addDays(prev.invoiceDate, paymentTermDays) : '');

      return {
        ...prev,
        customerId: trip.customerId,
        tripIds: nextTripIds,
        baseAmount: summedBase > 0 ? summedBase : getTripBaseAmount(trip),
        vatRate: trip.vatRate,
        withholdMode: trip.withholdMode,
        dueDate: nextDueDate,
      };
    });
    setTripQuickQuery('');
    setValidationError(null);
  };

  const handleRemoveTrip = (tripId: string) => {
    setValues((prev) => {
      const remainingIds = prev.tripIds.filter((id) => id !== tripId);
      const summedBase = remainingIds.reduce((acc, id) => {
        const matched = tripMap.get(id);
        return acc + (matched ? getTripBaseAmount(matched) : 0);
      }, 0);

      return {
        ...prev,
        tripIds: remainingIds,
        baseAmount: remainingIds.length > 0 ? summedBase : prev.baseAmount,
      };
    });
  };

  const handleSelectCustomer = (option: SearchableSheetOption) => {
    const customer = customerMap.get(option.value);
    const paymentTermDays = customer?.paymentTermDays ?? 0;
    setValues((prev) => ({
      ...prev,
      customerId: option.value,
      tripIds: prev.customerId === option.value ? prev.tripIds : [],
      vatRate: customer?.defaultVatRate ?? prev.vatRate,
      withholdMode: customer?.defaultWithholdMode ?? prev.withholdMode,
      dueDate:
        paymentTermDays > 0
          ? addDays(prev.invoiceDate, paymentTermDays)
          : prev.dueDate,
    }));
    setValidationError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);

    if (values.invoiceNo.trim().length === 0) {
      setValidationError('Fatura numarası zorunludur.');
      return;
    }
    if (!values.invoiceDate) {
      setValidationError('Fatura tarihi zorunludur.');
      return;
    }
    if (!values.customerId) {
      setValidationError('Müşteri seçimi zorunludur.');
      return;
    }
    if (values.baseAmount === null || values.baseAmount < 0) {
      setValidationError('Geçerli bir matrah tutarı girin.');
      return;
    }

    try {
      let saved: InvoiceRecord;

      if (isEditing && invoice) {
        const updatePayload: UpdateInvoiceDto = {
          invoiceNo: values.invoiceNo.trim(),
          invoiceDate: values.invoiceDate,
          dueDate: values.dueDate || null,
          customerId: values.customerId,
          tripIds: values.tripIds,
          baseAmount: values.baseAmount,
          vatRate: values.vatRate,
          withholdMode: values.withholdMode,
          paymentStatus: values.paymentStatus,
          notes: values.notes.trim() || null,
        };
        saved = await updateInvoice.mutateAsync({
          id: invoice.id,
          data: updatePayload,
        });
      } else {
        const createPayload: CreateInvoiceDto = {
          invoiceNo: values.invoiceNo.trim(),
          invoiceDate: values.invoiceDate,
          dueDate: values.dueDate || null,
          customerId: values.customerId,
          tripIds: values.tripIds,
          baseAmount: values.baseAmount,
          vatRate: values.vatRate,
          withholdMode: values.withholdMode,
          paymentStatus: values.paymentStatus,
          notes: values.notes.trim() || null,
        };
        saved = await createInvoice.mutateAsync(createPayload);
      }

      onSuccess?.(saved);
      onOpenChange(false);
    } catch {
      // Mutation error is surfaced through StickyCalculationBar.
    }
  };

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const isSubmitting = createInvoice.isPending || updateInvoice.isPending;
  const mutationError =
    createInvoice.error?.message ?? updateInvoice.error?.message ?? null;
  const formError = validationError ?? mutationError;

  const customerLabel =
    selectedCustomer?.name ?? invoice?.customerName ?? 'Müşteri seçin';

  return createPortal(
    <>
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
          className="relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white md:max-h-[90vh] md:max-w-2xl md:rounded-xl"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 md:px-6">
            <div className="min-w-0">
              <h2
                id={titleId}
                className="truncate text-base font-semibold tracking-tight text-slate-900"
              >
                {isEditing
                  ? `Fatura Düzenle · ${invoice?.invoiceNo}`
                  : 'Yeni Fatura'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Tamamlanmış faturasız sefer seçerek müşteri ve tutarları
                otomatik doldurabilirsiniz.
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

          <form
            id={formId}
            onSubmit={handleSubmit}
            noValidate
            className="flex flex-1 flex-col overflow-hidden"
          >
            <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 md:px-6">
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label
                      htmlFor={tripQuickSearchId}
                      className="block text-xs font-semibold uppercase tracking-wider text-slate-600"
                    >
                      Tamamlanmış Sefer Bağla
                    </label>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Sefer numarası veya son 6 hane ile arayın.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActivePicker('trip')}
                    aria-haspopup="dialog"
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                  >
                    <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                    Tüm Seferler ({uninvoicedTrips.length})
                  </button>
                </div>

                <div className="relative flex items-center">
                  <Search
                    className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id={tripQuickSearchId}
                    type="search"
                    value={tripQuickQuery}
                    onChange={(event) => setTripQuickQuery(event.target.value)}
                    placeholder="Sefer no veya son 6 hane (örn. 000142)..."
                    autoComplete="off"
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                {tripQuickQuery.trim().length > 0 && (
                  <div className="overflow-hidden rounded-md border border-slate-200 bg-white">
                    {uninvoicedTripsQuery.isLoading ? (
                      <p className="px-3 py-3 text-xs text-slate-500">
                        Seferler yükleniyor...
                      </p>
                    ) : quickMatchingTrips.length === 0 ? (
                      <p className="px-3 py-3 text-xs text-slate-500">
                        &ldquo;{tripQuickQuery.trim()}&rdquo; ile eşleşen
                        faturasız tamamlanmış sefer bulunamadı.
                      </p>
                    ) : (
                      <ul className="divide-y divide-slate-100">
                        {quickMatchingTrips.map((trip) => {
                          const customerName =
                            trip.customerName ??
                            customerMap.get(trip.customerId)?.name ??
                            '—';
                          return (
                            <li key={trip.id}>
                              <button
                                type="button"
                                onClick={() => applySelectedTrip(trip)}
                                className="flex min-h-[48px] w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors duration-150 hover:bg-slate-50"
                              >
                                <div className="min-w-0">
                                  <p className="font-mono text-xs font-semibold text-slate-900">
                                    {trip.tripNo}
                                  </p>
                                  <p className="truncate text-xs text-slate-500">
                                    {customerName} · {trip.origin} →{' '}
                                    {trip.destination}
                                  </p>
                                </div>
                                <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-800">
                                  {formatTry(getTripBaseAmount(trip))}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}

                {values.tripIds.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {values.tripIds.map((tripId) => {
                      const matched = selectedTrips.find(
                        (item) => item.id === tripId,
                      );
                      return (
                        <span
                          key={tripId}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                        >
                          <span className="font-mono">
                            {matched ? matched.tripNo : tripId.slice(-6)}
                          </span>
                          {matched && (
                            <span className="text-slate-500 tabular-nums">
                              ({formatTry(getTripBaseAmount(matched))})
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveTrip(tripId)}
                            aria-label="Sefer bağlantısını kaldır"
                            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={invoiceNoId}
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Fatura No
                    <span className="ml-0.5 text-red-600" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id={invoiceNoId}
                    type="text"
                    required
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="Örn. AAR2026000001"
                    value={values.invoiceNo}
                    onChange={(event) =>
                      setValues((prev) => ({
                        ...prev,
                        invoiceNo: event.target.value.toUpperCase(),
                      }))
                    }
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-base uppercase text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div>
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">
                    Müşteri
                    <span className="ml-0.5 text-red-600" aria-hidden="true">
                      *
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActivePicker('customer')}
                    aria-haspopup="dialog"
                    className={clsx(
                      'flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border border-slate-300 bg-white px-3 text-left text-sm transition-colors duration-150 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                      values.customerId ? 'text-slate-900' : 'text-slate-400',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Building2
                        className="h-4 w-4 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                      <span className="truncate">{customerLabel}</span>
                    </span>
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={invoiceDateId}
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Fatura Tarihi
                    <span className="ml-0.5 text-red-600" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id={invoiceDateId}
                    type="date"
                    required
                    value={values.invoiceDate}
                    onChange={(event) =>
                      setValues((prev) => ({
                        ...prev,
                        invoiceDate: event.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor={dueDateId}
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Vade Tarihi
                  </label>
                  <input
                    id={dueDateId}
                    type="date"
                    value={values.dueDate}
                    onChange={(event) =>
                      setValues((prev) => ({
                        ...prev,
                        dueDate: event.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>
              </div>

              <div className="space-y-4 rounded-lg border border-slate-200 p-3.5">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Tutar & Vergi
                </span>

                <TurkishNumberInput
                  label="Matrah (KDV Hariç Tutar)"
                  value={values.baseAmount}
                  onChange={(next) =>
                    setValues((prev) => ({ ...prev, baseAmount: next }))
                  }
                  prefix="₺"
                  decimals={2}
                  min={0}
                  required
                  placeholder="0,00"
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <fieldset>
                    <legend className="mb-1.5 block text-sm font-medium text-slate-700">
                      KDV Oranı
                    </legend>
                    <div className="grid grid-cols-4 gap-1.5">
                      {VAT_RATES.map((rate) => {
                        const isSelected = values.vatRate === rate;
                        return (
                          <button
                            key={rate}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() =>
                              setValues((prev) => ({ ...prev, vatRate: rate }))
                            }
                            className={clsx(
                              'min-h-[44px] rounded-md border text-sm font-medium tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                              isSelected
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                            )}
                          >
                            %{rate}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <fieldset>
                    <legend className="mb-1.5 block text-sm font-medium text-slate-700">
                      Tevkifat Modu
                    </legend>
                    <div className="grid grid-cols-3 gap-1.5">
                      {WITHHOLD_MODES.map((mode) => {
                        const isSelected = values.withholdMode === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() =>
                              setValues((prev) => ({
                                ...prev,
                                withholdMode: mode,
                              }))
                            }
                            className={clsx(
                              'min-h-[44px] rounded-md border px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                              isSelected
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                            )}
                          >
                            {WITHHOLD_MODE_LABELS[mode]}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                </div>
              </div>

              <fieldset>
                <legend className="mb-1.5 block text-sm font-medium text-slate-700">
                  Ödeme Durumu
                </legend>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                  {INVOICE_PAYMENT_STATUSES.map((statusOption) => {
                    const isSelected = values.paymentStatus === statusOption;
                    return (
                      <button
                        key={statusOption}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          setValues((prev) => ({
                            ...prev,
                            paymentStatus: statusOption,
                          }))
                        }
                        className={clsx(
                          'min-h-[44px] rounded-md border px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                          isSelected
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                        )}
                      >
                        {INVOICE_PAYMENT_STATUS_LABELS[statusOption]}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div>
                <label
                  htmlFor={notesInputId}
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Notlar
                </label>
                <textarea
                  id={notesInputId}
                  rows={2}
                  placeholder="Fatura açıklaması veya ödeme notu..."
                  value={values.notes}
                  onChange={(event) =>
                    setValues((prev) => ({ ...prev, notes: event.target.value }))
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                />
              </div>
            </div>

            <StickyCalculationBar
              baseAmount={calculation.baseAmount}
              vatAmount={calculation.vatAmount}
              vatRate={values.vatRate}
              withholdAmount={calculation.withholdAmount}
              withholdRate={calculation.withholdRate}
              netCollectible={calculation.netCollectible}
              formId={formId}
              submitType="submit"
              submitLabel={isEditing ? 'Faturayı Güncelle' : 'Faturayı Kaydet'}
              isSubmitting={isSubmitting}
              error={formError}
              className="mx-0 rounded-none border-x-0 border-b-0 md:rounded-none"
            />
          </form>
        </div>
      </div>

      <SearchableBottomSheet
        open={activePicker === 'customer'}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setActivePicker(null);
        }}
        title="Müşteri Seç"
        description="Faturanın düzenleneceği cari hesabı seçin."
        options={customerOptions}
        selectedValue={values.customerId}
        onSelect={handleSelectCustomer}
        searchPlaceholder="Müşteri adı veya vergi no ara..."
        isLoading={customersQuery.isLoading}
        error={customersQuery.error?.message ?? null}
        onRetry={() => {
          void customersQuery.refetch();
        }}
      />

      <SearchableBottomSheet
        open={activePicker === 'trip'}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setActivePicker(null);
        }}
        title="Tamamlanmış Sefer Seç"
        description="Faturasız tamamlanmış seferleri sefer no veya son 6 hane ile arayın."
        options={tripOptions}
        selectedValue={values.tripIds[0] ?? null}
        onSelect={(option) => {
          const trip = tripMap.get(option.value);
          if (trip) {
            applySelectedTrip(trip);
          }
        }}
        filterFn={(option, normalizedQuery) => {
          const trip = tripMap.get(option.value);
          return trip ? matchesTripQuery(trip, normalizedQuery) : false;
        }}
        searchPlaceholder="Sefer no, son 6 hane, plaka veya müşteri ara..."
        emptyText="Faturasız tamamlanmış sefer bulunamadı"
        isLoading={uninvoicedTripsQuery.isLoading}
        error={uninvoicedTripsQuery.error?.message ?? null}
        onRetry={() => {
          void uninvoicedTripsQuery.refetch();
        }}
      />
    </>,
    document.body,
  );
}

export default InvoiceFormSheet;
