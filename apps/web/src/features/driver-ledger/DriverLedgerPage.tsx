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
  CalendarClock,
  CheckCircle2,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Truck,
  User,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  calculateDriverBalance,
  DRIVER_LEDGER_TYPE_LABELS,
  DRIVER_LEDGER_TYPES,
  DriverLedgerType,
  isDriverEarningType,
  type CreateDriverLedgerDto,
  type UpdateDriverLedgerDto,
} from '@aar/shared-domain';
import {
  useCreateDriverLedgerEntry,
  useDeleteDriverLedgerEntry,
  useDriverLedger,
  useRunAutoSalaryAccrual,
  useUpdateDriverLedgerEntry,
  type AutoSalaryAccrualResult,
  type DriverLedgerFilters,
  type DriverLedgerRecord,
} from '../../hooks/use-driver-ledger';
import { useDrivers, useVehicles } from '../../hooks/use-fleet';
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

type CreateLedgerExtendedPayload = CreateDriverLedgerDto & {
  period?: string | null;
  note?: string | null;
};

type UpdateLedgerExtendedPayload = UpdateDriverLedgerDto & {
  period?: string | null;
  note?: string | null;
};

const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const AUTO_LOCK_TOOLTIP =
  'Otomatik oluşturulan maaş tahakkuku düzenlenemez veya silinemez.';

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

function currentPeriodString(): string {
  return new Date().toISOString().slice(0, 7);
}

function getDriverName(
  driver: { fullName?: string; name?: string } | null | undefined,
): string {
  if (!driver) {
    return '';
  }
  return driver.fullName ?? driver.name ?? '';
}

interface LedgerFormState {
  driverId: string | null;
  entryDate: string;
  type: DriverLedgerType;
  amount: number | null;
  vehicleId: string | null;
  period: string;
  description: string;
}

function createEmptyLedgerForm(defaultDriverId: string | null): LedgerFormState {
  return {
    driverId: defaultDriverId,
    entryDate: todayIsoDate(),
    type: DriverLedgerType.ADVANCE,
    amount: null,
    vehicleId: null,
    period: currentPeriodString(),
    description: '',
  };
}

function recordToFormState(record: DriverLedgerRecord): LedgerFormState {
  return {
    driverId: record.driverId,
    entryDate: toDateInputValue(record.entryDate) || todayIsoDate(),
    type: record.type,
    amount: record.amount,
    vehicleId: record.vehicleId ?? record.vehicle?.id ?? null,
    period: record.period ?? '',
    description: record.description ?? record.note ?? '',
  };
}

