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
  Fuel,
  Lock,
  MapPin,
  Route as RouteIcon,
  Truck,
  User,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  calculateFreightAndVat,
  plateKey,
  TRIP_STATUS_LABELS,
  TRIP_STATUSES,
  TripStatus,
  VAT_RATES,
  WITHHOLD_MODE_LABELS,
  WITHHOLD_MODES,
  WithholdMode,
  type CreateTripDto,
  type UpdateTripDto,
  type VatRate,
} from '@aar/shared-domain';
import {
  SearchableBottomSheet,
  type SearchableSheetOption,
} from '../../components/responsive/SearchableBottomSheet';
import { StickyCalculationBar } from '../../components/responsive/StickyCalculationBar';
import { TurkishNumberInput } from '../../components/responsive/TurkishNumberInput';
import { useCustomers } from '../../hooks/use-customers';
import { useDrivers, useVehicles } from '../../hooks/use-fleet';
import { useRoutes } from '../../hooks/use-routes';
import {
  useCreateTrip,
  useUpdateTrip,
  type TripRecord,
} from '../../hooks/use-trips';

export interface TripFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trip?: TripRecord | null;
  onSuccess?: (saved: TripRecord) => void;
}

type ActivePicker = 'customer' | 'route' | 'vehicle' | 'driver' | null;

interface TripFormValues {
  tripDate: string;
  customerId: string;
  routeId: string;
  vehicleId: string;
  plateText: string;
  driverId: string;
  origin: string;
  destination: string;
  waybillNo: string;
  cargoDescription: string;
  weightKg: number | null;
  ratePerKg: number | null;
  freightAmount: number | null;
  vatRate: VatRate;
  withholdMode: WithholdMode;
  driverBonus: number | null;
  fuelAmount: number | null;
  fuelCustomerId: string;
  fuelInvoiced: boolean;
  fuelDocNo: string;
  status: TripStatus;
  notes: string;
}

const FUEL_VAT_RATE = 20;

function calculateFuelInclusiveVat(
  grossAmount: number,
  vatRate: number = FUEL_VAT_RATE,
): { baseAmount: number; vatAmount: number; grossAmount: number } {
  const gross = Math.round((grossAmount + Number.EPSILON) * 100) / 100;
  if (vatRate <= 0 || gross <= 0) {
    return { baseAmount: gross, vatAmount: 0, grossAmount: gross };
  }
  const baseAmount =
    Math.round((((gross * 100) / (100 + vatRate)) + Number.EPSILON) * 100) /
    100;
  const vatAmount = Math.round((gross - baseAmount + Number.EPSILON) * 100) / 100;
  return { baseAmount, vatAmount, grossAmount: gross };
}

