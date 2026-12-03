import {
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  History,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  norm,
  plateKey,
  type CreateDriverDto,
  type CreateVehicleDto,
  type UpdateDriverDto,
  type UpdateVehicleDto,
} from '@aar/shared-domain';
import {
  useAddDriverSalaryHistory,
  useCreateDriver,
  useCreateVehicle,
  useDeleteDriver,
  useDeleteVehicle,
  useDrivers,
  useDriverSalaryHistory,
  useUpdateDriver,
  useUpdateVehicle,
  useVehicleHistory,
  useVehicles,
  type DriverRecord,
  type VehicleOwnershipType,
  type VehicleRecord,
} from '../../hooks/use-fleet';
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

type FleetTab = 'vehicles' | 'drivers';

type CreateVehicleExtendedPayload = CreateVehicleDto & {
  currentDriverId?: string | null;
  description?: string | null;
};

type UpdateVehicleExtendedPayload = UpdateVehicleDto & {
  currentDriverId?: string | null;
  description?: string | null;
};

type CreateDriverExtendedPayload = CreateDriverDto & {
  startDate?: string;
  endDate?: string | null;
  payDay?: number;
  firstAutoPeriod?: string | null;
};

type UpdateDriverExtendedPayload = UpdateDriverDto & {
  startDate?: string;
  endDate?: string | null;
  payDay?: number;
  firstAutoPeriod?: string | null;
};

const OWNERSHIP_LABELS: Record<VehicleOwnershipType, string> = {
  OWNED: 'Özmal',
  RENTED: 'Kiralık',
  SUBCONTRACTOR: 'Taşeron',
};

const OWNERSHIP_BADGE_CLASSES: Record<VehicleOwnershipType, string> = {
  OWNED: 'border-slate-200 bg-slate-100 text-slate-800',
  RENTED: 'border-amber-200 bg-amber-50 text-amber-800',
  SUBCONTRACTOR: 'border-sky-200 bg-sky-50 text-sky-800',
};

const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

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

function getDriverDisplayName(
  driver: { fullName?: string; name?: string } | null | undefined,
): string {
  if (!driver) {
    return '';
  }
  return driver.fullName ?? driver.name ?? '';
}

interface VehicleFormState {
  plate: string;
  trailerPlate: string;
  brand: string;
  model: string;
  modelYear: string;
  capacityKg: number | null;
  ownershipType: VehicleOwnershipType;
  currentDriverId: string | null;
  notes: string;
  isActive: boolean;
}

function createEmptyVehicleForm(): VehicleFormState {
  return {
    plate: '',
    trailerPlate: '',
    brand: '',
    model: '',
    modelYear: '',
    capacityKg: null,
    ownershipType: 'OWNED',
    currentDriverId: null,
    notes: '',
    isActive: true,
  };
}

function vehicleToFormState(vehicle: VehicleRecord): VehicleFormState {
  return {
    plate: vehicle.plate,
    trailerPlate: vehicle.trailerPlate ?? '',
    brand: vehicle.brand ?? '',
    model: vehicle.model ?? '',
    modelYear: vehicle.modelYear ? String(vehicle.modelYear) : '',
    capacityKg: vehicle.capacityKg ?? null,
    ownershipType: vehicle.ownershipType ?? 'OWNED',
    currentDriverId: vehicle.currentDriverId ?? vehicle.currentDriver?.id ?? null,
    notes: vehicle.notes ?? vehicle.description ?? '',
    isActive: vehicle.isActive ?? true,
  };
}

interface DriverFormState {
  fullName: string;
  phone: string;
  nationalId: string;
  licenseClass: string;
  monthlySalary: number | null;
  startDate: string;
  endDate: string;
  payDay: string;
  firstAutoPeriod: string;
  defaultVehicleId: string | null;
  notes: string;
  isActive: boolean;
}

function createEmptyDriverForm(): DriverFormState {
  return {
    fullName: '',
    phone: '',
    nationalId: '',
    licenseClass: 'CE',
    monthlySalary: null,
    startDate: todayIsoDate(),
    endDate: '',
    payDay: '1',
    firstAutoPeriod: currentPeriodString(),
    defaultVehicleId: null,
    notes: '',
    isActive: true,
  };
}

function driverToFormState(driver: DriverRecord): DriverFormState {
  const parsedSalary = Number(driver.currentSalary ?? driver.monthlySalary ?? 0);
  return {
    fullName: getDriverDisplayName(driver),
    phone: driver.phone ?? '',
    nationalId: driver.nationalId ?? '',
    licenseClass: driver.licenseClass ?? '',
    monthlySalary: Number.isNaN(parsedSalary) ? 0 : parsedSalary,
    startDate: toDateInputValue(driver.startDate),
    endDate: toDateInputValue(driver.endDate),
    payDay: driver.payDay ? String(driver.payDay) : '1',
    firstAutoPeriod: driver.firstAutoPeriod ?? '',
    defaultVehicleId: driver.defaultVehicleId ?? driver.currentVehicle?.id ?? null,
    notes: driver.notes ?? '',
    isActive: driver.isActive ?? !driver.endDate,
  };
}

interface DrawerShellProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
}

