import {
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Loader2,
  Navigation,
  Pencil,
  Plus,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  calculateExpenseNet,
  CUSTOMER_TYPE_LABELS,
  CustomerType,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_DOC_TYPE_LABELS,
  EXPENSE_DOC_TYPES,
  EXPENSE_PAYMENT_METHOD_LABELS,
  EXPENSE_TYPE_LABELS,
  EXPENSE_TYPES,
  ExpenseCategory,
  ExpenseDocType,
  ExpensePaymentMethod,
  ExpensePaymentStatus,
  ExpenseType,
} from '@aar/shared-domain';
import {
  useCreateExpense,
  useDeleteExpense,
  useExpenses,
  useMarkExpensePaid,
  useUpdateExpense,
  type CreateExpensePayload,
  type ExpenseFilters,
  type ExpenseRecord,
  type UpdateExpensePayload,
} from '../../hooks/use-expenses';
import { useCustomers } from '../../hooks/use-customers';
import { useDrivers, useVehicles } from '../../hooks/use-fleet';
import { useTrips } from '../../hooks/use-trips';
import {
  AdaptiveDataView,
  type AdaptiveColumn,
  type AdaptiveRowAction,
} from '../../components/responsive/AdaptiveDataView';
import {
  SearchableBottomSheet,
  type SearchableSheetOption,
} from '../../components/responsive/SearchableBottomSheet';
import { TurkishNumberInput } from '../../components/responsive/TurkishNumberInput';

const DOC_TYPE_BADGE_CLASSES: Record<ExpenseDocType, string> = {
  INVOICED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  UNINVOICED: 'border-amber-200 bg-amber-50 text-amber-800',
  UNSPECIFIED: 'border-slate-200 bg-slate-100 text-slate-600',
};

const EXPENSE_TYPE_BADGE_CLASSES: Record<ExpenseType, string> = {
  VEHICLE: 'border-slate-200 bg-slate-100 text-slate-800',
  TRIP: 'border-sky-200 bg-sky-50 text-sky-800',
  GENERAL: 'border-stone-200 bg-stone-100 text-stone-700',
};

const ORDERED_PAYMENT_METHODS: readonly ExpensePaymentMethod[] = [
  ExpensePaymentMethod.KREDI_KARTI,
  ExpensePaymentMethod.HAVALE_EFT,
  ExpensePaymentMethod.NAKIT,
  ExpensePaymentMethod.CARI_MAHSUP,
];

const PAID_METHOD_BADGE_LABELS: Record<ExpensePaymentMethod, string> = {
  KREDI_KARTI: 'Ödendi - Kredi Kartı',
  NAKIT: 'Ödendi - Nakit',
  HAVALE_EFT: 'Ödendi - Havale',
  CARI_MAHSUP: 'Ödendi - Cari Mahsup',
};

const CARI_TYPE_SORT_RANK: Record<CustomerType, number> = {
  TEDARIKCI: 0,
  MUSTERI_TEDARIKCI: 1,
  MUSTERI: 2,
};

function getPaymentBadgeLabel(record: ExpenseRecord): string {
  if (record.paymentStatus === ExpensePaymentStatus.ODENMEDI) {
    return 'Ödenmedi / Açık Hesap';
  }
  if (record.paymentMethod) {
    return PAID_METHOD_BADGE_LABELS[record.paymentMethod];
  }
  return 'Ödendi';
}