export function DriverLedgerPage() {
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<DriverLedgerType | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [driverFilterSheetOpen, setDriverFilterSheetOpen] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<DriverLedgerRecord | null>(null);
  const [form, setForm] = useState<LedgerFormState>(() =>
    createEmptyLedgerForm(null),
  );
  const [formError, setFormError] = useState<string | null>(null);

  const [formDriverSheetOpen, setFormDriverSheetOpen] = useState(false);
  const [formVehicleSheetOpen, setFormVehicleSheetOpen] = useState(false);

  const [deletingEntry, setDeletingEntry] = useState<DriverLedgerRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [accrualModalOpen, setAccrualModalOpen] = useState(false);
  const [accrualPeriod, setAccrualPeriod] = useState(currentPeriodString);
  const [accrualError, setAccrualError] = useState<string | null>(null);
  const [accrualResult, setAccrualResult] = useState<AutoSalaryAccrualResult | null>(null);

  const drawerTitleId = useId();
  const accrualTitleId = useId();
  const deleteTitleId = useId();

  const filters = useMemo<DriverLedgerFilters>(
    () => ({
      driverId: selectedDriverId || undefined,
      type: typeFilter || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    }),
    [dateFrom, dateTo, selectedDriverId, typeFilter],
  );

  const ledgerQuery = useDriverLedger(filters);
  const driversQuery = useDrivers();
  const vehiclesQuery = useVehicles();

  const createEntry = useCreateDriverLedgerEntry();
  const updateEntry = useUpdateDriverLedgerEntry();
  const deleteEntry = useDeleteDriverLedgerEntry();
  const runAutoAccrual = useRunAutoSalaryAccrual();

  const items = ledgerQuery.data?.items ?? [];
  const drivers = driversQuery.data ?? [];
  const vehicles = vehiclesQuery.data ?? [];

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

  const driverById = useMemo(() => {
    const map = new Map<string, (typeof drivers)[number]>();
    for (const driver of drivers) {
      map.set(driver.id, driver);
    }
    return map;
  }, [drivers]);

  const vehicleById = useMemo(() => {
    const map = new Map<string, (typeof vehicles)[number]>();
    for (const vehicle of vehicles) {
      map.set(vehicle.id, vehicle);
    }
    return map;
  }, [vehicles]);

  const summary = useMemo(() => {
    let earnings = 0;
    let outflows = 0;
    for (const item of items) {
      if (isDriverEarningType(item.type)) {
        earnings += item.amount;
      } else {
        outflows += item.amount;
      }
    }
    const computedBalance = calculateDriverBalance(items);
    return {
      totalEarnings: ledgerQuery.data?.totalEarnings ?? earnings,
      totalOutflows: ledgerQuery.data?.totalOutflows ?? outflows,
      balance: ledgerQuery.data?.balance ?? computedBalance,
    };
  }, [
    items,
    ledgerQuery.data?.balance,
    ledgerQuery.data?.totalEarnings,
    ledgerQuery.data?.totalOutflows,
  ]);

  const driverOptions = useMemo<SearchableSheetOption[]>(
    () =>
      drivers.map((driver) => ({
        value: driver.id,
        label: getDriverName(driver),
        subtitle: driver.phone ?? undefined,
        badge: driver.currentVehicle?.plate ?? undefined,
        meta:
          driver.currentSalary ?? driver.monthlySalary
            ? formatCurrency(driver.currentSalary ?? driver.monthlySalary)
            : undefined,
      })),
    [drivers],
  );

  const vehicleOptions = useMemo<SearchableSheetOption[]>(
    () =>
      vehicles.map((vehicle) => ({
        value: vehicle.id,
        label: vehicle.plate,
        subtitle: [vehicle.brand, vehicle.model].filter(Boolean).join(' ') || undefined,
      })),
    [vehicles],
  );

  const openCreateDrawer = () => {
    setEditingEntry(null);
    setForm(createEmptyLedgerForm(selectedDriverId));
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (record: DriverLedgerRecord) => {
    if (record.isAutoGenerated) {
      return;
    }
    setEditingEntry(record);
    setForm(recordToFormState(record));
    setFormError(null);
    setDrawerOpen(true);
  };

  const submitForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!form.driverId) {
      setFormError('Şoför seçimi zorunludur.');
      return;
    }
    if (!form.entryDate) {
      setFormError('Hareket tarihi zorunludur.');
      return;
    }
    if (form.amount === null || form.amount <= 0) {
      setFormError('Tutar sıfırdan büyük olmalıdır.');
      return;
    }

    const isManualSalaryAccrual = form.type === DriverLedgerType.SALARY_ACCRUAL;
    const trimmedPeriod = form.period.trim();

    if (isManualSalaryAccrual) {
      if (!trimmedPeriod || !PERIOD_PATTERN.test(trimmedPeriod)) {
        setFormError('Manuel maaş tahakkuku için YYYY-AA biçiminde dönem zorunludur (ör. 2026-12).');
        return;
      }
    }

    try {
      const noteValue = form.description.trim() || null;
      if (editingEntry) {
        const payload: UpdateLedgerExtendedPayload = {
          driverId: form.driverId,
          entryDate: form.entryDate,
          type: form.type,
          amount: form.amount,
          vehicleId: form.vehicleId,
          period: isManualSalaryAccrual ? trimmedPeriod : null,
          description: noteValue,
          note: noteValue,
        };
        await updateEntry.mutateAsync({ id: editingEntry.id, payload });
      } else {
        const payload: CreateLedgerExtendedPayload = {
          driverId: form.driverId,
          entryDate: form.entryDate,
          type: form.type,
          amount: form.amount,
          vehicleId: form.vehicleId,
          period: isManualSalaryAccrual ? trimmedPeriod : null,
          description: noteValue,
          note: noteValue,
        };
        await createEntry.mutateAsync(payload);
      }
      setDrawerOpen(false);
    } catch (error: unknown) {
      setFormError(
        error instanceof Error ? error.message : 'Cari hareket kaydedilirken hata oluştu.',
      );
    }
  };

  const confirmDelete = async () => {
    if (!deletingEntry || deletingEntry.isAutoGenerated) {
      return;
    }
    setDeleteError(null);
    try {
      await deleteEntry.mutateAsync(deletingEntry.id);
      setDeletingEntry(null);
    } catch (error: unknown) {
      setDeleteError(
        error instanceof Error ? error.message : 'Hareket silinirken hata oluştu.',
      );
    }
  };

  const submitAutoAccrual = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccrualError(null);
    setAccrualResult(null);

    const trimmed = accrualPeriod.trim();
    if (!PERIOD_PATTERN.test(trimmed)) {
      setAccrualError('Dönem YYYY-AA biçiminde olmalıdır (ör. 2026-12).');
      return;
    }

    try {
      const result = await runAutoAccrual.mutateAsync({
        period: trimmed,
        driverId: selectedDriverId ?? undefined,
      });
      setAccrualResult(result);
    } catch (error: unknown) {
      setAccrualError(
        error instanceof Error ? error.message : 'Otomatik maaş tahakkuku çalıştırılamadı.',
      );
    }
  };

  const columns = useMemo<AdaptiveColumn<DriverLedgerRecord>[]>(
    () => [
      {
        key: 'entryDate',
        header: 'Tarih',
        sortValue: (item) => item.entryDate,
        render: (item) => (
          <span className="tabular-nums text-slate-700">{formatDate(item.entryDate)}</span>
        ),
      },
      {
        key: 'driver',
        header: 'Şoför',
        isSecondary: true,
        sortValue: (item) =>
          getDriverName(item.driver) || getDriverName(driverById.get(item.driverId)),
        render: (item) => (
          <span className="font-medium text-slate-900">
            {getDriverName(item.driver) || getDriverName(driverById.get(item.driverId)) || '—'}
          </span>
        ),
      },
      {
        key: 'type',
        header: 'Hareket Tipi',
        isPrimary: true,
        sortValue: (item) => DRIVER_LEDGER_TYPE_LABELS[item.type] ?? item.type,
        render: (item) => {
          const earning = isDriverEarningType(item.type);
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={clsx(
                  'inline-flex rounded border px-2 py-0.5 text-xs font-medium',
                  earning
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-amber-200 bg-amber-50 text-amber-800',
                )}
              >
                {DRIVER_LEDGER_TYPE_LABELS[item.type]}
              </span>
              {item.period && (
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                  {item.period}
                </span>
              )}
              {item.isAutoGenerated && (
                <span
                  title={AUTO_LOCK_TOOLTIP}
                  aria-label={AUTO_LOCK_TOOLTIP}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
                >
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  Otomatik
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: 'vehicle',
        header: 'Plaka',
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
          return plate ? (
            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs font-medium text-slate-800">
              {plate}
            </span>
          ) : (
            <span className="text-slate-400">—</span>
          );
        },
      },
      {
        key: 'note',
        header: 'Açıklama',
        sortValue: (item) => item.description ?? item.note ?? '',
        render: (item) => {
          const text = item.description ?? item.note;
          return text ? (
            <span className="block max-w-[220px] truncate text-slate-600" title={text}>
              {text}
            </span>
          ) : (
            <span className="text-slate-400">—</span>
          );
        },
      },
      {
        key: 'amount',
        header: 'Tutar',
        align: 'right',
        sortValue: (item) =>
          isDriverEarningType(item.type) ? item.amount : -item.amount,
        render: (item) => {
          const earning = isDriverEarningType(item.type);
          return (
            <span
              className={clsx(
                'font-semibold tabular-nums',
                earning ? 'text-emerald-700' : 'text-red-700',
              )}
            >
              {earning ? '+' : '-'}
              {formatCurrency(item.amount)}
            </span>
          );
        },
      },
    ],
    [driverById, vehicleById],
  );

  const rowActions = useMemo<AdaptiveRowAction<DriverLedgerRecord>[]>(
    () => [
      {
        id: 'locked-indicator',
        label: AUTO_LOCK_TOOLTIP,
        icon: <Lock className="h-4 w-4 text-slate-400" aria-hidden="true" />,
        hidden: (item) => !item.isAutoGenerated,
        disabled: () => true,
        onClick: () => undefined,
      },
      {
        id: 'edit',
        label: 'Düzenle',
        icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
        hidden: (item) => Boolean(item.isAutoGenerated),
        onClick: openEditDrawer,
      },
      {
        id: 'delete',
        label: 'Sil',
        icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
        variant: 'danger',
        hidden: (item) => Boolean(item.isAutoGenerated),
        onClick: (item) => {
          setDeleteError(null);
          setDeletingEntry(item);
        },
      },
    ],
    [],
  );

  const activeDriver = selectedDriverId ? driverById.get(selectedDriverId) : undefined;
  const formDriver = form.driverId ? driverById.get(form.driverId) : undefined;
  const formVehicle = form.vehicleId ? vehicleById.get(form.vehicleId) : undefined;
  const isManualSalaryAccrual = form.type === DriverLedgerType.SALARY_ACCRUAL;
  const isSaving = createEntry.isPending || updateEntry.isPending;

  return (
    <section className="space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Şoför Cari Hesapları
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Maaş tahakkukları, sefer primleri, avanslar ve ödemeleri şoför bazında takip edin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setAccrualError(null);
              setAccrualResult(null);
              setAccrualModalOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <CalendarClock className="h-4 w-4 text-slate-600" aria-hidden="true" />
            Otomatik Tahakkuk
          </button>

          <button
            type="button"
            onClick={openCreateDrawer}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Yeni Hareket
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-12">
        <div className="sm:col-span-4">
          <button
            type="button"
            onClick={() => setDriverFilterSheetOpen(true)}
            className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 text-sm transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <span className="flex items-center gap-2 truncate">
              <User className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <span
                className={clsx(
                  activeDriver ? 'font-semibold text-slate-900' : 'text-slate-600',
                )}
              >
                {activeDriver ? getDriverName(activeDriver) : 'Tüm Şoförler'}
              </span>
            </span>
            <span className="text-xs font-medium text-slate-500">Değiştir</span>
          </button>
        </div>

        <div className="sm:col-span-3">
          <label htmlFor="ledger-type-filter" className="sr-only">
            Hareket tipi filtresi
          </label>
          <select
            id="ledger-type-filter"
            value={typeFilter}
            onChange={(event) =>
              setTypeFilter(event.target.value as DriverLedgerType | '')
            }
            className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          >
            <option value="">Tüm Hareket Tipleri</option>
            {DRIVER_LEDGER_TYPES.map((type) => (
              <option key={type} value={type}>
                {DRIVER_LEDGER_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="ledger-date-from" className="sr-only">
            Başlangıç tarihi
          </label>
          <input
            id="ledger-date-from"
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            aria-label="Başlangıç tarihi"
            className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="ledger-date-to" className="sr-only">
            Bitiş tarihi
          </label>
          <input
            id="ledger-date-to"
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            aria-label="Bitiş tarihi"
            className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>

        <div className="sm:col-span-1">
          <button
            type="button"
            disabled={!selectedDriverId && !typeFilter && !dateFrom && !dateTo}
            onClick={() => {
              setSelectedDriverId(null);
              setTypeFilter('');
              setDateFrom('');
              setDateTo('');
            }}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40"
          >
            Sıfırla
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Toplam Hak Ediş
          </p>
          <p className="mt-1 text-lg font-semibold tracking-tight tabular-nums text-emerald-700">
            +{formatCurrency(summary.totalEarnings)}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            Maaş tahakkuku, sefer primi ve harcırah
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Toplam Ödeme / Kesinti
          </p>
          <p className="mt-1 text-lg font-semibold tracking-tight tabular-nums text-red-700">
            -{formatCurrency(summary.totalOutflows)}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            Avans, maaş ödemesi ve kesintiler
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            {activeDriver ? `${getDriverName(activeDriver)} — Net Bakiye` : 'Genel Net Bakiye'}
          </p>
          <p
            className={clsx(
              'mt-1 text-lg font-bold tracking-tight tabular-nums',
              summary.balance > 0
                ? 'text-slate-900'
                : summary.balance < 0
                  ? 'text-amber-700'
                  : 'text-slate-600',
            )}
          >
            {formatCurrency(summary.balance)}
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            {summary.balance > 0
              ? 'Şoföre ödenecek alacak bakiyesi'
              : summary.balance < 0
                ? 'Şoför avans / borç bakiyesi'
                : 'Hesap kapalı'}
          </p>
        </div>
      </div>

      <AdaptiveDataView
        data={items}
        columns={columns}
        keyExtractor={(item) => item.id}
        actions={rowActions}
        isLoading={ledgerQuery.isLoading}
        error={ledgerQuery.error?.message ?? null}
        onRetry={() => void ledgerQuery.refetch()}
        defaultSortKey="entryDate"
        defaultSortDirection="desc"
        caption="Şoför cari hareket listesi"
        emptyTitle="Cari hareket bulunamadı"
        emptyDescription="Seçili şoför veya filtreler için kayıtlı hareket yok."
        emptyAction={
          <button
            type="button"
            onClick={openCreateDrawer}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Yeni Hareket Ekle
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
              className="relative z-10 flex max-h-[90dvh] w-full flex-col rounded-t-2xl border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:h-full md:max-h-none md:max-w-lg md:rounded-none md:border-l md:border-t-0 md:pb-0"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div>
                  <h2
                    id={drawerTitleId}
                    className="text-base font-semibold tracking-tight text-slate-900"
                  >
                    {editingEntry ? 'Cari Hareketi Düzenle' : 'Yeni Şoför Cari Hareketi'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Hak ediş veya ödeme kaydı oluşturun.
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

              <form onSubmit={submitForm} className="flex flex-1 flex-col overflow-hidden">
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

                  <div>
                    <span className="mb-1.5 block text-sm font-medium text-slate-700">
                      Şoför <span className="text-red-600">*</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setFormDriverSheetOpen(true)}
                      className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 text-left text-sm transition-colors duration-150 hover:bg-slate-50"
                    >
                      <span
                        className={clsx(
                          formDriver ? 'font-medium text-slate-900' : 'text-slate-400',
                        )}
                      >
                        {formDriver ? getDriverName(formDriver) : 'Şoför seçin'}
                      </span>
                      <span className="text-xs text-slate-500">Seç</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="ledger-entry-date"
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                      >
                        Tarih <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="ledger-entry-date"
                        type="date"
                        required
                        value={form.entryDate}
                        onChange={(event) =>
                          setForm((prev) => ({ ...prev, entryDate: event.target.value }))
                        }
                        className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="ledger-type"
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                      >
                        Hareket Tipi <span className="text-red-600">*</span>
                      </label>
                      <select
                        id="ledger-type"
                        value={form.type}
                        onChange={(event) => {
                          const nextType = event.target.value as DriverLedgerType;
                          setForm((prev) => ({
                            ...prev,
                            type: nextType,
                            period:
                              nextType === DriverLedgerType.SALARY_ACCRUAL && !prev.period
                                ? currentPeriodString()
                                : prev.period,
                          }));
                        }}
                        className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      >
                        {DRIVER_LEDGER_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {DRIVER_LEDGER_TYPE_LABELS[type]} (
                            {isDriverEarningType(type) ? '+' : '-'})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {isManualSalaryAccrual && (
                    <div>
                      <label
                        htmlFor="ledger-period"
                        className="mb-1.5 block text-sm font-medium text-slate-700"
                      >
                        Maaş Dönemi (YYYY-AA) <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="ledger-period"
                        type="text"
                        required
                        inputMode="numeric"
                        pattern="\d{4}-(0[1-9]|1[0-2])"
                        value={form.period}
                        onChange={(event) =>
                          setForm((prev) => ({ ...prev, period: event.target.value }))
                        }
                        placeholder="2026-12"
                        className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                      <p className="mt-1 text-xs text-slate-500">
                        Manuel maaş tahakkukunda dönem bilgisi (ör. 2026-12) zorunludur.
                      </p>
                    </div>
                  )}

                  <TurkishNumberInput
                    id="ledger-amount"
                    label="Tutar"
                    value={form.amount}
                    onChange={(value) => setForm((prev) => ({ ...prev, amount: value }))}
                    suffix="TL"
                    required
                    placeholder="5.000,00"
                  />

                  <div>
                    <span className="mb-1.5 block text-sm font-medium text-slate-700">
                      İlgili Araç (Opsiyonel)
                    </span>
                    <button
                      type="button"
                      onClick={() => setFormVehicleSheetOpen(true)}
                      className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 text-left text-sm transition-colors duration-150 hover:bg-slate-50"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Truck className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                        <span
                          className={clsx(
                            formVehicle ? 'font-mono font-medium text-slate-900' : 'text-slate-400',
                          )}
                        >
                          {formVehicle ? formVehicle.plate : 'Araç seç (opsiyonel)'}
                        </span>
                      </span>
                      <span className="text-xs text-slate-500">Seç</span>
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="ledger-description"
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      Açıklama
                    </label>
                    <textarea
                      id="ledger-description"
                      rows={3}
                      value={form.description}
                      onChange={(event) =>
                        setForm((prev) => ({ ...prev, description: event.target.value }))
                      }
                      placeholder="Haftalık yol avansı veya sefer prim açıklaması..."
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3">
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    {editingEntry ? 'Güncelle' : 'Kaydet'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {accrualModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div
              className="fixed inset-0 bg-slate-950/45"
              aria-hidden="true"
              onClick={runAutoAccrual.isPending ? undefined : () => setAccrualModalOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={accrualTitleId}
              className="relative z-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2
                    id={accrualTitleId}
                    className="text-base font-semibold tracking-tight text-slate-900"
                  >
                    Otomatik Maaş Tahakkuku
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {activeDriver
                      ? `${getDriverName(activeDriver)} için seçili dönem maaş tahakkukunu çalıştırır.`
                      : 'Tüm aktif şoförler için seçili dönem maaş tahakkukunu çalıştırır.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAccrualModalOpen(false)}
                  aria-label="Kapat"
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={submitAutoAccrual} className="mt-4 space-y-4">
                {accrualError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{accrualError}</span>
                  </div>
                )}

                {accrualResult && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {accrualResult.createdCount} tahakkuk oluşturuldu
                      {accrualResult.skippedCount !== undefined
                        ? `, ${accrualResult.skippedCount} kayıt zaten mevcut olduğu için atlandı.`
                        : '.'}
                    </span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auto-accrual-period"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Dönem (YYYY-AA) <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="auto-accrual-period"
                    type="text"
                    required
                    pattern="\d{4}-(0[1-9]|1[0-2])"
                    value={accrualPeriod}
                    onChange={(event) => setAccrualPeriod(event.target.value)}
                    placeholder="2026-12"
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-base text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={runAutoAccrual.isPending}
                    onClick={() => setAccrualModalOpen(false)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Kapat
                  </button>
                  <button
                    type="submit"
                    disabled={runAutoAccrual.isPending}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {runAutoAccrual.isPending && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    Çalıştır
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {deletingEntry &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div
              className="fixed inset-0 bg-slate-950/45"
              aria-hidden="true"
              onClick={deleteEntry.isPending ? undefined : () => setDeletingEntry(null)}
            />
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby={deleteTitleId}
              className="relative z-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-5"
            >
              <h2
                id={deleteTitleId}
                className="text-base font-semibold tracking-tight text-slate-900"
              >
                Cari Hareketi Sil
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                {formatDate(deletingEntry.entryDate)} tarihli{' '}
                <span className="font-medium text-slate-900">
                  {DRIVER_LEDGER_TYPE_LABELS[deletingEntry.type]}
                </span>{' '}
                ({formatCurrency(deletingEntry.amount)}) kaydını silmek istediğinize emin misiniz?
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
                  disabled={deleteEntry.isPending}
                  onClick={() => setDeletingEntry(null)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  disabled={deleteEntry.isPending}
                  onClick={() => void confirmDelete()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {deleteEntry.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  Sil
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      <SearchableBottomSheet
        open={driverFilterSheetOpen}
        onOpenChange={setDriverFilterSheetOpen}
        title="Şoför Seç"
        description="Cari bakiyesini incelemek istediğiniz şoförü seçin."
        options={driverOptions}
        selectedValue={selectedDriverId}
        onSelect={(option) => setSelectedDriverId(option.value)}
        allowClear
        onClear={() => setSelectedDriverId(null)}
        clearLabel="Tüm Şoförleri Göster"
        searchPlaceholder="Şoför adı veya plaka ara..."
        isLoading={driversQuery.isLoading}
        error={driversQuery.error?.message ?? null}
        onRetry={() => void driversQuery.refetch()}
      />

      <SearchableBottomSheet
        open={formDriverSheetOpen}
        onOpenChange={setFormDriverSheetOpen}
        title="Şoför Seç"
        options={driverOptions}
        selectedValue={form.driverId}
        onSelect={(option) => setForm((prev) => ({ ...prev, driverId: option.value }))}
        searchPlaceholder="Şoför adı ara..."
        isLoading={driversQuery.isLoading}
        error={driversQuery.error?.message ?? null}
        onRetry={() => void driversQuery.refetch()}
      />

      <SearchableBottomSheet
        open={formVehicleSheetOpen}
        onOpenChange={setFormVehicleSheetOpen}
        title="Araç Seç"
        options={vehicleOptions}
        selectedValue={form.vehicleId}
        onSelect={(option) => setForm((prev) => ({ ...prev, vehicleId: option.value }))}
        allowClear
        onClear={() => setForm((prev) => ({ ...prev, vehicleId: null }))}
        clearLabel="Araç Seçimini Temizle"
        searchPlaceholder="Plaka ara..."
        isLoading={vehiclesQuery.isLoading}
        error={vehiclesQuery.error?.message ?? null}
        onRetry={() => void vehiclesQuery.refetch()}
      />
    </section>
  );
}

export default DriverLedgerPage;