function DrawerShell({ open, onClose, title, subtitle, children }: DrawerShellProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-end md:items-stretch">
      <div
        className="fixed inset-0 bg-slate-950/45 transition-opacity"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 flex max-h-[90dvh] w-full flex-col rounded-t-2xl border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:max-h-none md:h-full md:max-w-lg md:rounded-none md:border-l md:border-t-0 md:pb-0"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="truncate text-base font-semibold tracking-tight text-slate-900"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

interface ConfirmDeleteDialogProps {
  open: boolean;
  title: string;
  description: string;
  isPending: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

function ConfirmDeleteDialog({
  open,
  title,
  description,
  isPending,
  error,
  onCancel,
  onConfirm,
}: ConfirmDeleteDialogProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isPending) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isPending, onCancel]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/45"
        aria-hidden="true"
        onClick={isPending ? undefined : onCancel}
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-5"
      >
        <h2 id={titleId} className="text-base font-semibold tracking-tight text-slate-900">
          {title}
        </h2>
        <p className="mt-2 text-sm text-slate-600">{description}</p>

        {error && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isPending}
            onClick={onCancel}
            className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 disabled:opacity-50"
          >
            Vazgeç
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={onConfirm}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-red-600 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-red-700 disabled:opacity-50"
          >
            {isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Sil
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function FleetPage() {
  const [activeTab, setActiveTab] = useState<FleetTab>('vehicles');

  const [vehicleSearch, setVehicleSearch] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState<VehicleOwnershipType | 'ALL'>('ALL');
  const [vehicleActiveFilter, setVehicleActiveFilter] = useState<'ALL' | 'ACTIVE' | 'PASSIVE'>('ALL');

  const [driverSearch, setDriverSearch] = useState('');
  const [driverActiveFilter, setDriverActiveFilter] = useState<'ALL' | 'ACTIVE' | 'PASSIVE'>('ALL');

  const [vehicleDrawerOpen, setVehicleDrawerOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<VehicleRecord | null>(null);
  const [vehicleForm, setVehicleForm] = useState<VehicleFormState>(createEmptyVehicleForm);
  const [vehicleFormError, setVehicleFormError] = useState<string | null>(null);
  const [driverPickerOpen, setDriverPickerOpen] = useState(false);

  const [historyVehicle, setHistoryVehicle] = useState<VehicleRecord | null>(null);
  const [deletingVehicle, setDeletingVehicle] = useState<VehicleRecord | null>(null);
  const [deleteVehicleError, setDeleteVehicleError] = useState<string | null>(null);

  const [driverDrawerOpen, setDriverDrawerOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState<DriverRecord | null>(null);
  const [driverForm, setDriverForm] = useState<DriverFormState>(createEmptyDriverForm);
  const [driverFormError, setDriverFormError] = useState<string | null>(null);
  const [vehiclePickerOpen, setVehiclePickerOpen] = useState(false);

  const [salaryHistoryDriver, setSalaryHistoryDriver] = useState<DriverRecord | null>(null);
  const [newSalaryDate, setNewSalaryDate] = useState(todayIsoDate);
  const [newSalaryAmount, setNewSalaryAmount] = useState<number | null>(null);
  const [newSalaryNote, setNewSalaryNote] = useState('');
  const [salaryFormError, setSalaryFormError] = useState<string | null>(null);

  const [deletingDriver, setDeletingDriver] = useState<DriverRecord | null>(null);
  const [deleteDriverError, setDeleteDriverError] = useState<string | null>(null);

  const vehiclesQuery = useVehicles();
  const driversQuery = useDrivers();
  const vehicleHistoryQuery = useVehicleHistory(historyVehicle?.id);
  const driverSalaryHistoryQuery = useDriverSalaryHistory(salaryHistoryDriver?.id);

  const createVehicle = useCreateVehicle();
  const updateVehicle = useUpdateVehicle();
  const deleteVehicle = useDeleteVehicle();

  const createDriver = useCreateDriver();
  const updateDriver = useUpdateDriver();
  const deleteDriver = useDeleteDriver();
  const addSalaryHistory = useAddDriverSalaryHistory();

  const vehicles = vehiclesQuery.data ?? [];
  const drivers = driversQuery.data ?? [];

  const driverById = useMemo(() => {
    const map = new Map<string, DriverRecord>();
    for (const driver of drivers) {
      map.set(driver.id, driver);
    }
    return map;
  }, [drivers]);

  const vehicleById = useMemo(() => {
    const map = new Map<string, VehicleRecord>();
    for (const vehicle of vehicles) {
      map.set(vehicle.id, vehicle);
    }
    return map;
  }, [vehicles]);

  const filteredVehicles = useMemo(() => {
    const q = norm(vehicleSearch);
    return vehicles.filter((vehicle) => {
      if (ownershipFilter !== 'ALL' && (vehicle.ownershipType ?? 'OWNED') !== ownershipFilter) {
        return false;
      }
      const isActive = vehicle.isActive ?? true;
      if (vehicleActiveFilter === 'ACTIVE' && !isActive) {
        return false;
      }
      if (vehicleActiveFilter === 'PASSIVE' && isActive) {
        return false;
      }
      if (!q) {
        return true;
      }
      const assignedDriver = vehicle.currentDriverId
        ? driverById.get(vehicle.currentDriverId)
        : undefined;
      const haystack = [
        vehicle.plate,
        vehicle.trailerPlate,
        vehicle.brand,
        vehicle.model,
        getDriverDisplayName(vehicle.currentDriver) || getDriverDisplayName(assignedDriver),
        vehicle.notes,
        vehicle.description,
      ]
        .filter(Boolean)
        .join(' ');
      return norm(haystack).includes(q);
    });
  }, [driverById, ownershipFilter, vehicleActiveFilter, vehicleSearch, vehicles]);

  const filteredDrivers = useMemo(() => {
    const q = norm(driverSearch);
    return drivers.filter((driver) => {
      const isActive = driver.isActive ?? !driver.endDate;
      if (driverActiveFilter === 'ACTIVE' && !isActive) {
        return false;
      }
      if (driverActiveFilter === 'PASSIVE' && isActive) {
        return false;
      }
      if (!q) {
        return true;
      }
      const vehiclePlate =
        driver.currentVehicle?.plate ??
        (driver.defaultVehicleId ? vehicleById.get(driver.defaultVehicleId)?.plate : '');
      const haystack = [
        getDriverDisplayName(driver),
        driver.phone,
        driver.licenseClass,
        driver.nationalId,
        vehiclePlate,
      ]
        .filter(Boolean)
        .join(' ');
      return norm(haystack).includes(q);
    });
  }, [driverActiveFilter, driverSearch, drivers, vehicleById]);

  const driverSheetOptions = useMemo<SearchableSheetOption[]>(() => {
    return drivers.map((driver) => {
      const assignedVehicle = vehicles.find(
        (v) => (v.currentDriverId ?? v.currentDriver?.id) === driver.id,
      );
      const isDifferentVehicle =
        assignedVehicle && assignedVehicle.id !== editingVehicle?.id;
      return {
        value: driver.id,
        label: getDriverDisplayName(driver),
        subtitle: driver.phone ?? (driver.licenseClass ? `Ehliyet: ${driver.licenseClass}` : undefined),
        badge: isDifferentVehicle ? assignedVehicle.plate : undefined,
        meta: driver.isActive === false || driver.endDate ? 'Pasif' : undefined,
        keywords: [driver.phone ?? '', assignedVehicle?.plate ?? ''],
      };
    });
  }, [drivers, editingVehicle?.id, vehicles]);

  const vehicleSheetOptions = useMemo<SearchableSheetOption[]>(() => {
    return vehicles.map((vehicle) => {
      const brandModel = [vehicle.brand, vehicle.model].filter(Boolean).join(' ');
      return {
        value: vehicle.id,
        label: vehicle.plate,
        subtitle: brandModel || undefined,
        badge: OWNERSHIP_LABELS[vehicle.ownershipType ?? 'OWNED'],
        keywords: [vehicle.trailerPlate ?? '', brandModel],
      };
    });
  }, [vehicles]);

  const reassignmentWarning = useMemo(() => {
    const selectedDriverId = vehicleForm.currentDriverId;
    if (!selectedDriverId) {
      if (editingVehicle && (editingVehicle.currentDriverId || editingVehicle.currentDriver?.id)) {
        const previousName =
          getDriverDisplayName(editingVehicle.currentDriver) ||
          getDriverDisplayName(
            editingVehicle.currentDriverId
              ? driverById.get(editingVehicle.currentDriverId)
              : undefined,
          );
        return previousName
          ? `${previousName} bu araçtan ayrılacak ve değişiklik atama geçmişine işlenecektir.`
          : 'Mevcut şoför ataması kaldırılacak ve atama geçmişine işlenecektir.';
      }
      return null;
    }

    const warnings: string[] = [];
    const previousDriverId =
      editingVehicle?.currentDriverId ?? editingVehicle?.currentDriver?.id ?? null;

    if (editingVehicle && previousDriverId && previousDriverId !== selectedDriverId) {
      const previousName =
        getDriverDisplayName(editingVehicle.currentDriver) ||
        getDriverDisplayName(driverById.get(previousDriverId));
      warnings.push(
        previousName
          ? `Mevcut şoför (${previousName}) yerine yeni şoför atanacak ve zimmet geçmişine kaydedilecektir.`
          : 'Mevcut şoför ataması değiştirilecek ve zimmet geçmişine kaydedilecektir.',
      );
    }

    const otherVehicle = vehicles.find(
      (v) =>
        v.id !== editingVehicle?.id &&
        (v.currentDriverId ?? v.currentDriver?.id) === selectedDriverId,
    );
    if (otherVehicle) {
      const selectedName = getDriverDisplayName(driverById.get(selectedDriverId));
      warnings.push(
        `${selectedName || 'Seçilen şoför'} şu an ${otherVehicle.plate} plakalı araçta görünüyor. Kaydettiğinizde önceki araçtaki zimmeti sonlandırılır.`,
      );
    }

    return warnings.length > 0 ? warnings.join(' ') : null;
  }, [driverById, editingVehicle, vehicleForm.currentDriverId, vehicles]);

  const openCreateVehicle = () => {
    setEditingVehicle(null);
    setVehicleForm(createEmptyVehicleForm());
    setVehicleFormError(null);
    setVehicleDrawerOpen(true);
  };

  const openEditVehicle = (vehicle: VehicleRecord) => {
    setEditingVehicle(vehicle);
    setVehicleForm(vehicleToFormState(vehicle));
    setVehicleFormError(null);
    setVehicleDrawerOpen(true);
  };

  const submitVehicleForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setVehicleFormError(null);

    const normalizedPlate = plateKey(vehicleForm.plate);
    if (!editingVehicle && normalizedPlate.length < 5) {
      setVehicleFormError('Plaka en az 5 karakter olmalıdır.');
      return;
    }

    const parsedYear = vehicleForm.modelYear.trim()
      ? Number.parseInt(vehicleForm.modelYear.trim(), 10)
      : null;
    if (
      parsedYear !== null &&
      (!Number.isInteger(parsedYear) || parsedYear < 1970 || parsedYear > 2100)
    ) {
      setVehicleFormError('Model yılı 1970 ile 2100 arasında olmalıdır.');
      return;
    }

    const normalizedTrailer = vehicleForm.trailerPlate.trim()
      ? plateKey(vehicleForm.trailerPlate)
      : null;

    try {
      if (editingVehicle) {
        const payload: UpdateVehicleExtendedPayload = {
          trailerPlate: normalizedTrailer,
          brand: vehicleForm.brand.trim() || null,
          model: vehicleForm.model.trim() || null,
          modelYear: parsedYear,
          capacityKg: vehicleForm.capacityKg,
          ownershipType: vehicleForm.ownershipType,
          currentDriverId: vehicleForm.currentDriverId || null,
          notes: vehicleForm.notes.trim() || null,
          description: vehicleForm.notes.trim() || null,
          isActive: vehicleForm.isActive,
        };
        await updateVehicle.mutateAsync({ id: editingVehicle.id, payload });
      } else {
        const payload: CreateVehicleExtendedPayload = {
          plate: normalizedPlate,
          trailerPlate: normalizedTrailer,
          brand: vehicleForm.brand.trim() || null,
          model: vehicleForm.model.trim() || null,
          modelYear: parsedYear,
          capacityKg: vehicleForm.capacityKg,
          ownershipType: vehicleForm.ownershipType,
          currentDriverId: vehicleForm.currentDriverId || null,
          notes: vehicleForm.notes.trim() || null,
          description: vehicleForm.notes.trim() || null,
          isActive: vehicleForm.isActive,
        };
        await createVehicle.mutateAsync(payload);
      }
      setVehicleDrawerOpen(false);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Araç kaydedilirken hata oluştu.';
      setVehicleFormError(message);
    }
  };

  const confirmDeleteVehicle = async () => {
    if (!deletingVehicle) {
      return;
    }
    setDeleteVehicleError(null);
    try {
      await deleteVehicle.mutateAsync(deletingVehicle.id);
      setDeletingVehicle(null);
    } catch (error: unknown) {
      setDeleteVehicleError(
        error instanceof Error ? error.message : 'Araç silinirken hata oluştu.',
      );
    }
  };

  const openCreateDriver = () => {
    setEditingDriver(null);
    setDriverForm(createEmptyDriverForm());
    setDriverFormError(null);
    setDriverDrawerOpen(true);
  };

  const openEditDriver = (driver: DriverRecord) => {
    setEditingDriver(driver);
    setDriverForm(driverToFormState(driver));
    setDriverFormError(null);
    setDriverDrawerOpen(true);
  };

  const submitDriverForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDriverFormError(null);

    const trimmedName = driverForm.fullName.trim();
    if (trimmedName.length < 2) {
      setDriverFormError('Şoför adı en az 2 karakter olmalıdır.');
      return;
    }

    const parsedPayDay = Number.parseInt(driverForm.payDay.trim(), 10);
    if (!Number.isInteger(parsedPayDay) || parsedPayDay < 1 || parsedPayDay > 31) {
      setDriverFormError('Maaş günü 1 ile 31 arasında bir gün olmalıdır.');
      return;
    }

    const trimmedPeriod = driverForm.firstAutoPeriod.trim();
    if (trimmedPeriod && !PERIOD_PATTERN.test(trimmedPeriod)) {
      setDriverFormError('İlk otomatik dönem YYYY-AA biçiminde olmalıdır (ör. 2026-12).');
      return;
    }

    if (driverForm.startDate && driverForm.endDate && driverForm.endDate < driverForm.startDate) {
      setDriverFormError('Çıkış tarihi işe başlama tarihinden önce olamaz.');
      return;
    }

    const salaryValue = driverForm.monthlySalary ?? 0;
    if (salaryValue < 0) {
      setDriverFormError('Maaş tutarı negatif olamaz.');
      return;
    }

    try {
      if (editingDriver) {
        const payload: UpdateDriverExtendedPayload = {
          fullName: trimmedName,
          phone: driverForm.phone.trim() || null,
          nationalId: driverForm.nationalId.trim() || null,
          licenseClass: driverForm.licenseClass.trim() || null,
          monthlySalary: salaryValue,
          startDate: driverForm.startDate || undefined,
          endDate: driverForm.endDate || null,
          payDay: parsedPayDay,
          firstAutoPeriod: trimmedPeriod || null,
          defaultVehicleId: driverForm.defaultVehicleId || null,
          notes: driverForm.notes.trim() || null,
          isActive: driverForm.isActive,
        };
        await updateDriver.mutateAsync({ id: editingDriver.id, payload });
      } else {
        const payload: CreateDriverExtendedPayload = {
          fullName: trimmedName,
          phone: driverForm.phone.trim() || null,
          nationalId: driverForm.nationalId.trim() || null,
          licenseClass: driverForm.licenseClass.trim() || null,
          monthlySalary: salaryValue,
          startDate: driverForm.startDate || todayIsoDate(),
          endDate: driverForm.endDate || null,
          payDay: parsedPayDay,
          firstAutoPeriod: trimmedPeriod || null,
          defaultVehicleId: driverForm.defaultVehicleId || null,
          notes: driverForm.notes.trim() || null,
          isActive: driverForm.isActive,
        };
        await createDriver.mutateAsync(payload);
      }
      setDriverDrawerOpen(false);
    } catch (error: unknown) {
      setDriverFormError(
        error instanceof Error ? error.message : 'Şoför kaydedilirken hata oluştu.',
      );
    }
  };

  const confirmDeleteDriver = async () => {
    if (!deletingDriver) {
      return;
    }
    setDeleteDriverError(null);
    try {
      await deleteDriver.mutateAsync(deletingDriver.id);
      setDeletingDriver(null);
    } catch (error: unknown) {
      setDeleteDriverError(
        error instanceof Error ? error.message : 'Şoför silinirken hata oluştu.',
      );
    }
  };

  const openSalaryHistory = (driver: DriverRecord) => {
    setSalaryHistoryDriver(driver);
    setNewSalaryDate(todayIsoDate());
    setNewSalaryAmount(driver.currentSalary ?? driver.monthlySalary ?? null);
    setNewSalaryNote('');
    setSalaryFormError(null);
  };

  const submitSalaryHistory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!salaryHistoryDriver) {
      return;
    }
    setSalaryFormError(null);

    if (!newSalaryDate) {
      setSalaryFormError('Geçerlilik tarihi zorunludur.');
      return;
    }
    if (newSalaryAmount === null || newSalaryAmount < 0) {
      setSalaryFormError('Geçerli bir maaş tutarı giriniz.');
      return;
    }

    try {
      await addSalaryHistory.mutateAsync({
        driverId: salaryHistoryDriver.id,
        effectiveFrom: newSalaryDate,
        salary: newSalaryAmount,
        note: newSalaryNote.trim() || null,
      });
      setNewSalaryNote('');
    } catch (error: unknown) {
      setSalaryFormError(
        error instanceof Error ? error.message : 'Maaş kaydı eklenemedi.',
      );
    }
  };

  const vehicleColumns = useMemo<AdaptiveColumn<VehicleRecord>[]>(
    () => [
      {
        key: 'plate',
        header: 'Plaka',
        isPrimary: true,
        sortValue: (item) => item.plate,
        render: (item) => (
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold tracking-tight text-slate-900">
              {item.plate}
            </span>
            {item.trailerPlate && (
              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                {item.trailerPlate}
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'model',
        header: 'Araç Bilgisi',
        isSecondary: true,
        sortValue: (item) => `${item.brand ?? ''} ${item.model ?? ''}`.trim(),
        render: (item) => {
          const text = [item.brand, item.model, item.modelYear].filter(Boolean).join(' ');
          return <span className="text-slate-700">{text || '—'}</span>;
        },
      },
      {
        key: 'ownership',
        header: 'Mülkiyet',
        sortValue: (item) => item.ownershipType ?? 'OWNED',
        render: (item) => {
          const type = item.ownershipType ?? 'OWNED';
          return (
            <span
              className={clsx(
                'inline-flex rounded border px-2 py-0.5 text-xs font-medium',
                OWNERSHIP_BADGE_CLASSES[type],
              )}
            >
              {OWNERSHIP_LABELS[type]}
            </span>
          );
        },
      },
      {
        key: 'driver',
        header: 'Atanan Şoför',
        sortValue: (item) =>
          getDriverDisplayName(item.currentDriver) ||
          getDriverDisplayName(item.currentDriverId ? driverById.get(item.currentDriverId) : undefined),
        render: (item) => {
          const driverName =
            getDriverDisplayName(item.currentDriver) ||
            getDriverDisplayName(
              item.currentDriverId ? driverById.get(item.currentDriverId) : undefined,
            );
          return driverName ? (
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-800">
              <UserCheck className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              {driverName}
            </span>
          ) : (
            <span className="text-xs text-slate-400">Atanmadı</span>
          );
        },
      },
      {
        key: 'status',
        header: 'Durum',
        sortValue: (item) => (item.isActive === false ? 0 : 1),
        render: (item) =>
          item.isActive === false ? (
            <span className="inline-flex rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
              Pasif
            </span>
          ) : (
            <span className="inline-flex rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
              Aktif
            </span>
          ),
      },
    ],
    [driverById],
  );

  const vehicleActions = useMemo<AdaptiveRowAction<VehicleRecord>[]>(
    () => [
      {
        id: 'history',
        label: 'Atama Geçmişi',
        icon: <History className="h-4 w-4" aria-hidden="true" />,
        onClick: (item) => setHistoryVehicle(item),
      },
      {
        id: 'edit',
        label: 'Düzenle',
        icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
        onClick: openEditVehicle,
      },
      {
        id: 'delete',
        label: 'Sil',
        icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
        variant: 'danger',
        onClick: (item) => {
          setDeleteVehicleError(null);
          setDeletingVehicle(item);
        },
      },
    ],
    [],
  );

  const driverColumns = useMemo<AdaptiveColumn<DriverRecord>[]>(
    () => [
      {
        key: 'fullName',
        header: 'Şoför',
        isPrimary: true,
        sortValue: (item) => getDriverDisplayName(item),
        render: (item) => (
          <div>
            <span className="font-semibold text-slate-900">
              {getDriverDisplayName(item)}
            </span>
            {item.licenseClass && (
              <span className="ml-2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                {item.licenseClass}
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'phone',
        header: 'Telefon',
        isSecondary: true,
        sortValue: (item) => item.phone ?? '',
        render: (item) => (
          <span className="tabular-nums text-slate-600">{item.phone || '—'}</span>
        ),
      },
      {
        key: 'salary',
        header: 'Güncel Maaş',
        align: 'right',
        sortValue: (item) => item.currentSalary ?? item.monthlySalary ?? 0,
        render: (item) => (
          <span className="font-medium tabular-nums text-slate-900">
            {formatCurrency(item.currentSalary ?? item.monthlySalary)}
          </span>
        ),
      },
      {
        key: 'schedule',
        header: 'Maaş Günü / İlk Dönem',
        sortValue: (item) => item.payDay ?? 0,
        render: (item) => (
          <div className="text-xs text-slate-600">
            <span className="font-medium text-slate-800">
              {item.payDay ? `Ayın ${item.payDay}. günü` : '—'}
            </span>
            {item.firstAutoPeriod && (
              <span className="ml-1.5 font-mono text-slate-500">
                ({item.firstAutoPeriod})
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'dates',
        header: 'Giriş / Çıkış',
        sortValue: (item) => item.startDate ?? '',
        render: (item) => (
          <span className="text-xs tabular-nums text-slate-600">
            {formatDate(item.startDate)}
            {item.endDate ? ` — ${formatDate(item.endDate)}` : ''}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Durum',
        sortValue: (item) => (item.isActive === false || item.endDate ? 0 : 1),
        render: (item) =>
          item.isActive === false || item.endDate ? (
            <span className="inline-flex rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
              Pasif
            </span>
          ) : (
            <span className="inline-flex rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
              Aktif
            </span>
          ),
      },
    ],
    [],
  );

  const driverActions = useMemo<AdaptiveRowAction<DriverRecord>[]>(
    () => [
      {
        id: 'salary-history',
        label: 'Maaş Geçmişi',
        icon: <Wallet className="h-4 w-4" aria-hidden="true" />,
        onClick: openSalaryHistory,
      },
      {
        id: 'edit',
        label: 'Düzenle',
        icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
        onClick: openEditDriver,
      },
      {
        id: 'delete',
        label: 'Sil',
        icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
        variant: 'danger',
        onClick: (item) => {
          setDeleteDriverError(null);
          setDeletingDriver(item);
        },
      },
    ],
    [],
  );

  const selectedVehicleDriverLabel = vehicleForm.currentDriverId
    ? getDriverDisplayName(driverById.get(vehicleForm.currentDriverId)) ||
      getDriverDisplayName(editingVehicle?.currentDriver)
    : '';

  const selectedDriverVehicleLabel = driverForm.defaultVehicleId
    ? vehicleById.get(driverForm.defaultVehicleId)?.plate ??
      editingDriver?.currentVehicle?.plate ??
      ''
    : '';

  const isVehicleSaving = createVehicle.isPending || updateVehicle.isPending;
  const isDriverSaving = createDriver.isPending || updateDriver.isPending;

  return (
    <section className="space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Filo Yönetimi
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Araç zimmetleri, şoför kadrosu ve maaş dönemlerini yönetin.
          </p>
        </div>

        <button
          type="button"
          onClick={activeTab === 'vehicles' ? openCreateVehicle : openCreateDriver}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {activeTab === 'vehicles' ? 'Yeni Araç' : 'Yeni Şoför'}
        </button>
      </header>

      <div
        role="tablist"
        aria-label="Filo bölümleri"
        className="grid grid-cols-2 rounded-lg border border-slate-200 bg-white p-1 sm:inline-flex"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'vehicles'}
          onClick={() => setActiveTab('vehicles')}
          className={clsx(
            'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
            activeTab === 'vehicles'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
          )}
        >
          <Truck className="h-4 w-4" aria-hidden="true" />
          <span>Araçlar</span>
          <span
            className={clsx(
              'rounded px-1.5 py-0.5 text-xs tabular-nums',
              activeTab === 'vehicles'
                ? 'bg-white/15 text-white'
                : 'bg-slate-100 text-slate-600',
            )}
          >
            {vehicles.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'drivers'}
          onClick={() => setActiveTab('drivers')}
          className={clsx(
            'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
            activeTab === 'drivers'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
          )}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          <span>Şoförler</span>
          <span
            className={clsx(
              'rounded px-1.5 py-0.5 text-xs tabular-nums',
              activeTab === 'drivers'
                ? 'bg-white/15 text-white'
                : 'bg-slate-100 text-slate-600',
            )}
          >
            {drivers.length}
          </span>
        </button>
      </div>

      {activeTab === 'vehicles' ? (
        <div role="tabpanel" aria-label="Araçlar" className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-12">
            <div className="relative sm:col-span-6">
              <label htmlFor="vehicle-search" className="sr-only">
                Araç ara
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="vehicle-search"
                type="search"
                value={vehicleSearch}
                onChange={(event) => setVehicleSearch(event.target.value)}
                placeholder="Plaka, marka, model veya şoför ara..."
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="vehicle-ownership-filter" className="sr-only">
                Mülkiyet filtresi
              </label>
              <select
                id="vehicle-ownership-filter"
                value={ownershipFilter}
                onChange={(event) =>
                  setOwnershipFilter(event.target.value as VehicleOwnershipType | 'ALL')
                }
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              >
                <option value="ALL">Tüm Mülkiyetler</option>
                <option value="OWNED">Özmal</option>
                <option value="RENTED">Kiralık</option>
                <option value="SUBCONTRACTOR">Taşeron</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="vehicle-status-filter" className="sr-only">
                Durum filtresi
              </label>
              <select
                id="vehicle-status-filter"
                value={vehicleActiveFilter}
                onChange={(event) =>
                  setVehicleActiveFilter(event.target.value as 'ALL' | 'ACTIVE' | 'PASSIVE')
                }
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              >
                <option value="ALL">Tüm Durumlar</option>
                <option value="ACTIVE">Sadece Aktif</option>
                <option value="PASSIVE">Sadece Pasif</option>
              </select>
            </div>
          </div>

          <AdaptiveDataView
            data={filteredVehicles}
            columns={vehicleColumns}
            keyExtractor={(item) => item.id}
            actions={vehicleActions}
            isLoading={vehiclesQuery.isLoading}
            error={vehiclesQuery.error?.message ?? null}
            onRetry={() => void vehiclesQuery.refetch()}
            defaultSortKey="plate"
            caption="Filo araç listesi"
            emptyTitle="Kayıtlı araç bulunamadı"
            emptyDescription="Filtrelere uyan araç yok veya henüz araç eklenmedi."
            emptyAction={
              <button
                type="button"
                onClick={openCreateVehicle}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                İlk Aracı Ekle
              </button>
            }
          />
        </div>
      ) : (
        <div role="tabpanel" aria-label="Şoförler" className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-12">
            <div className="relative sm:col-span-8">
              <label htmlFor="driver-search" className="sr-only">
                Şoför ara
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="driver-search"
                type="search"
                value={driverSearch}
                onChange={(event) => setDriverSearch(event.target.value)}
                placeholder="Ad soyad, telefon, ehliyet veya plaka ara..."
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="driver-status-filter" className="sr-only">
                Şoför durum filtresi
              </label>
              <select
                id="driver-status-filter"
                value={driverActiveFilter}
                onChange={(event) =>
                  setDriverActiveFilter(event.target.value as 'ALL' | 'ACTIVE' | 'PASSIVE')
                }
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              >
                <option value="ALL">Tüm Şoförler</option>
                <option value="ACTIVE">Sadece Aktif</option>
                <option value="PASSIVE">İşten Ayrılan / Pasif</option>
              </select>
            </div>
          </div>

          <AdaptiveDataView
            data={filteredDrivers}
            columns={driverColumns}
            keyExtractor={(item) => item.id}
            actions={driverActions}
            isLoading={driversQuery.isLoading}
            error={driversQuery.error?.message ?? null}
            onRetry={() => void driversQuery.refetch()}
            defaultSortKey="fullName"
            caption="Şoför listesi"
            emptyTitle="Kayıtlı şoför bulunamadı"
            emptyDescription="Filtrelere uyan şoför yok veya henüz şoför kaydı oluşturulmadı."
            emptyAction={
              <button
                type="button"
                onClick={openCreateDriver}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                İlk Şoförü Ekle
              </button>
            }
          />
        </div>
      )}

      <DrawerShell
        open={vehicleDrawerOpen}
        onClose={() => setVehicleDrawerOpen(false)}
        title={editingVehicle ? `Araç Düzenle — ${editingVehicle.plate}` : 'Yeni Araç Ekle'}
        subtitle={
          editingVehicle
            ? 'Plaka değiştirilemez; şoför veya teknik bilgileri güncelleyebilirsiniz.'
            : 'Araç bilgilerini ve başlangıç şoför atamasını tanımlayın.'
        }
      >
        <form onSubmit={submitVehicleForm} className="space-y-4">
          {vehicleFormError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{vehicleFormError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="vehicle-plate"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Plaka <span className="text-red-600">*</span>
              </label>
              <input
                id="vehicle-plate"
                type="text"
                required
                disabled={Boolean(editingVehicle)}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                value={vehicleForm.plate}
                onChange={(event) =>
                  setVehicleForm((prev) => ({
                    ...prev,
                    plate: event.target.value.toUpperCase(),
                  }))
                }
                placeholder="34 AAR 042"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-base uppercase text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
              />
              {!editingVehicle && vehicleForm.plate.trim().length > 0 && (
                <p className="mt-1 text-xs text-slate-500">
                  Kayıt anahtarı: <span className="font-mono font-medium">{plateKey(vehicleForm.plate)}</span>
                </p>
              )}
              {editingVehicle && (
                <p className="mt-1 text-xs text-slate-500">
                  Geçmiş sefer bütünlüğü için plaka düzenlenemez.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="vehicle-trailer-plate"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Dorse Plakası
              </label>
              <input
                id="vehicle-trailer-plate"
                type="text"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                value={vehicleForm.trailerPlate}
                onChange={(event) =>
                  setVehicleForm((prev) => ({
                    ...prev,
                    trailerPlate: event.target.value.toUpperCase(),
                  }))
                }
                placeholder="34 DR 8104"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-base uppercase text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="vehicle-brand"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Marka
              </label>
              <input
                id="vehicle-brand"
                type="text"
                value={vehicleForm.brand}
                onChange={(event) =>
                  setVehicleForm((prev) => ({ ...prev, brand: event.target.value }))
                }
                placeholder="Mercedes-Benz"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>

            <div>
              <label
                htmlFor="vehicle-model"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Model
              </label>
              <input
                id="vehicle-model"
                type="text"
                value={vehicleForm.model}
                onChange={(event) =>
                  setVehicleForm((prev) => ({ ...prev, model: event.target.value }))
                }
                placeholder="Actros 1848"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="vehicle-year"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Model Yılı
              </label>
              <input
                id="vehicle-year"
                type="number"
                inputMode="numeric"
                min={1970}
                max={2100}
                value={vehicleForm.modelYear}
                onChange={(event) =>
                  setVehicleForm((prev) => ({ ...prev, modelYear: event.target.value }))
                }
                placeholder="2023"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>

            <div className="sm:col-span-2">
              <TurkishNumberInput
                id="vehicle-capacity"
                label="Kapasite"
                value={vehicleForm.capacityKg}
                onChange={(value) =>
                  setVehicleForm((prev) => ({ ...prev, capacityKg: value }))
                }
                suffix="kg"
                decimals={0}
                placeholder="26.000"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="vehicle-ownership"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Mülkiyet Tipi
            </label>
            <select
              id="vehicle-ownership"
              value={vehicleForm.ownershipType}
              onChange={(event) =>
                setVehicleForm((prev) => ({
                  ...prev,
                  ownershipType: event.target.value as VehicleOwnershipType,
                }))
              }
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            >
              <option value="OWNED">Özmal</option>
              <option value="RENTED">Kiralık</option>
              <option value="SUBCONTRACTOR">Taşeron</option>
            </select>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-slate-700">
              Atanan Şoför
            </span>
            <button
              type="button"
              onClick={() => setDriverPickerOpen(true)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 text-left text-sm transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              <span
                className={clsx(
                  selectedVehicleDriverLabel ? 'font-medium text-slate-900' : 'text-slate-400',
                )}
              >
                {selectedVehicleDriverLabel || 'Şoför seçin (opsiyonel)'}
              </span>
              <span className="text-xs font-medium text-slate-500">Seç</span>
            </button>

            {reassignmentWarning && (
              <div
                role="status"
                className="mt-2 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <span>{reassignmentWarning}</span>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="vehicle-notes"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Açıklama / Notlar
            </label>
            <textarea
              id="vehicle-notes"
              rows={3}
              value={vehicleForm.notes}
              onChange={(event) =>
                setVehicleForm((prev) => ({ ...prev, notes: event.target.value }))
              }
              placeholder="Sigorta, kasko veya araç ekipman notları..."
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={vehicleForm.isActive}
              onChange={(event) =>
                setVehicleForm((prev) => ({ ...prev, isActive: event.target.checked }))
              }
              className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span className="text-sm font-medium text-slate-700">Araç aktif kullanımda</span>
          </label>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setVehicleDrawerOpen(false)}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={isVehicleSaving}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 disabled:opacity-50"
            >
              {isVehicleSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {editingVehicle ? 'Güncelle' : 'Kaydet'}
            </button>
          </div>
        </form>
      </DrawerShell>

      <DrawerShell
        open={Boolean(historyVehicle)}
        onClose={() => setHistoryVehicle(null)}
        title={historyVehicle ? `Atama Geçmişi — ${historyVehicle.plate}` : 'Atama Geçmişi'}
        subtitle="Bu araca yapılan tüm şoför zimmet değişiklikleri."
      >
        {vehicleHistoryQuery.isLoading ? (
          <div aria-busy="true" className="space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="rounded-lg border border-slate-200 p-3.5"
              >
                <div className="h-4 w-36 animate-pulse rounded bg-slate-200" />
                <div className="mt-2 h-3 w-24 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : vehicleHistoryQuery.error ? (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 text-center">
            <p className="text-sm font-medium text-red-800">
              {vehicleHistoryQuery.error.message}
            </p>
            <button
              type="button"
              onClick={() => void vehicleHistoryQuery.refetch()}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Tekrar Dene
            </button>
          </div>
        ) : (vehicleHistoryQuery.data ?? []).length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-10 text-center">
            <History className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-slate-800">
              Atama geçmişi bulunamadı
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Bu araç için henüz şoför atama kaydı oluşturulmamış.
            </p>
          </div>
        ) : (
          <ol className="space-y-3">
            {(vehicleHistoryQuery.data ?? []).map((entry) => {
              const driverName =
                getDriverDisplayName(entry.driver) ||
                (entry.driverId ? getDriverDisplayName(driverById.get(entry.driverId)) : '');
              return (
                <li
                  key={entry.id}
                  className="rounded-lg border border-slate-200 bg-white p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900">
                      {driverName || 'Atama kaldırıldı'}
                    </p>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-700">
                      <Calendar className="h-3 w-3 text-slate-500" aria-hidden="true" />
                      {formatDate(entry.effectiveFrom)}
                    </span>
                  </div>
                  {entry.note && (
                    <p className="mt-1.5 text-xs text-slate-600">{entry.note}</p>
                  )}
                  <p className="mt-2 text-[11px] text-slate-400">
                    Kayıt: {formatDate(entry.createdAt)}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </DrawerShell>

      <DrawerShell
        open={driverDrawerOpen}
        onClose={() => setDriverDrawerOpen(false)}
        title={
          editingDriver
            ? `Şoför Düzenle — ${getDriverDisplayName(editingDriver)}`
            : 'Yeni Şoför Ekle'
        }
        subtitle="İşe giriş-çıkış tarihleri, maaş günü ve otomatik tahakkuk dönemini belirleyin."
      >
        <form onSubmit={submitDriverForm} className="space-y-4">
          {driverFormError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{driverFormError}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="driver-fullname"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Ad Soyad <span className="text-red-600">*</span>
            </label>
            <input
              id="driver-fullname"
              type="text"
              required
              value={driverForm.fullName}
              onChange={(event) =>
                setDriverForm((prev) => ({ ...prev, fullName: event.target.value }))
              }
              placeholder="Mehmet Demir"
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="driver-phone"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Telefon
              </label>
              <input
                id="driver-phone"
                type="tel"
                value={driverForm.phone}
                onChange={(event) =>
                  setDriverForm((prev) => ({ ...prev, phone: event.target.value }))
                }
                placeholder="0532 410 22 80"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>

            <div>
              <label
                htmlFor="driver-license"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Ehliyet Sınıfı
              </label>
              <input
                id="driver-license"
                type="text"
                autoCapitalize="characters"
                value={driverForm.licenseClass}
                onChange={(event) =>
                  setDriverForm((prev) => ({
                    ...prev,
                    licenseClass: event.target.value.toUpperCase(),
                  }))
                }
                placeholder="CE / SRC4"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="driver-start-date"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                İşe Giriş Tarihi <span className="text-red-600">*</span>
              </label>
              <input
                id="driver-start-date"
                type="date"
                required
                value={driverForm.startDate}
                onChange={(event) =>
                  setDriverForm((prev) => ({ ...prev, startDate: event.target.value }))
                }
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>

            <div>
              <label
                htmlFor="driver-end-date"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                İşten Çıkış Tarihi
              </label>
              <input
                id="driver-end-date"
                type="date"
                value={driverForm.endDate}
                onChange={(event) =>
                  setDriverForm((prev) => ({
                    ...prev,
                    endDate: event.target.value,
                    isActive: event.target.value ? false : prev.isActive,
                  }))
                }
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>
          </div>

          <TurkishNumberInput
            id="driver-salary"
            label="Aylık Maaş"
            value={driverForm.monthlySalary}
            onChange={(value) =>
              setDriverForm((prev) => ({ ...prev, monthlySalary: value }))
            }
            suffix="TL"
            required
            placeholder="45.000,00"
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="driver-pay-day"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Maaş Günü (1-31) <span className="text-red-600">*</span>
              </label>
              <input
                id="driver-pay-day"
                type="number"
                inputMode="numeric"
                min={1}
                max={31}
                required
                value={driverForm.payDay}
                onChange={(event) =>
                  setDriverForm((prev) => ({ ...prev, payDay: event.target.value }))
                }
                placeholder="1"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>

            <div>
              <label
                htmlFor="driver-first-auto-period"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                İlk Otomatik Dönem
              </label>
              <input
                id="driver-first-auto-period"
                type="month"
                value={driverForm.firstAutoPeriod}
                onChange={(event) =>
                  setDriverForm((prev) => ({
                    ...prev,
                    firstAutoPeriod: event.target.value,
                  }))
                }
                placeholder="2026-12"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 font-mono text-base text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
              <p className="mt-1 text-xs text-slate-500">
                Otomatik maaş tahakkuku bu dönemden (YYYY-AA) başlar.
              </p>
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-slate-700">
              Varsayılan Araç
            </span>
            <button
              type="button"
              onClick={() => setVehiclePickerOpen(true)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 text-left text-sm transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              <span
                className={clsx(
                  selectedDriverVehicleLabel
                    ? 'font-mono font-medium text-slate-900'
                    : 'text-slate-400',
                )}
              >
                {selectedDriverVehicleLabel || 'Araç seçin (opsiyonel)'}
              </span>
              <span className="text-xs font-medium text-slate-500">Seç</span>
            </button>
          </div>

          <div>
            <label
              htmlFor="driver-notes"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Notlar
            </label>
            <textarea
              id="driver-notes"
              rows={2}
              value={driverForm.notes}
              onChange={(event) =>
                setDriverForm((prev) => ({ ...prev, notes: event.target.value }))
              }
              placeholder="SRC belge bitiş tarihi veya özel notlar..."
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={driverForm.isActive}
              onChange={(event) =>
                setDriverForm((prev) => ({ ...prev, isActive: event.target.checked }))
              }
              className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span className="text-sm font-medium text-slate-700">Aktif şoför</span>
          </label>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setDriverDrawerOpen(false)}
              className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={isDriverSaving}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 disabled:opacity-50"
            >
              {isDriverSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {editingDriver ? 'Güncelle' : 'Kaydet'}
            </button>
          </div>
        </form>
      </DrawerShell>

      <DrawerShell
        open={Boolean(salaryHistoryDriver)}
        onClose={() => setSalaryHistoryDriver(null)}
        title={
          salaryHistoryDriver
            ? `Maaş Geçmişi — ${getDriverDisplayName(salaryHistoryDriver)}`
            : 'Maaş Geçmişi'
        }
        subtitle="Geçerlilik tarihine göre tanımlanmış maaş değişiklikleri."
      >
        <div className="space-y-5">
          <form
            onSubmit={submitSalaryHistory}
            className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Yeni Maaş Güncellemesi Ekle
            </p>

            {salaryFormError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{salaryFormError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="salary-effective-from"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Geçerlilik Tarihi <span className="text-red-600">*</span>
                </label>
                <input
                  id="salary-effective-from"
                  type="date"
                  required
                  value={newSalaryDate}
                  onChange={(event) => setNewSalaryDate(event.target.value)}
                  className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                />
              </div>

              <TurkishNumberInput
                id="salary-new-amount"
                label="Yeni Maaş"
                value={newSalaryAmount}
                onChange={(value) => setNewSalaryAmount(value)}
                suffix="TL"
                required
                placeholder="52.000,00"
              />
            </div>

            <div>
              <label
                htmlFor="salary-note"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Not
              </label>
              <input
                id="salary-note"
                type="text"
                value={newSalaryNote}
                onChange={(event) => setNewSalaryNote(event.target.value)}
                placeholder="Yıl sonu zammı"
                className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
              />
            </div>

            <button
              type="submit"
              disabled={addSalaryHistory.isPending}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 disabled:opacity-50"
            >
              {addSalaryHistory.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="h-4 w-4" aria-hidden="true" />
              )}
              Maaş Kaydı Ekle
            </button>
          </form>

          {driverSalaryHistoryQuery.isLoading ? (
            <div aria-busy="true" className="space-y-2.5">
              {Array.from({ length: 3 }).map((_, index) => (
                <div
                  key={index}
                  className="rounded-lg border border-slate-200 p-3.5"
                >
                  <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
                  <div className="mt-2 h-3 w-20 animate-pulse rounded bg-slate-100" />
                </div>
              ))}
            </div>
          ) : driverSalaryHistoryQuery.error ? (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 text-center">
              <p className="text-sm font-medium text-red-800">
                {driverSalaryHistoryQuery.error.message}
              </p>
              <button
                type="button"
                onClick={() => void driverSalaryHistoryQuery.refetch()}
                className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Tekrar Dene
              </button>
            </div>
          ) : (driverSalaryHistoryQuery.data ?? []).length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center">
              <Wallet className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium text-slate-800">
                Maaş geçmişi kaydı yok
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Yukarıdaki formdan ilk maaş dönemini ekleyebilirsiniz.
              </p>
            </div>
          ) : (
            <ol className="space-y-2.5">
              {(driverSalaryHistoryQuery.data ?? []).map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-base font-semibold tabular-nums text-slate-900">
                      {formatCurrency(entry.salary)}
                    </p>
                    {entry.note && (
                      <p className="mt-0.5 text-xs text-slate-600">{entry.note}</p>
                    )}
                    <p className="mt-1 text-[11px] text-slate-400">
                      Oluşturulma: {formatDate(entry.createdAt)}
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-700">
                    <Calendar className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    {formatDate(entry.effectiveFrom)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </DrawerShell>

      <SearchableBottomSheet
        open={driverPickerOpen}
        onOpenChange={setDriverPickerOpen}
        title="Şoför Seç"
        description="Araca zimmetlenecek şoförü seçin."
        options={driverSheetOptions}
        selectedValue={vehicleForm.currentDriverId}
        onSelect={(option) =>
          setVehicleForm((prev) => ({ ...prev, currentDriverId: option.value }))
        }
        allowClear
        onClear={() =>
          setVehicleForm((prev) => ({ ...prev, currentDriverId: null }))
        }
        clearLabel="Şoför Atamasını Kaldır"
        searchPlaceholder="Şoför adı veya telefon ara..."
        isLoading={driversQuery.isLoading}
        error={driversQuery.error?.message ?? null}
        onRetry={() => void driversQuery.refetch()}
      />

      <SearchableBottomSheet
        open={vehiclePickerOpen}
        onOpenChange={setVehiclePickerOpen}
        title="Varsayılan Araç Seç"
        options={vehicleSheetOptions}
        selectedValue={driverForm.defaultVehicleId}
        onSelect={(option) =>
          setDriverForm((prev) => ({ ...prev, defaultVehicleId: option.value }))
        }
        allowClear
        onClear={() =>
          setDriverForm((prev) => ({ ...prev, defaultVehicleId: null }))
        }
        clearLabel="Araç Seçimini Temizle"
        searchPlaceholder="Plaka veya marka ara..."
        isLoading={vehiclesQuery.isLoading}
        error={vehiclesQuery.error?.message ?? null}
        onRetry={() => void vehiclesQuery.refetch()}
      />

      <ConfirmDeleteDialog
        open={Boolean(deletingVehicle)}
        title="Aracı Sil"
        description={
          deletingVehicle
            ? `${deletingVehicle.plate} plakalı aracı silmek istediğinize emin misiniz? Bu araca bağlı zimmet geçmişi, seferler ve gider kayıtları da kalıcı olarak silinecektir. Bu işlem geri alınamaz.`
            : ''
        }
        isPending={deleteVehicle.isPending}
        error={deleteVehicleError}
        onCancel={() => setDeletingVehicle(null)}
        onConfirm={() => void confirmDeleteVehicle()}
      />

      <ConfirmDeleteDialog
        open={Boolean(deletingDriver)}
        title="Şoförü Sil"
        description={
          deletingDriver
            ? `${getDriverDisplayName(deletingDriver)} kaydını silmek istediğinize emin misiniz? Bu şoföre bağlı zimmet geçmişi, seferler, cari hareketler ve maaş kayıtları da kalıcı olarak silinecektir. Bu işlem geri alınamaz.`
            : ''
        }
        isPending={deleteDriver.isPending}
        error={deleteDriverError}
        onCancel={() => setDeletingDriver(null)}
        onConfirm={() => void confirmDeleteDriver()}
      />
    </section>
  );
}

export default FleetPage;