function formatCurrency(value: number | null | undefined): string {
  const safe = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

function formatDate(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

function toDateInputValue(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  return parsed.toISOString().slice(0, 10);
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

interface ExpenseFormState {
  expenseDate: string;
  type: ExpenseType;
  category: ExpenseCategory;
  docType: ExpenseDocType;
  tripId: string | null;
  vehicleId: string | null;
  platePreview: string;
  driverId: string | null;
  amount: number | null;
  vatAmount: number | null;
  documentNo: string;
  vendorName: string;
  cariId: string | null;
  paymentStatus: ExpensePaymentStatus;
  paymentMethod: ExpensePaymentMethod;
  paidAt: string;
  autoCreateSupplier: boolean;
  description: string;
}

function createEmptyExpenseForm(): ExpenseFormState {
  return {
    expenseDate: todayIsoDate(),
    type: ExpenseType.VEHICLE,
    category: ExpenseCategory.FUEL,
    docType: ExpenseDocType.INVOICED,
    tripId: null,
    vehicleId: null,
    platePreview: '',
    driverId: null,
    amount: null,
    vatAmount: 0,
    documentNo: '',
    vendorName: '',
    cariId: null,
    paymentStatus: ExpensePaymentStatus.ODENDI,
    paymentMethod: ExpensePaymentMethod.KREDI_KARTI,
    paidAt: '',
    autoCreateSupplier: false,
    description: '',
  };
}

function expenseToFormState(record: ExpenseRecord): ExpenseFormState {
  return {
    expenseDate: toDateInputValue(record.expenseDate) || todayIsoDate(),
    type: record.type,
    category: record.category,
    docType: record.docType,
    tripId: record.tripId ?? record.trip?.id ?? null,
    vehicleId: record.vehicleId ?? record.vehicle?.id ?? null,
    platePreview: record.vehicle?.plate ?? record.plateRef ?? '',
    driverId: record.driverId ?? record.driver?.id ?? null,
    amount: record.amount,
    vatAmount: record.vatAmount ?? 0,
    documentNo: record.documentNo ?? record.invoiceNo ?? '',
    vendorName: record.vendorName ?? record.firmName ?? record.cari?.name ?? '',
    cariId: record.cariId ?? record.cari?.id ?? null,
    paymentStatus: record.paymentStatus ?? ExpensePaymentStatus.ODENDI,
    paymentMethod: record.paymentMethod ?? ExpensePaymentMethod.KREDI_KARTI,
    paidAt: toDateInputValue(record.paidAt),
    autoCreateSupplier: false,
    description: record.description ?? '',
  };
}

export function ExpensesPage() {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<ExpenseType | ''>('');
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | ''>('');
  const [docTypeFilter, setDocTypeFilter] = useState<ExpenseDocType | ''>('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<ExpensePaymentStatus | ''>('');
  const [vehicleFilterId, setVehicleFilterId] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [vehicleFilterSheetOpen, setVehicleFilterSheetOpen] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [form, setForm] = useState<ExpenseFormState>(createEmptyExpenseForm);
  const [formError, setFormError] = useState<string | null>(null);

  const [tripSheetOpen, setTripSheetOpen] = useState(false);
  const [vehicleSheetOpen, setVehicleSheetOpen] = useState(false);
  const [driverSheetOpen, setDriverSheetOpen] = useState(false);
  const [cariSheetOpen, setCariSheetOpen] = useState(false);

  const [markPaidExpense, setMarkPaidExpense] = useState<ExpenseRecord | null>(null);
  const [markPaidMethod, setMarkPaidMethod] = useState<ExpensePaymentMethod>(
    ExpensePaymentMethod.KREDI_KARTI,
  );
  const [markPaidDate, setMarkPaidDate] = useState<string>(todayIsoDate);
  const [markPaidNote, setMarkPaidNote] = useState('');
  const [markPaidError, setMarkPaidError] = useState<string | null>(null);

  const [deletingExpense, setDeletingExpense] = useState<ExpenseRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const drawerTitleId = useId();
  const markPaidDialogTitleId = useId();
  const deleteDialogTitleId = useId();

  const filters = useMemo<ExpenseFilters>(
    () => ({
      search: search.trim() || undefined,
      type: typeFilter || undefined,
      category: categoryFilter || undefined,
      docType: docTypeFilter || undefined,
      paymentStatus: paymentStatusFilter || undefined,
      vehicleId: vehicleFilterId || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    }),
    [
      categoryFilter,
      dateFrom,
      dateTo,
      docTypeFilter,
      paymentStatusFilter,
      search,
      typeFilter,
      vehicleFilterId,
    ],
  );

  const expensesQuery = useExpenses(filters);
  const vehiclesQuery = useVehicles();
  const tripsQuery = useTrips();
  const driversQuery = useDrivers();
  const customersQuery = useCustomers();

  const createExpense = useCreateExpense();
  const updateExpense = useUpdateExpense();
  const deleteExpense = useDeleteExpense();
  const markExpensePaid = useMarkExpensePaid();

  const items = expensesQuery.data?.items ?? [];
  const vehicles = vehiclesQuery.data ?? [];
  const trips = tripsQuery.data ?? [];
  const drivers = driversQuery.data ?? [];
  const customers = customersQuery.data ?? [];

  useEffect(() => {
    if (!drawerOpen) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (!markPaidExpense) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !markExpensePaid.isPending) {
        setMarkPaidExpense(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [markExpensePaid.isPending, markPaidExpense]);

  const vehicleById = useMemo(() => {
    const map = new Map<string, (typeof vehicles)[number]>();
    for (const v of vehicles) {
      map.set(v.id, v);
    }
    return map;
  }, [vehicles]);

  const tripById = useMemo(() => {
    const map = new Map<string, (typeof trips)[number]>();
    for (const t of trips) {
      map.set(t.id, t);
    }
    return map;
  }, [trips]);

  const driverById = useMemo(() => {
    const map = new Map<string, (typeof drivers)[number]>();
    for (const d of drivers) {
      map.set(d.id, d);
    }
    return map;
  }, [drivers]);

  const customerById = useMemo(() => {
    const map = new Map<string, (typeof customers)[number]>();
    for (const c of customers) {
      map.set(c.id, c);
    }
    return map;
  }, [customers]);

  const totals = useMemo(() => {
    let gross = 0;
    let vat = 0;
    let net = 0;
    for (const item of items) {
      gross += item.amount;
      const effectiveVat = item.docType === ExpenseDocType.INVOICED ? item.vatAmount : 0;
      vat += effectiveVat;
      net +=
        item.netAmount ??
        calculateExpenseNet({
          docType: item.docType,
          amount: item.amount,
          vatAmount: item.vatAmount,
        });
    }
    return {
      gross: expensesQuery.data?.totalAmount ?? gross,
      vat: expensesQuery.data?.totalVatAmount ?? vat,
      net: expensesQuery.data?.totalNetAmount ?? net,
    };
  }, [
    expensesQuery.data?.totalAmount,
    expensesQuery.data?.totalNetAmount,
    expensesQuery.data?.totalVatAmount,
    items,
  ]);

  const liveNetAmount = useMemo(
    () =>
      calculateExpenseNet({
        docType: form.docType,
        amount: form.amount ?? 0,
        vatAmount: form.docType === ExpenseDocType.INVOICED ? (form.vatAmount ?? 0) : 0,
      }),
    [form.amount, form.docType, form.vatAmount],
  );

  const liveDeductibleVat = useMemo(() => {
    if (form.docType !== ExpenseDocType.INVOICED) {
      return 0;
    }
    const gross = form.amount ?? 0;
    return Math.max(0, Math.round((gross - liveNetAmount) * 100) / 100);
  }, [form.amount, form.docType, liveNetAmount]);

  const vehicleOptions = useMemo<SearchableSheetOption[]>(
    () =>
      vehicles.map((vehicle) => ({
        value: vehicle.id,
        label: vehicle.plate,
        subtitle: [vehicle.brand, vehicle.model].filter(Boolean).join(' ') || undefined,
        keywords: [vehicle.trailerPlate ?? ''],
      })),
    [vehicles],
  );

  const tripOptions = useMemo<SearchableSheetOption[]>(
    () =>
      trips.map((trip) => {
        const plate =
          trip.plateSnapshot ??
          (trip.vehicleId ? vehicleById.get(trip.vehicleId)?.plate : undefined);
        return {
          value: trip.id,
          label: `${trip.tripNo} — ${trip.origin} → ${trip.destination}`,
          subtitle: [formatDate(trip.tripDate), trip.customerName].filter(Boolean).join(' · '),
          badge: plate || undefined,
          keywords: [trip.tripNo, trip.origin, trip.destination, plate ?? ''],
        };
      }),
    [trips, vehicleById],
  );

  const driverOptions = useMemo<SearchableSheetOption[]>(
    () =>
      drivers.map((driver) => ({
        value: driver.id,
        label: driver.fullName ?? driver.name ?? '',
        subtitle: driver.phone ?? undefined,
      })),
    [drivers],
  );

  const customerOptions = useMemo<SearchableSheetOption[]>(() => {
    const sorted = [...customers].sort((a, b) => {
      const rankA = a.cariType ? CARI_TYPE_SORT_RANK[a.cariType] : 3;
      const rankB = b.cariType ? CARI_TYPE_SORT_RANK[b.cariType] : 3;
      if (rankA !== rankB) {
        return rankA - rankB;
      }
      return a.name.localeCompare(b.name, 'tr-TR');
    });

    return sorted.map((customer) => {
      const cariType = customer.cariType;
      const typeLabel = cariType ? CUSTOMER_TYPE_LABELS[cariType] : undefined;
      const subtitleParts = [
        customer.taxNumber ? `VKN: ${customer.taxNumber}` : null,
        customer.phone || null,
      ].filter(Boolean);
      return {
        value: customer.id,
        label: customer.name,
        subtitle: subtitleParts.length > 0 ? subtitleParts.join(' · ') : undefined,
        badge: typeLabel,
        keywords: [
          customer.name,
          typeLabel ?? '',
          customer.taxNumber ?? '',
          customer.phone ?? '',
        ],
      };
    });
  }, [customers]);

  const handleSelectCari = (cariId: string) => {
    const matched = customerById.get(cariId);
    setForm((prev) => ({
      ...prev,
      cariId,
      vendorName: matched?.name ?? prev.vendorName,
      autoCreateSupplier: false,
    }));
  };

  const handleSelectTrip = (tripId: string) => {
    const trip = tripById.get(tripId);
    if (!trip) {
      setForm((prev) => ({ ...prev, tripId }));
      return;
    }
    const matchedVehicle = trip.vehicleId ? vehicleById.get(trip.vehicleId) : undefined;
    const autoPlate = trip.plateSnapshot ?? matchedVehicle?.plate ?? '';
    setForm((prev) => ({
      ...prev,
      tripId: trip.id,
      vehicleId: trip.vehicleId ?? prev.vehicleId,
      platePreview: autoPlate || prev.platePreview,
      driverId: trip.driverId ?? prev.driverId,
      type: ExpenseType.TRIP,
    }));
  };

  const applyVatFromRate = (vatRatePercent: number) => {
    const gross = form.amount;
    if (!gross || gross <= 0) {
      return;
    }
    const computedVat =
      Math.round((gross - gross / (1 + vatRatePercent / 100)) * 100) / 100;
    setForm((prev) => ({ ...prev, vatAmount: computedVat }));
  };

  const openCreateModal = () => {
    setEditingExpense(null);
    setForm(createEmptyExpenseForm());
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditModal = (record: ExpenseRecord) => {
    setEditingExpense(record);
    setForm(expenseToFormState(record));
    setFormError(null);
    setDrawerOpen(true);
  };

  const submitForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!form.expenseDate) {
      setFormError('İşlem tarihi zorunludur.');
      return;
    }
    if (form.amount === null || form.amount <= 0) {
      setFormError('Tutar sıfırdan büyük olmalıdır.');
      return;
    }
    const effectiveVat = form.docType === ExpenseDocType.INVOICED ? (form.vatAmount ?? 0) : 0;
    if (effectiveVat < 0) {
      setFormError('KDV tutarı negatif olamaz.');
      return;
    }
    if (effectiveVat > form.amount) {
      setFormError('KDV tutarı brüt tutardan büyük olamaz.');
      return;
    }

    const trimmedVendor = form.vendorName.trim();
    if (form.paymentStatus === ExpensePaymentStatus.ODENMEDI) {
      if (!form.cariId && !form.autoCreateSupplier) {
        setFormError(
          'Ödenmedi (Açık Hesap) kaydı için bir Cari / Tedarikçi seçmeli veya otomatik tedarikçi oluşturma seçeneğini işaretlemelisiniz.',
        );
        return;
      }
      if (!form.cariId && form.autoCreateSupplier && !trimmedVendor) {
        setFormError(
          'Otomatik tedarikçi carisi oluşturmak için Firma / İstasyon adı zorunludur.',
        );
        return;
      }
    }

    const isPaid = form.paymentStatus === ExpensePaymentStatus.ODENDI;
    const shouldAutoCreateSupplier =
      form.paymentStatus === ExpensePaymentStatus.ODENMEDI &&
      !form.cariId &&
      form.autoCreateSupplier;

    try {
      if (editingExpense) {
        const payload: UpdateExpensePayload = {
          expenseDate: form.expenseDate,
          type: form.type,
          category: form.category,
          docType: form.docType,
          vehicleId: form.vehicleId,
          tripId: form.tripId,
          driverId: form.driverId,
          amount: form.amount,
          vatAmount: effectiveVat,
          documentNo: form.documentNo.trim() || null,
          vendorName: trimmedVendor || null,
          firmName: trimmedVendor || null,
          cariId: form.cariId,
          paymentStatus: form.paymentStatus,
          paymentMethod: isPaid ? form.paymentMethod : null,
          paidAt: isPaid ? form.paidAt || null : null,
          autoCreateSupplier: shouldAutoCreateSupplier,
          description: form.description.trim() || null,
        };
        await updateExpense.mutateAsync({ id: editingExpense.id, payload });
      } else {
        const payload: CreateExpensePayload = {
          expenseDate: form.expenseDate,
          type: form.type,
          category: form.category,
          docType: form.docType,
          vehicleId: form.vehicleId,
          tripId: form.tripId,
          driverId: form.driverId,
          amount: form.amount,
          vatAmount: effectiveVat,
          documentNo: form.documentNo.trim() || null,
          vendorName: trimmedVendor || null,
          firmName: trimmedVendor || null,
          cariId: form.cariId,
          paymentStatus: form.paymentStatus,
          paymentMethod: isPaid ? form.paymentMethod : null,
          paidAt: isPaid ? form.paidAt || null : null,
          autoCreateSupplier: shouldAutoCreateSupplier,
          description: form.description.trim() || null,
        };
        await createExpense.mutateAsync(payload);
      }
      setDrawerOpen(false);
    } catch (error: unknown) {
      setFormError(
        error instanceof Error ? error.message : 'Kayıt kaydedilirken hata oluştu.',
      );
    }
  };

  const openMarkPaidDialog = (record: ExpenseRecord) => {
    setMarkPaidExpense(record);
    setMarkPaidMethod(ExpensePaymentMethod.KREDI_KARTI);
    setMarkPaidDate(todayIsoDate());
    setMarkPaidNote('');
    setMarkPaidError(null);
  };

  const submitMarkPaid = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!markPaidExpense) {
      return;
    }
    setMarkPaidError(null);
    try {
      await markExpensePaid.mutateAsync({
        id: markPaidExpense.id,
        paymentMethod: markPaidMethod,
        paidAt: markPaidDate || null,
        note: markPaidNote.trim() || null,
      });
      setMarkPaidExpense(null);
    } catch (error: unknown) {
      setMarkPaidError(
        error instanceof Error ? error.message : 'Ödeme durumu güncellenirken hata oluştu.',
      );
    }
  };

  const confirmDelete = async () => {
    if (!deletingExpense) {
      return;
    }
    setDeleteError(null);
    try {
      await deleteExpense.mutateAsync(deletingExpense.id);
      setDeletingExpense(null);
    } catch (error: unknown) {
      setDeleteError(
        error instanceof Error ? error.message : 'Kayıt silinirken hata oluştu.',
      );
    }
  };

  const columns = useMemo<AdaptiveColumn<ExpenseRecord>[]>(
    () => [
      {
        key: 'date',
        header: 'Tarih',
        sortValue: (item) => item.expenseDate,
        render: (item) => (
          <span className="tabular-nums text-slate-700">{formatDate(item.expenseDate)}</span>
        ),
      },
      {
        key: 'category',
        header: 'Kategori / Tür',
        isPrimary: true,
        sortValue: (item) => EXPENSE_CATEGORY_LABELS[item.category] ?? item.category,
        render: (item) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-900">
              {EXPENSE_CATEGORY_LABELS[item.category] ?? item.category}
            </span>
            <span
              className={clsx(
                'inline-flex rounded border px-1.5 py-0.5 text-[11px] font-medium',
                EXPENSE_TYPE_BADGE_CLASSES[item.type],
              )}
            >
              {EXPENSE_TYPE_LABELS[item.type]}
            </span>
          </div>
        ),
      },
      {
        key: 'docType',
        header: 'Belge Tipi',
        sortValue: (item) => EXPENSE_DOC_TYPE_LABELS[item.docType] ?? item.docType,
        render: (item) => (
          <span
            className={clsx(
              'inline-flex rounded border px-2 py-0.5 text-xs font-medium',
              DOC_TYPE_BADGE_CLASSES[item.docType],
            )}
          >
            {EXPENSE_DOC_TYPE_LABELS[item.docType]}
          </span>
        ),
      },
      {
        key: 'vehicleTrip',
        header: 'Plaka / Sefer',
        isSecondary: true,
        sortValue: (item) =>
          item.vehicle?.plate ??
          item.plateRef ??
          (item.vehicleId ? vehicleById.get(item.vehicleId)?.plate : '') ??
          '',
        render: (item) => {
          const plate =
            item.vehicle?.plate ??
            item.plateRef ??
            (item.vehicleId ? vehicleById.get(item.vehicleId)?.plate : undefined);
          const tripNo =
            item.trip?.tripNo ??
            (item.tripId ? tripById.get(item.tripId)?.tripNo : undefined);
          return (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {plate && (
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono font-medium text-slate-800">
                  {plate}
                </span>
              )}
              {tripNo && (
                <span className="font-mono text-slate-500">{tripNo}</span>
              )}
              {!plate && !tripNo && <span className="text-slate-400">—</span>}
            </div>
          );
        },
      },
      {
        key: 'vendor',
        header: 'Firma / Belge No',
        sortValue: (item) => item.cari?.name ?? item.vendorName ?? item.firmName ?? '',
        render: (item) => {
          const vendor = item.vendorName ?? item.firmName ?? item.cari?.name;
          const docNo = item.documentNo ?? item.invoiceNo;
          const cariName = item.cari?.name;
          if (!vendor && !docNo) {
            return <span className="text-slate-400">—</span>;
          }
          return (
            <div className="max-w-[220px]">
              <div className="truncate">
                <span className="text-slate-800">{vendor || '—'}</span>
                {docNo && (
                  <span className="ml-1.5 font-mono text-xs text-slate-500">#{docNo}</span>
                )}
              </div>
              {cariName && (
                <span className="mt-0.5 inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                  Cari: {cariName}
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: 'paymentStatus',
        header: 'Ödeme',
        sortValue: (item) => getPaymentBadgeLabel(item),
        render: (item) => {
          const isUnpaid = item.paymentStatus === ExpensePaymentStatus.ODENMEDI;
          return (
            <div className="flex flex-col items-start gap-0.5">
              <span
                className={clsx(
                  'inline-flex rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
                  isUnpaid
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700',
                )}
              >
                {getPaymentBadgeLabel(item)}
              </span>
              {!isUnpaid && item.paidAt && (
                <span className="text-[11px] tabular-nums text-slate-400">
                  {formatDate(item.paidAt)}
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: 'amount',
        header: 'Brüt',
        align: 'right',
        sortValue: (item) => item.amount,
        render: (item) => (
          <span className="tabular-nums text-slate-600">{formatCurrency(item.amount)}</span>
        ),
      },
      {
        key: 'netAmount',
        header: 'Net Tutar',
        align: 'right',
        sortValue: (item) =>
          item.netAmount ??
          calculateExpenseNet({
            docType: item.docType,
            amount: item.amount,
            vatAmount: item.vatAmount,
          }),
        render: (item) => {
          const net =
            item.netAmount ??
            calculateExpenseNet({
              docType: item.docType,
              amount: item.amount,
              vatAmount: item.vatAmount,
            });
          return (
            <div className="text-right">
              <span className="font-semibold tabular-nums text-slate-900">
                {formatCurrency(net)}
              </span>
              {item.docType === ExpenseDocType.INVOICED && item.vatAmount > 0 && (
                <span className="block text-[11px] tabular-nums text-slate-400">
                  KDV: {formatCurrency(item.vatAmount)}
                </span>
              )}
            </div>
          );
        },
      },
    ],
    [tripById, vehicleById],
  );

  const rowActions = useMemo<AdaptiveRowAction<ExpenseRecord>[]>(
    () => [
      {
        id: 'mark-paid',
        label: 'Ödendi İşaretle',
        icon: <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />,
        hidden: (item) => item.paymentStatus !== ExpensePaymentStatus.ODENMEDI,
        onClick: openMarkPaidDialog,
      },
      {
        id: 'edit',
        label: 'Düzenle',
        icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
        onClick: openEditModal,
      },
      {
        id: 'delete',
        label: 'Sil',
        icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
        variant: 'danger',
        onClick: (item) => {
          setDeleteError(null);
          setDeletingExpense(item);
        },
      },
    ],
    [],
  );

  const hasActiveFilters = Boolean(
    search ||
      typeFilter ||
      categoryFilter ||
      docTypeFilter ||
      paymentStatusFilter ||
      vehicleFilterId ||
      dateFrom ||
      dateTo,
  );

  const selectedTrip = form.tripId ? tripById.get(form.tripId) : undefined;
  const selectedVehicle = form.vehicleId ? vehicleById.get(form.vehicleId) : undefined;
  const selectedDriver = form.driverId ? driverById.get(form.driverId) : undefined;
  const selectedCari = form.cariId ? customerById.get(form.cariId) : undefined;
  const selectedCariName =
    selectedCari?.name ?? (form.cariId ? editingExpense?.cari?.name : undefined);
  const selectedCariType =
    selectedCari?.cariType ?? (form.cariId ? editingExpense?.cari?.cariType : undefined);
  const filterVehicle = vehicleFilterId ? vehicleById.get(vehicleFilterId) : undefined;
  const isSaving = createExpense.isPending || updateExpense.isPending;

  return (
    <section className="space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Gelir &amp; Gider Kayıtları
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Araç, sefer ve genel masrafları belge tipi ve net maliyetleriyle izleyin.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Yeni Kayıt
        </button>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Brüt Toplam
          </p>
          <p className="mt-1 text-lg font-semibold tracking-tight tabular-nums text-slate-900">
            {formatCurrency(totals.gross)}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">{items.length} kayıt</p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            İndirilebilir KDV
          </p>
          <p className="mt-1 text-lg font-semibold tracking-tight tabular-nums text-emerald-700">
            {formatCurrency(totals.vat)}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">Yalnızca faturalı belgeler</p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Net Maliyet
          </p>
          <p className="mt-1 text-lg font-semibold tracking-tight tabular-nums text-slate-900">
            {formatCurrency(totals.net)}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">KDV hariç net gider</p>
        </div>
      </div>

      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative lg:col-span-3">
            <label htmlFor="expense-search" className="sr-only">
              Kayıt ara
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="expense-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Firma, belge no veya açıklama ara..."
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="expense-type-filter" className="sr-only">
              Gider türü
            </label>
            <select
              id="expense-type-filter"
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value as ExpenseType | '')}
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              <option value="">Tüm Türler</option>
              {EXPENSE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {EXPENSE_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="expense-category-filter" className="sr-only">
              Kategori
            </label>
            <select
              id="expense-category-filter"
              value={categoryFilter}
              onChange={(event) =>
                setCategoryFilter(event.target.value as ExpenseCategory | '')
              }
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              <option value="">Tüm Kategoriler</option>
              {EXPENSE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {EXPENSE_CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="expense-doctype-filter" className="sr-only">
              Belge tipi
            </label>
            <select
              id="expense-doctype-filter"
              value={docTypeFilter}
              onChange={(event) =>
                setDocTypeFilter(event.target.value as ExpenseDocType | '')
              }
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              <option value="">Tüm Belge Tipleri</option>
              {EXPENSE_DOC_TYPES.map((docType) => (
                <option key={docType} value={docType}>
                  {EXPENSE_DOC_TYPE_LABELS[docType]}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="expense-payment-status-filter" className="sr-only">
              Ödeme durumu
            </label>
            <select
              id="expense-payment-status-filter"
              value={paymentStatusFilter}
              onChange={(event) =>
                setPaymentStatusFilter(event.target.value as ExpensePaymentStatus | '')
              }
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              <option value="">Tüm Ödeme Durumları</option>
              <option value={ExpensePaymentStatus.ODENDI}>Ödenenler</option>
              <option value={ExpensePaymentStatus.ODENMEDI}>Ödenmeyenler / Borçlar</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <button
              type="button"
              onClick={() => setVehicleFilterSheetOpen(true)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 text-sm transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              <span className="flex items-center gap-2 truncate">
                <Truck className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                <span
                  className={clsx(
                    filterVehicle ? 'font-mono font-medium text-slate-900' : 'text-slate-500',
                  )}
                >
                  {filterVehicle ? filterVehicle.plate : 'Tüm Araçlar'}
                </span>
              </span>
              <span className="text-xs text-slate-400">Seç</span>
            </button>
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="expense-date-from" className="sr-only">
              Başlangıç tarihi
            </label>
            <input
              id="expense-date-from"
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              aria-label="Başlangıç tarihi"
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="expense-date-to" className="sr-only">
              Bitiş tarihi
            </label>
            <input
              id="expense-date-to"
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              aria-label="Bitiş tarihi"
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div className="sm:col-span-2">
            <button
              type="button"
              disabled={!hasActiveFilters}
              onClick={() => {
                setSearch('');
                setTypeFilter('');
                setCategoryFilter('');
                setDocTypeFilter('');
                setPaymentStatusFilter('');
                setVehicleFilterId(null);
                setDateFrom('');
                setDateTo('');
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40"
            >
              Temizle
            </button>
          </div>
        </div>
      </div>

      <AdaptiveDataView
        data={items}
        columns={columns}
        keyExtractor={(item) => item.id}
        actions={rowActions}
        isLoading={expensesQuery.isLoading}
        error={expensesQuery.error?.message ?? null}
        onRetry={() => void expensesQuery.refetch()}
        defaultSortKey="date"
        defaultSortDirection="desc"
        caption="Gelir ve gider kayıt listesi"
        emptyTitle="Gider kaydı bulunamadı"
        emptyDescription="Seçili filtrelere uyan kayıt yok veya henüz masraf girilmedi."
        emptyAction={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Yeni Kayıt Ekle
          </button>
        }
      />

      {drawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-end md:items-stretch">
            <div
              className="fixed inset-0 bg-slate-950/45"
              aria-hidden="true"
              onClick={() => setDrawerOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={drawerTitleId}
              className="relative z-10 flex max-h-[92dvh] w-full flex-col rounded-t-2xl border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:h-full md:max-h-none md:max-w-xl md:rounded-none md:border-l md:border-t-0 md:pb-0"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div>
                  <h2
                    id={drawerTitleId}
                    className="text-base font-semibold tracking-tight text-slate-900"
                  >
                    {editingExpense ? 'Gider Kaydını Düzenle' : 'Yeni Gelir / Gider Kaydı'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Belge tipi faturalı seçildiğinde KDV düşülerek net maliyet hesaplanır.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Kapat"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              <form
                onSubmit={submitForm}
                className="flex flex-1 flex-col overflow-hidden"
              >
                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                  {formError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="expense-date"
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                      >
                        Tarih <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="expense-date"
                        type="date"
                        required
                        value={form.expenseDate}
                        onChange={(event) =>
                          setForm((prev) => ({ ...prev, expenseDate: event.target.value }))
                        }
                        className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="expense-type"
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                      >
                        Gider Türü <span className="text-red-600">*</span>
                      </label>
                      <select
                        id="expense-type"
                        value={form.type}
                        onChange={(event) =>
                          setForm((prev) => ({
                            ...prev,
                            type: event.target.value as ExpenseType,
                          }))
                        }
                        className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      >
                        {EXPENSE_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {EXPENSE_TYPE_LABELS[type]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="expense-category"
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      Kategori <span className="text-red-600">*</span>
                    </label>
                    <select
                      id="expense-category"
                      value={form.category}
                      onChange={(event) =>
                        setForm((prev) => ({
                          ...prev,
                          category: event.target.value as ExpenseCategory,
                        }))
                      }
                      className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    >
                      {EXPENSE_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {EXPENSE_CATEGORY_LABELS[category]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-sm font-medium text-slate-700">
                      Belge Tipi <span className="text-red-600">*</span>
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Belge tipi"
                      className="grid grid-cols-3 gap-2"
                    >
                      {EXPENSE_DOC_TYPES.map((docType) => {
                        const active = form.docType === docType;
                        return (
                          <button
                            key={docType}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                docType,
                                vatAmount:
                                  docType === ExpenseDocType.INVOICED ? prev.vatAmount : 0,
                              }))
                            }
                            className={clsx(
                              'min-h-[44px] rounded-md border px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                              active
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                            )}
                          >
                            {EXPENSE_DOC_TYPE_LABELS[docType]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-slate-700">
                        İlgili Sefer
                      </span>
                      <button
                        type="button"
                        onClick={() => setTripSheetOpen(true)}
                        className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 text-left text-sm transition-colors duration-150 hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Navigation className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                          <span
                            className={clsx(
                              selectedTrip ? 'font-mono font-medium text-slate-900' : 'text-slate-400',
                            )}
                          >
                            {selectedTrip ? selectedTrip.tripNo : 'Sefer seç (opsiyonel)'}
                          </span>
                        </span>
                        <span className="text-xs text-slate-500">Seç</span>
                      </button>
                      <p className="mt-1 text-xs text-slate-500">
                        Sefer seçildiğinde araç plakası otomatik doldurulur.
                      </p>
                    </div>

                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-slate-700">
                        Araç / Plaka
                      </span>
                      <button
                        type="button"
                        onClick={() => setVehicleSheetOpen(true)}
                        className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 text-left text-sm transition-colors duration-150 hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Truck className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                          <span
                            className={clsx(
                              selectedVehicle || form.platePreview
                                ? 'font-mono font-medium text-slate-900'
                                : 'text-slate-400',
                            )}
                          >
                            {selectedVehicle?.plate || form.platePreview || 'Araç seç (opsiyonel)'}
                          </span>
                        </span>
                        <span className="text-xs text-slate-500">Seç</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-sm font-medium text-slate-700">
                      İlgili Şoför (Opsiyonel)
                    </span>
                    <button
                      type="button"
                      onClick={() => setDriverSheetOpen(true)}
                      className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 text-left text-sm transition-colors duration-150 hover:bg-slate-50"
                    >
                      <span
                        className={clsx(
                          selectedDriver ? 'font-medium text-slate-900' : 'text-slate-400',
                        )}
                      >
                        {selectedDriver
                          ? selectedDriver.fullName ?? selectedDriver.name
                          : 'Şoför seç (opsiyonel)'}
                      </span>
                      <span className="text-xs text-slate-500">Seç</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <TurkishNumberInput
                      id="expense-amount"
                      label="Brüt Tutar"
                      value={form.amount}
                      onChange={(value) => setForm((prev) => ({ ...prev, amount: value }))}
                      suffix="TL"
                      required
                      placeholder="14.500,00"
                    />

                    <div>
                      <TurkishNumberInput
                        id="expense-vat"
                        label="KDV Tutarı"
                        value={form.docType === ExpenseDocType.INVOICED ? form.vatAmount : 0}
                        onChange={(value) =>
                          setForm((prev) => ({ ...prev, vatAmount: value ?? 0 }))
                        }
                        suffix="TL"
                        disabled={form.docType !== ExpenseDocType.INVOICED}
                        helperText={
                          form.docType !== ExpenseDocType.INVOICED
                            ? 'Yalnızca faturalı kayıtlarda KDV düşülür.'
                            : undefined
                        }
                        placeholder="2.416,67"
                      />
                      {form.docType === ExpenseDocType.INVOICED && (
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-500">İçinden KDV:</span>
                          {[1, 10, 20].map((rate) => (
                            <button
                              key={rate}
                              type="button"
                              onClick={() => applyVatFromRate(rate)}
                              className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-100"
                            >
                              %{rate}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    role="region"
                    aria-label="Net maliyet önizlemesi"
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3.5"
                  >
                    <dl className="grid grid-cols-3 gap-3">
                      <div>
                        <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                          Brüt Tutar
                        </dt>
                        <dd className="mt-0.5 text-sm font-medium tabular-nums text-slate-800">
                          {formatCurrency(form.amount ?? 0)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                          Düşülen KDV
                        </dt>
                        <dd className="mt-0.5 text-sm font-medium tabular-nums text-emerald-700">
                          {liveDeductibleVat > 0
                            ? `-${formatCurrency(liveDeductibleVat)}`
                            : formatCurrency(0)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                          Net Maliyet
                        </dt>
                        <dd
                          aria-live="polite"
                          className="mt-0.5 text-base font-bold tabular-nums text-slate-900"
                        >
                          {formatCurrency(liveNetAmount)}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-700">
                          Cari / Tedarikçi
                        </span>
                        {form.cariId && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                cariId: null,
                              }))
                            }
                            className="text-xs font-medium text-slate-500 transition-colors duration-150 hover:text-slate-900"
                          >
                            Bağlantıyı kaldır
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setCariSheetOpen(true)}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border border-slate-300 bg-white px-3 text-left text-sm transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Building2
                            className="h-4 w-4 shrink-0 text-slate-400"
                            aria-hidden="true"
                          />
                          <span
                            className={clsx(
                              'truncate',
                              selectedCariName
                                ? 'font-medium text-slate-900'
                                : 'text-slate-400',
                            )}
                          >
                            {selectedCariName ?? 'Cari / Tedarikçi seç (opsiyonel)'}
                          </span>
                          {selectedCariType && (
                            <span
                              className={clsx(
                                'shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-medium',
                                selectedCariType === CustomerType.MUSTERI
                                  ? 'border-slate-200 bg-slate-100 text-slate-600'
                                  : 'border-sky-200 bg-sky-50 text-sky-700',
                              )}
                            >
                              {CUSTOMER_TYPE_LABELS[selectedCariType]}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-xs text-slate-500">Seç</span>
                      </button>
                      <p className="mt-1 text-xs text-slate-500">
                        Tedarikçi ve Müşteri / Tedarikçi carileri üstte listelenir. Seçim
                        yapıldığında firma adı otomatik doldurulur.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="expense-vendor"
                          className="mb-1.5 block text-sm font-medium text-slate-700"
                        >
                          Firma / İstasyon
                        </label>
                        <input
                          id="expense-vendor"
                          type="text"
                          value={form.vendorName}
                          onChange={(event) =>
                            setForm((prev) => ({ ...prev, vendorName: event.target.value }))
                          }
                          placeholder="OPET Akaryakıt"
                          className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="expense-doc-no"
                          className="mb-1.5 block text-sm font-medium text-slate-700"
                        >
                          Belge / Fatura No
                        </label>
                        <input
                          id="expense-doc-no"
                          type="text"
                          value={form.documentNo}
                          onChange={(event) =>
                            setForm((prev) => ({ ...prev, documentNo: event.target.value }))
                          }
                          placeholder="GIB202600001482"
                          className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
                    <div>
                      <span className="mb-1.5 block text-sm font-medium text-slate-700">
                        Ödeme Bilgisi <span className="text-red-600">*</span>
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="Ödeme durumu"
                        className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={form.paymentStatus === ExpensePaymentStatus.ODENDI}
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              paymentStatus: ExpensePaymentStatus.ODENDI,
                              autoCreateSupplier: false,
                            }))
                          }
                          className={clsx(
                            'min-h-[44px] rounded-md border px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                            form.paymentStatus === ExpensePaymentStatus.ODENDI
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                          )}
                        >
                          Ödendi
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={form.paymentStatus === ExpensePaymentStatus.ODENMEDI}
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              paymentStatus: ExpensePaymentStatus.ODENMEDI,
                            }))
                          }
                          className={clsx(
                            'min-h-[44px] rounded-md border px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                            form.paymentStatus === ExpensePaymentStatus.ODENMEDI
                              ? 'border-rose-700 bg-rose-700 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                          )}
                        >
                          Ödenmedi (Açık Hesap / Veresiye)
                        </button>
                      </div>
                    </div>

                    {form.paymentStatus === ExpensePaymentStatus.ODENDI ? (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="expense-payment-method"
                            className="mb-1.5 block text-sm font-medium text-slate-700"
                          >
                            Ödeme Yöntemi <span className="text-red-600">*</span>
                          </label>
                          <select
                            id="expense-payment-method"
                            value={form.paymentMethod}
                            onChange={(event) =>
                              setForm((prev) => ({
                                ...prev,
                                paymentMethod: event.target.value as ExpensePaymentMethod,
                              }))
                            }
                            className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                          >
                            {ORDERED_PAYMENT_METHODS.map((method) => (
                              <option key={method} value={method}>
                                {EXPENSE_PAYMENT_METHOD_LABELS[method]}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="expense-paid-at"
                            className="mb-1.5 block text-sm font-medium text-slate-700"
                          >
                            Ödeme Tarihi (Opsiyonel)
                          </label>
                          <input
                            id="expense-paid-at"
                            type="date"
                            value={form.paidAt}
                            onChange={(event) =>
                              setForm((prev) => ({ ...prev, paidAt: event.target.value }))
                            }
                            className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                          />
                        </div>
                      </div>
                    ) : form.cariId ? (
                      <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                        Bu gider{' '}
                        <span className="font-semibold">
                          {selectedCari?.name ?? editingExpense?.cari?.name ?? 'seçili cari'}
                        </span>{' '}
                        hesabına borç (açık hesap) olarak işlenecektir.
                      </p>
                    ) : (
                      <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50/80 p-3">
                        <label
                          htmlFor="expense-auto-create-supplier"
                          className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-800"
                        >
                          <input
                            id="expense-auto-create-supplier"
                            type="checkbox"
                            checked={form.autoCreateSupplier}
                            onChange={(event) =>
                              setForm((prev) => ({
                                ...prev,
                                autoCreateSupplier: event.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                          />
                          <span className="font-medium leading-snug">
                            Bu firmayı Tedarikçi Carisi olarak otomatik oluştur ve borç kaydet
                          </span>
                        </label>
                        <p className="text-xs text-amber-900">
                          Ödenmemiş giderlerin sahipsiz kalmaması için yukarıdan mevcut bir
                          Cari / Tedarikçi seçin veya firma adını yazıp bu seçeneği işaretleyin.
                        </p>
                      </div>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="expense-description"
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      Açıklama
                    </label>
                    <textarea
                      id="expense-description"
                      rows={2}
                      value={form.description}
                      onChange={(event) =>
                        setForm((prev) => ({ ...prev, description: event.target.value }))
                      }
                      placeholder="Bolu geçişi mazot alımı..."
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3">
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 disabled:opacity-50"
                  >
                    {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    {editingExpense ? 'Güncelle' : 'Kaydet'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      <SearchableBottomSheet
        open={vehicleFilterSheetOpen}
        onOpenChange={setVehicleFilterSheetOpen}
        title="Araç Filtrele"
        options={vehicleOptions}
        selectedValue={vehicleFilterId}
        onSelect={(option) => setVehicleFilterId(option.value)}
        allowClear
        onClear={() => setVehicleFilterId(null)}
        clearLabel="Tüm Araçları Göster"
        searchPlaceholder="Plaka ara..."
        isLoading={vehiclesQuery.isLoading}
        error={vehiclesQuery.error?.message ?? null}
        onRetry={() => void vehiclesQuery.refetch()}
      />

      <SearchableBottomSheet
        open={tripSheetOpen}
        onOpenChange={setTripSheetOpen}
        title="Sefer Seç"
        description="Seçilen seferin plakası otomatik olarak forma aktarılır."
        options={tripOptions}
        selectedValue={form.tripId}
        onSelect={(option) => handleSelectTrip(option.value)}
        allowClear
        onClear={() => setForm((prev) => ({ ...prev, tripId: null }))}
        clearLabel="Sefer Bağlantısını Kaldır"
        searchPlaceholder="Sefer no, güzergâh veya plaka ara..."
        isLoading={tripsQuery.isLoading}
        error={tripsQuery.error?.message ?? null}
        onRetry={() => void tripsQuery.refetch()}
      />

      <SearchableBottomSheet
        open={vehicleSheetOpen}
        onOpenChange={setVehicleSheetOpen}
        title="Araç Seç"
        options={vehicleOptions}
        selectedValue={form.vehicleId}
        onSelect={(option) =>
          setForm((prev) => ({
            ...prev,
            vehicleId: option.value,
            platePreview: option.label,
          }))
        }
        allowClear
        onClear={() =>
          setForm((prev) => ({ ...prev, vehicleId: null, platePreview: '' }))
        }
        clearLabel="Araç Seçimini Temizle"
        searchPlaceholder="Plaka ara..."
        isLoading={vehiclesQuery.isLoading}
        error={vehiclesQuery.error?.message ?? null}
        onRetry={() => void vehiclesQuery.refetch()}
      />

      <SearchableBottomSheet
        open={driverSheetOpen}
        onOpenChange={setDriverSheetOpen}
        title="Şoför Seç"
        options={driverOptions}
        selectedValue={form.driverId}
        onSelect={(option) => setForm((prev) => ({ ...prev, driverId: option.value }))}
        allowClear
        onClear={() => setForm((prev) => ({ ...prev, driverId: null }))}
        clearLabel="Şoför Seçimini Temizle"
        searchPlaceholder="Şoför adı ara..."
        isLoading={driversQuery.isLoading}
        error={driversQuery.error?.message ?? null}
        onRetry={() => void driversQuery.refetch()}
      />

      <SearchableBottomSheet
        open={cariSheetOpen}
        onOpenChange={setCariSheetOpen}
        title="Cari / Tedarikçi Seç"
        description="Tedarikçi ve Müşteri / Tedarikçi hesapları öncelikli olarak listelenir."
        options={customerOptions}
        selectedValue={form.cariId}
        onSelect={(option) => handleSelectCari(option.value)}
        allowClear
        onClear={() => setForm((prev) => ({ ...prev, cariId: null }))}
        clearLabel="Cari Bağlantısını Kaldır"
        searchPlaceholder="Cari adı, VKN veya telefon ara..."
        isLoading={customersQuery.isLoading}
        error={customersQuery.error?.message ?? null}
        onRetry={() => void customersQuery.refetch()}
      />

      {markPaidExpense &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div
              className="fixed inset-0 bg-slate-950/45"
              aria-hidden="true"
              onClick={
                markExpensePaid.isPending ? undefined : () => setMarkPaidExpense(null)
              }
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={markPaidDialogTitleId}
              className="relative z-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id={markPaidDialogTitleId}
                    className="text-base font-semibold tracking-tight text-slate-900"
                  >
                    Ödendi İşaretle
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {formatDate(markPaidExpense.expenseDate)} ·{' '}
                    {EXPENSE_CATEGORY_LABELS[markPaidExpense.category]} ·{' '}
                    <span className="font-semibold tabular-nums text-slate-800">
                      {formatCurrency(markPaidExpense.amount)}
                    </span>
                  </p>
                  {(markPaidExpense.cari?.name ??
                    markPaidExpense.vendorName ??
                    markPaidExpense.firmName) && (
                    <p className="mt-0.5 text-xs text-slate-600">
                      {markPaidExpense.cari?.name ??
                        markPaidExpense.vendorName ??
                        markPaidExpense.firmName}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={markExpensePaid.isPending}
                  onClick={() => setMarkPaidExpense(null)}
                  aria-label="Kapat"
                  className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={submitMarkPaid} className="mt-4 space-y-4">
                {markPaidError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{markPaidError}</span>
                  </div>
                )}

                <div>
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">
                    Ödeme Yöntemi <span className="text-red-600">*</span>
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Ödeme yöntemi"
                    className="grid grid-cols-2 gap-2"
                  >
                    {ORDERED_PAYMENT_METHODS.map((method) => {
                      const active = markPaidMethod === method;
                      return (
                        <button
                          key={method}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setMarkPaidMethod(method)}
                          className={clsx(
                            'min-h-[44px] rounded-md border px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                            active
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                          )}
                        >
                          {EXPENSE_PAYMENT_METHOD_LABELS[method]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="mark-paid-date"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Ödeme Tarihi
                  </label>
                  <input
                    id="mark-paid-date"
                    type="date"
                    value={markPaidDate}
                    onChange={(event) => setMarkPaidDate(event.target.value)}
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mark-paid-note"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Not (Opsiyonel)
                  </label>
                  <input
                    id="mark-paid-note"
                    type="text"
                    value={markPaidNote}
                    onChange={(event) => setMarkPaidNote(event.target.value)}
                    placeholder="Örn. Havale dekont no"
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={markExpensePaid.isPending}
                    onClick={() => setMarkPaidExpense(null)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="submit"
                    disabled={markExpensePaid.isPending}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {markExpensePaid.isPending && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    Ödendi İşaretle
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {deletingExpense &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div
              className="fixed inset-0 bg-slate-950/45"
              aria-hidden="true"
              onClick={deleteExpense.isPending ? undefined : () => setDeletingExpense(null)}
            />
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby={deleteDialogTitleId}
              className="relative z-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-5"
            >
              <h2
                id={deleteDialogTitleId}
                className="text-base font-semibold tracking-tight text-slate-900"
              >
                Gider Kaydını Sil
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                {formatDate(deletingExpense.expenseDate)} tarihli{' '}
                <span className="font-medium text-slate-900">
                  {EXPENSE_CATEGORY_LABELS[deletingExpense.category]}
                </span>{' '}
                ({formatCurrency(deletingExpense.amount)}) kaydını silmek istediğinize emin
                misiniz?
              </p>

              {deleteError && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{deleteError}</span>
                </div>
              )}

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={deleteExpense.isPending}
                  onClick={() => setDeletingExpense(null)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  disabled={deleteExpense.isPending}
                  onClick={() => void confirmDelete()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {deleteExpense.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  Sil
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
}

export default ExpensesPage;