function getTodayDateString(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

function toDateInputValue(iso?: string | null): string {
  if (!iso) {
    return getTodayDateString();
  }
  return iso.length >= 10 ? iso.slice(0, 10) : getTodayDateString();
}

function formatTry(amount: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function normalizeTripStatus(status?: string | null): TripStatus {
  if (status === 'WAITING') {
    return TripStatus.PLANNED;
  }
  if (status === 'ON_ROAD') {
    return TripStatus.IN_TRANSIT;
  }
  if (status && (TRIP_STATUSES as readonly string[]).includes(status)) {
    return status as TripStatus;
  }
  return TripStatus.PLANNED;
}

function createInitialValues(trip?: TripRecord | null): TripFormValues {
  if (!trip) {
    return {
      tripDate: getTodayDateString(),
      customerId: '',
      routeId: '',
      vehicleId: '',
      plateText: '',
      driverId: '',
      origin: '',
      destination: '',
      waybillNo: '',
      cargoDescription: '',
      weightKg: null,
      ratePerKg: null,
      freightAmount: null,
      vatRate: 20,
      withholdMode: WithholdMode.AUTO,
      driverBonus: null,
      fuelAmount: null,
      fuelCustomerId: '',
      fuelInvoiced: true,
      fuelDocNo: '',
      status: TripStatus.PLANNED,
      notes: '',
    };
  }

  return {
    tripDate: toDateInputValue(trip.tripDate),
    customerId: trip.customerId,
    routeId: trip.routeId ?? '',
    vehicleId: trip.vehicleId ?? '',
    plateText: (trip.plateSnapshot ?? '').toUpperCase(),
    driverId: trip.driverId ?? '',
    origin: trip.origin ?? trip.fromLocation ?? '',
    destination: trip.destination ?? trip.toLocation ?? '',
    waybillNo: trip.waybillNo ?? '',
    cargoDescription: trip.cargoDescription ?? trip.loadDesc ?? '',
    weightKg: trip.weightKg ?? null,
    ratePerKg: trip.ratePerKg ?? null,
    freightAmount: trip.freightAmount ?? null,
    vatRate: trip.vatRate,
    withholdMode: trip.withholdMode,
    driverBonus: trip.driverBonus ?? null,
    fuelAmount: trip.fuelAmount ?? null,
    fuelCustomerId: trip.fuelCustomerId ?? '',
    fuelInvoiced: trip.fuelInvoiced ?? true,
    fuelDocNo: trip.fuelDocNo ?? '',
    status: normalizeTripStatus(trip.status),
    notes: trip.notes ?? '',
  };
}

export function TripFormSheet({
  open,
  onOpenChange,
  trip = null,
  onSuccess,
}: TripFormSheetProps) {
  const isEditing = Boolean(trip);
  const isLocked = Boolean(trip?.invoiceId ?? trip?.invoice?.id);

  const formId = useId();
  const titleId = useId();
  const dateInputId = useId();
  const plateInputId = useId();
  const originInputId = useId();
  const destinationInputId = useId();
  const waybillInputId = useId();
  const cargoInputId = useId();
  const fuelCustomerSelectId = useId();
  const fuelInvoicedInputId = useId();
  const fuelDocNoInputId = useId();
  const notesInputId = useId();

  const [values, setValues] = useState<TripFormValues>(() =>
    createInitialValues(trip),
  );
  const [hasCustomFuelCustomer, setHasCustomFuelCustomer] = useState(() =>
    Boolean(trip),
  );
  const [activePicker, setActivePicker] = useState<ActivePicker>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const customersQuery = useCustomers({ isActive: true, limit: 200 });
  const routesQuery = useRoutes(values.customerId || undefined, {
    isActive: true,
    limit: 200,
  });
  const vehiclesQuery = useVehicles({ isActive: true, limit: 200 });
  const driversQuery = useDrivers({ isActive: true, limit: 200 });

  const createTrip = useCreateTrip();
  const updateTrip = useUpdateTrip();

  useEffect(() => {
    if (!open) {
      setActivePicker(null);
      setValidationError(null);
      return;
    }

    setValues(createInitialValues(trip));
    setHasCustomFuelCustomer(Boolean(trip));
    setValidationError(null);
    createTrip.reset();
    updateTrip.reset();
  }, [open, trip]);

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
  const routes = routesQuery.data ?? [];
  const vehicles = vehiclesQuery.data ?? [];
  const drivers = driversQuery.data ?? [];

  const selectedCustomer = useMemo(
    () => customers.find((item) => item.id === values.customerId) ?? null,
    [customers, values.customerId],
  );

  const selectedRoute = useMemo(
    () => routes.find((item) => item.id === values.routeId) ?? null,
    [routes, values.routeId],
  );

  const selectedVehicle = useMemo(
    () => vehicles.find((item) => item.id === values.vehicleId) ?? null,
    [vehicles, values.vehicleId],
  );

  const selectedDriver = useMemo(
    () => drivers.find((item) => item.id === values.driverId) ?? null,
    [drivers, values.driverId],
  );

  const customerOptions = useMemo<SearchableSheetOption[]>(
    () =>
      customers.map((customer) => ({
        value: customer.id,
        label: customer.name,
        subtitle: [customer.taxOffice, customer.taxNumber]
          .filter(Boolean)
          .join(' · ') || undefined,
        meta: `KDV %${customer.defaultVatRate}`,
        keywords: [customer.taxNumber ?? '', customer.phone ?? ''].filter(
          Boolean,
        ),
      })),
    [customers],
  );

  const routeOptions = useMemo<SearchableSheetOption[]>(
    () =>
      routes.map((route) => {
        const pricingBits: string[] = [];
        if (route.defaultFreightAmount != null) {
          pricingBits.push(formatTry(route.defaultFreightAmount));
        }
        if (route.defaultRatePerKg != null) {
          pricingBits.push(`${formatTry(route.defaultRatePerKg)}/kg`);
        }
        return {
          value: route.id,
          label: `${route.origin} → ${route.destination}`,
          subtitle: route.customerName ?? undefined,
          meta: pricingBits.join(' · ') || undefined,
          badge: route.distanceKm ? `${route.distanceKm} km` : undefined,
          keywords: [route.origin, route.destination, route.notes ?? ''].filter(
            Boolean,
          ),
        };
      }),
    [routes],
  );

  const vehicleOptions = useMemo<SearchableSheetOption[]>(
    () =>
      vehicles.map((vehicle) => ({
        value: vehicle.id,
        label: vehicle.plate.toUpperCase(),
        subtitle:
          [vehicle.brand, vehicle.model, vehicle.currentDriver?.fullName ?? vehicle.currentDriver?.name]
            .filter(Boolean)
            .join(' · ') || undefined,
        badge: vehicle.trailerPlate
          ? `Dorse: ${vehicle.trailerPlate.toUpperCase()}`
          : undefined,
        keywords: [
          vehicle.plate,
          plateKey(vehicle.plate),
          vehicle.trailerPlate ?? '',
        ].filter(Boolean),
      })),
    [vehicles],
  );

  const driverOptions = useMemo<SearchableSheetOption[]>(
    () =>
      drivers.map((driver) => ({
        value: driver.id,
        label: driver.fullName || driver.name || 'İsimsiz Sürücü',
        subtitle: driver.phone ?? undefined,
        badge: driver.currentVehicle?.plate?.toUpperCase(),
        keywords: [
          driver.fullName,
          driver.phone ?? '',
          driver.currentVehicle?.plate ?? '',
        ].filter(Boolean),
      })),
    [drivers],
  );

  const calculation = useMemo(
    () =>
      calculateFreightAndVat({
        weightKg: values.weightKg,
        ratePerKg: values.ratePerKg,
        freightAmount: values.freightAmount,
        vatRate: values.vatRate,
        withholdMode: values.withholdMode,
      }),
    [
      values.weightKg,
      values.ratePerKg,
      values.freightAmount,
      values.vatRate,
      values.withholdMode,
    ],
  );

  const fuelAmountValue = values.fuelAmount ?? 0;
  const fuelVatSummary = useMemo(() => {
    if (fuelAmountValue <= 0) {
      return null;
    }
    return calculateFuelInclusiveVat(
      fuelAmountValue,
      values.fuelInvoiced ? FUEL_VAT_RATE : 0,
    );
  }, [fuelAmountValue, values.fuelInvoiced]);

  const handleSelectCustomer = (option: SearchableSheetOption) => {
    if (isLocked) {
      return;
    }
    const customer = customers.find((item) => item.id === option.value);
    setValues((prev) => ({
      ...prev,
      customerId: option.value,
      routeId: '',
      vatRate: customer?.defaultVatRate ?? prev.vatRate,
      withholdMode: customer?.defaultWithholdMode ?? prev.withholdMode,
      fuelCustomerId:
        !isEditing && !hasCustomFuelCustomer
          ? option.value
          : prev.fuelCustomerId,
    }));
    setValidationError(null);
  };

  const handleSelectRoute = (option: SearchableSheetOption) => {
    const route = routes.find((item) => item.id === option.value);
    if (!route) {
      return;
    }
    setValues((prev) => ({
      ...prev,
      routeId: route.id,
      origin: route.origin,
      destination: route.destination,
      ratePerKg: isLocked
        ? prev.ratePerKg
        : (route.defaultRatePerKg ?? prev.ratePerKg),
      freightAmount: isLocked
        ? prev.freightAmount
        : (route.defaultFreightAmount ?? prev.freightAmount),
      driverBonus: route.defaultDriverBonus ?? prev.driverBonus,
    }));
    setValidationError(null);
  };

  const handleSelectVehicle = (option: SearchableSheetOption) => {
    const vehicle = vehicles.find((item) => item.id === option.value);
    if (!vehicle) {
      return;
    }
    setValues((prev) => ({
      ...prev,
      vehicleId: vehicle.id,
      plateText: vehicle.plate.toUpperCase(),
      driverId:
        prev.driverId || !vehicle.currentDriverId
          ? prev.driverId
          : vehicle.currentDriverId,
    }));
    setValidationError(null);
  };

  const handlePlateInputChange = (rawValue: string) => {
    const upper = rawValue.toLocaleUpperCase('tr-TR');
    const normalizedKey = plateKey(upper);
    const matchedVehicle =
      normalizedKey.length > 0
        ? vehicles.find((item) => plateKey(item.plate) === normalizedKey)
        : undefined;

    setValues((prev) => ({
      ...prev,
      plateText: upper,
      vehicleId: matchedVehicle ? matchedVehicle.id : prev.vehicleId,
      driverId:
        !prev.driverId && matchedVehicle?.currentDriverId
          ? matchedVehicle.currentDriverId
          : prev.driverId,
    }));
    setValidationError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);

    const vehicleId = values.vehicleId.trim() || null;
    const driverId = values.driverId.trim() || null;
    const routeId = values.routeId.trim() || null;

    if (!values.tripDate) {
      setValidationError('Sefer tarihi zorunludur.');
      return;
    }
    if (!values.customerId) {
      setValidationError('Müşteri seçimi zorunludur.');
      return;
    }
    if (!vehicleId) {
      setValidationError(
        'Kayıtlı bir araç seçin veya sistemde tanımlı bir plaka girin.',
      );
      return;
    }
    if (!driverId) {
      setValidationError('Sürücü seçimi zorunludur.');
      return;
    }
    if (values.origin.trim().length < 2 || values.destination.trim().length < 2) {
      setValidationError('Çıkış ve varış noktaları en az 2 karakter olmalıdır.');
      return;
    }

    const fuelAmount = values.fuelAmount;
    const fuelCustomerId =
      (fuelAmount ?? 0) > 0 && values.fuelCustomerId
        ? values.fuelCustomerId
        : null;
    const fuelDocNo = values.fuelDocNo.trim() || null;

    try {
      let saved: TripRecord;

      if (isEditing && trip) {
        const updatePayload: UpdateTripDto = {
          tripDate: values.tripDate,
          vehicleId,
          driverId,
          routeId,
          origin: values.origin.trim(),
          destination: values.destination.trim(),
          waybillNo: values.waybillNo.trim() || null,
          cargoDescription: values.cargoDescription.trim() || null,
          driverBonus: values.driverBonus,
          notes: values.notes.trim() || null,
          ...(!isLocked
            ? {
                customerId: values.customerId,
                weightKg: values.weightKg,
                ratePerKg: values.ratePerKg,
                freightAmount: values.freightAmount,
                vatRate: values.vatRate,
                withholdMode: values.withholdMode,
                fuelAmount,
                fuelCustomerId,
                fuelInvoiced: values.fuelInvoiced,
                fuelDocNo,
                status: values.status,
              }
            : {}),
        };

        saved = await updateTrip.mutateAsync({
          id: trip.id,
          data: updatePayload,
        });
      } else {
        const createPayload: CreateTripDto = {
          tripDate: values.tripDate,
          customerId: values.customerId,
          vehicleId,
          driverId,
          routeId,
          origin: values.origin.trim(),
          destination: values.destination.trim(),
          waybillNo: values.waybillNo.trim() || null,
          cargoDescription: values.cargoDescription.trim() || null,
          weightKg: values.weightKg,
          ratePerKg: values.ratePerKg,
          freightAmount: values.freightAmount,
          vatRate: values.vatRate,
          withholdMode: values.withholdMode,
          driverBonus: values.driverBonus,
          fuelAmount,
          fuelCustomerId,
          fuelInvoiced: values.fuelInvoiced,
          fuelDocNo,
          status: values.status,
          notes: values.notes.trim() || null,
        };

        saved = await createTrip.mutateAsync(createPayload);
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

  const isSubmitting = createTrip.isPending || updateTrip.isPending;
  const mutationError = createTrip.error?.message ?? updateTrip.error?.message ?? null;
  const formError = validationError ?? mutationError;

  const customerLabel =
    selectedCustomer?.name ?? trip?.customerName ?? 'Müşteri seçin';
  const driverLabel =
    selectedDriver?.fullName ??
    selectedDriver?.name ??
    trip?.driverNameSnapshot ??
    'Sürücü seçin';
  const routeLabel = selectedRoute
    ? `${selectedRoute.origin} → ${selectedRoute.destination}`
    : 'Kayıtlı güzergâh seç (opsiyonel)';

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
              <div className="flex items-center gap-2">
                <h2
                  id={titleId}
                  className="truncate text-base font-semibold tracking-tight text-slate-900"
                >
                  {isEditing ? `Sefer Düzenle · ${trip?.tripNo}` : 'Yeni Sefer'}
                </h2>
                {isLocked && (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Faturalı
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {isEditing
                  ? 'Sefer bilgilerini güncelleyin.'
                  : 'Müşteri, araç, sürücü ve navlun bilgilerini girin.'}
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
              {isLocked && (
                <div
                  role="note"
                  className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-3 text-xs text-amber-900"
                >
                  <Lock
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <p>
                    Bu sefer faturalandırıldığı için kilitlidir. Müşteri, navlun
                    tutarları, KDV, tevkifat, yakıt mahsubu ve durum alanları
                    değiştirilemez.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={dateInputId}
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Sefer Tarihi
                    <span className="ml-0.5 text-red-600" aria-hidden="true">
                      *
                    </span>
                  </label>
                  <input
                    id={dateInputId}
                    type="date"
                    required
                    value={values.tripDate}
                    onChange={(event) =>
                      setValues((prev) => ({
                        ...prev,
                        tripDate: event.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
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
                    disabled={isLocked}
                    onClick={() => setActivePicker('customer')}
                    aria-haspopup="dialog"
                    className={clsx(
                      'flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border px-3 text-left text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500',
                      values.customerId
                        ? 'border-slate-300 bg-white text-slate-900 hover:border-slate-400'
                        : 'border-slate-300 bg-white text-slate-400 hover:border-slate-400',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Building2
                        className="h-4 w-4 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                      <span className="truncate">{customerLabel}</span>
                    </span>
                    {isLocked ? (
                      <Lock
                        className="h-4 w-4 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronRight
                        className="h-4 w-4 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Güzergâh
                  </span>
                  <button
                    type="button"
                    onClick={() => setActivePicker('route')}
                    aria-haspopup="dialog"
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                  >
                    <RouteIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="max-w-[200px] truncate">{routeLabel}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={originInputId}
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      Çıkış Noktası
                      <span className="ml-0.5 text-red-600" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <div className="relative flex items-center">
                      <MapPin
                        className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id={originInputId}
                        type="text"
                        required
                        placeholder="Örn. Gebze OSB"
                        value={values.origin}
                        onChange={(event) =>
                          setValues((prev) => ({
                            ...prev,
                            origin: event.target.value,
                          }))
                        }
                        className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor={destinationInputId}
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      Varış Noktası
                      <span className="ml-0.5 text-red-600" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <div className="relative flex items-center">
                      <MapPin
                        className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id={destinationInputId}
                        type="text"
                        required
                        placeholder="Örn. Ankara Kazan"
                        value={values.destination}
                        onChange={(event) =>
                          setValues((prev) => ({
                            ...prev,
                            destination: event.target.value,
                          }))
                        }
                        className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor={plateInputId}
                      className="block text-sm font-medium text-slate-700"
                    >
                      Araç / Plaka
                      <span className="ml-0.5 text-red-600" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setActivePicker('vehicle')}
                      aria-haspopup="dialog"
                      className="text-xs font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
                    >
                      Listeden seç
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative flex flex-1 items-center">
                      <Truck
                        className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id={plateInputId}
                        type="text"
                        autoCapitalize="characters"
                        autoCorrect="off"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="34 ABC 123"
                        value={values.plateText}
                        onChange={(event) =>
                          handlePlateInputChange(event.target.value)
                        }
                        className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 font-mono text-base uppercase tracking-wider text-slate-900 placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setActivePicker('vehicle')}
                      aria-label="Araç seç"
                      aria-haspopup="dialog"
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  {selectedVehicle && (
                    <p className="mt-1 text-xs text-slate-500">
                      Eşleşen araç: {selectedVehicle.plate.toUpperCase()}
                      {selectedVehicle.brand ? ` · ${selectedVehicle.brand}` : ''}
                    </p>
                  )}
                </div>

                <div>
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">
                    Sürücü
                    <span className="ml-0.5 text-red-600" aria-hidden="true">
                      *
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActivePicker('driver')}
                    aria-haspopup="dialog"
                    className={clsx(
                      'flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border border-slate-300 bg-white px-3 text-left text-sm transition-colors duration-150 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                      values.driverId ? 'text-slate-900' : 'text-slate-400',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <User
                        className="h-4 w-4 shrink-0 text-slate-400"
                        aria-hidden="true"
                      />
                      <span className="truncate">{driverLabel}</span>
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
                    htmlFor={waybillInputId}
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    İrsaliye No
                  </label>
                  <input
                    id={waybillInputId}
                    type="text"
                    placeholder="Örn. IRS-2026-00412"
                    value={values.waybillNo}
                    onChange={(event) =>
                      setValues((prev) => ({
                        ...prev,
                        waybillNo: event.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor={cargoInputId}
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Yük Açıklaması
                  </label>
                  <input
                    id={cargoInputId}
                    type="text"
                    placeholder="Örn. Paletli sanayi hammaddesi"
                    value={values.cargoDescription}
                    onChange={(event) =>
                      setValues((prev) => ({
                        ...prev,
                        cargoDescription: event.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>
              </div>

              <div className="space-y-4 rounded-lg border border-slate-200 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Navlun & Vergi
                  </span>
                  {isLocked && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Fatura kilidi aktif
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <TurkishNumberInput
                    label="Ağırlık"
                    value={values.weightKg}
                    onChange={(next) =>
                      setValues((prev) => ({ ...prev, weightKg: next }))
                    }
                    suffix="kg"
                    decimals={2}
                    min={0}
                    disabled={isLocked}
                    placeholder="0"
                  />

                  <TurkishNumberInput
                    label="Birim Fiyat"
                    value={values.ratePerKg}
                    onChange={(next) =>
                      setValues((prev) => ({ ...prev, ratePerKg: next }))
                    }
                    prefix="₺"
                    suffix="/kg"
                    decimals={2}
                    min={0}
                    disabled={isLocked}
                    placeholder="0,00"
                  />

                  <TurkishNumberInput
                    label="Navlun Tutarı"
                    value={values.freightAmount}
                    onChange={(next) =>
                      setValues((prev) => ({ ...prev, freightAmount: next }))
                    }
                    prefix="₺"
                    decimals={2}
                    min={0}
                    disabled={isLocked}
                    placeholder="Otomatik"
                    helperText="Boş bırakılırsa KG × Birim hesaplanır"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <fieldset disabled={isLocked}>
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
                            disabled={isLocked}
                            aria-pressed={isSelected}
                            onClick={() =>
                              setValues((prev) => ({ ...prev, vatRate: rate }))
                            }
                            className={clsx(
                              'min-h-[44px] rounded-md border text-sm font-medium tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:cursor-not-allowed disabled:opacity-50',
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

                  <fieldset disabled={isLocked}>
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
                            disabled={isLocked}
                            aria-pressed={isSelected}
                            onClick={() =>
                              setValues((prev) => ({
                                ...prev,
                                withholdMode: mode,
                              }))
                            }
                            className={clsx(
                              'min-h-[44px] rounded-md border px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:cursor-not-allowed disabled:opacity-50',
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

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <fieldset disabled={isLocked}>
                  <legend className="mb-1.5 block text-sm font-medium text-slate-700">
                    Sefer Durumu
                  </legend>
                  <div className="grid grid-cols-2 gap-1.5">
                    {TRIP_STATUSES.map((statusOption) => {
                      const isSelected = values.status === statusOption;
                      return (
                        <button
                          key={statusOption}
                          type="button"
                          disabled={isLocked}
                          aria-pressed={isSelected}
                          onClick={() =>
                            setValues((prev) => ({
                              ...prev,
                              status: statusOption,
                            }))
                          }
                          className={clsx(
                            'min-h-[44px] rounded-md border px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:cursor-not-allowed disabled:opacity-50',
                            isSelected
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                          )}
                        >
                          {TRIP_STATUS_LABELS[statusOption]}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <TurkishNumberInput
                  label="Şoför Sefer Primi"
                  value={values.driverBonus}
                  onChange={(next) =>
                    setValues((prev) => ({ ...prev, driverBonus: next }))
                  }
                  prefix="₺"
                  decimals={2}
                  min={0}
                  placeholder="0,00"
                />
              </div>

              <div className="space-y-3.5 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <Fuel
                      className="h-3.5 w-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    Sefer Yakıt / Cari Mahsup
                  </span>
                  {isLocked && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Fatura kilidi aktif
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <TurkishNumberInput
                    label="Yakıt Tutarı (₺)"
                    value={values.fuelAmount}
                    onChange={(next) =>
                      setValues((prev) => ({ ...prev, fuelAmount: next }))
                    }
                    prefix="₺"
                    decimals={2}
                    min={0}
                    disabled={isLocked}
                    placeholder="0,00"
                  />

                  <div>
                    <label
                      htmlFor={fuelCustomerSelectId}
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      Yakıt Alınan Cari
                    </label>
                    <select
                      id={fuelCustomerSelectId}
                      disabled={isLocked}
                      value={values.fuelCustomerId}
                      onChange={(event) => {
                        setHasCustomFuelCustomer(true);
                        setValues((prev) => ({
                          ...prev,
                          fuelCustomerId: event.target.value,
                        }));
                      }}
                      className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
                    >
                      <option value="">Cari Düşme Yok / Sadece Masraf</option>
                      {trip?.fuelCustomer &&
                        !customers.some(
                          (item) => item.id === trip.fuelCustomer?.id,
                        ) && (
                          <option value={trip.fuelCustomer.id}>
                            {trip.fuelCustomer.name}
                          </option>
                        )}
                      {customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.name}
                        </option>
                      ))}
                    </select>
                    {customersQuery.isLoading && customers.length === 0 && (
                      <p className="mt-1 text-xs text-slate-500">
                        Cari listesi yükleniyor...
                      </p>
                    )}
                    {customersQuery.error && (
                      <p className="mt-1 text-xs text-red-600">
                        Cariler yüklenemedi.{' '}
                        <button
                          type="button"
                          onClick={() => {
                            void customersQuery.refetch();
                          }}
                          className="font-medium underline underline-offset-2 hover:text-red-700"
                        >
                          Tekrar dene
                        </button>
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
                  <div>
                    <label
                      htmlFor={fuelDocNoInputId}
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      Fiş / Belge No
                    </label>
                    <input
                      id={fuelDocNoInputId}
                      type="text"
                      maxLength={60}
                      disabled={isLocked}
                      placeholder="Örn. #0811"
                      value={values.fuelDocNo}
                      onChange={(event) =>
                        setValues((prev) => ({
                          ...prev,
                          fuelDocNo: event.target.value,
                        }))
                      }
                      className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
                    />
                  </div>

                  <div className="flex min-h-[44px] items-center rounded-md border border-slate-200 bg-white px-3">
                    <label
                      htmlFor={fuelInvoicedInputId}
                      className={clsx(
                        'flex w-full select-none items-center gap-2.5 text-sm font-medium text-slate-700',
                        isLocked
                          ? 'cursor-not-allowed opacity-60'
                          : 'cursor-pointer',
                      )}
                    >
                      <input
                        id={fuelInvoicedInputId}
                        type="checkbox"
                        disabled={isLocked}
                        checked={values.fuelInvoiced}
                        onChange={(event) =>
                          setValues((prev) => ({
                            ...prev,
                            fuelInvoiced: event.target.checked,
                          }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-2 focus:ring-slate-900/20 disabled:cursor-not-allowed"
                      />
                      <span>Faturalı (%20 KDV)</span>
                    </label>
                  </div>
                </div>

                {fuelVatSummary && (
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                    <span>
                      Net Tutar:{' '}
                      <strong className="font-semibold tabular-nums text-slate-900">
                        {formatTry(fuelVatSummary.baseAmount)}
                      </strong>
                    </span>
                    <span>
                      İndirilebilir KDV:{' '}
                      <strong className="font-semibold tabular-nums text-slate-900">
                        {formatTry(fuelVatSummary.vatAmount)}
                      </strong>
                    </span>
                  </div>
                )}
              </div>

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
                  placeholder="Teslimat veya operasyon notu..."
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
              submitLabel={isEditing ? 'Değişiklikleri Kaydet' : 'Seferi Kaydet'}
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
        description="Seferin faturalanacağı cari hesabı seçin."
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
        open={activePicker === 'route'}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setActivePicker(null);
        }}
        title="Güzergâh Seç"
        description="Seçilen güzergâh çıkış, varış ve varsayılan ücretleri doldurur."
        options={routeOptions}
        selectedValue={values.routeId || null}
        onSelect={handleSelectRoute}
        searchPlaceholder="Çıkış veya varış noktası ara..."
        isLoading={routesQuery.isLoading}
        error={routesQuery.error?.message ?? null}
        onRetry={() => {
          void routesQuery.refetch();
        }}
        allowClear
        onClear={() => setValues((prev) => ({ ...prev, routeId: '' }))}
      />

      <SearchableBottomSheet
        open={activePicker === 'vehicle'}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setActivePicker(null);
        }}
        title="Araç Seç"
        description="Plaka, marka veya sürücü adına göre arayın."
        options={vehicleOptions}
        selectedValue={values.vehicleId}
        onSelect={handleSelectVehicle}
        searchPlaceholder="Plaka ara (örn. 34 ABC 123)..."
        isLoading={vehiclesQuery.isLoading}
        error={vehiclesQuery.error?.message ?? null}
        onRetry={() => {
          void vehiclesQuery.refetch();
        }}
      />

      <SearchableBottomSheet
        open={activePicker === 'driver'}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setActivePicker(null);
        }}
        title="Sürücü Seç"
        description="Seferi gerçekleştirecek sürücüyü seçin."
        options={driverOptions}
        selectedValue={values.driverId}
        onSelect={(option) => {
          setValues((prev) => ({ ...prev, driverId: option.value }));
          setValidationError(null);
        }}
        searchPlaceholder="Sürücü adı veya telefon ara..."
        isLoading={driversQuery.isLoading}
        error={driversQuery.error?.message ?? null}
        onRetry={() => {
          void driversQuery.refetch();
        }}
      />
    </>,
    document.body,
  );
}

export default TripFormSheet;
