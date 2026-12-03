import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Building2,
  ChevronDown,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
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
import { useCustomers } from '../../hooks/use-customers';
import {
  useCreateRoute,
  useDeleteRoute,
  useRoutes,
  useUpdateRoute,
  type CreateRoutePayload,
  type RouteRecord,
} from '../../hooks/use-routes';

const CURRENCY_FORMATTER = new Intl.NumberFormat('tr-TR', {
  style: 'currency',
  currency: 'TRY',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const RATE_FORMATTER = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

function formatTry(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return '—';
  }
  return CURRENCY_FORMATTER.format(value);
}

interface RouteFormState {
  customerId: string;
  origin: string;
  destination: string;
  distanceKm: number | null;
  defaultRatePerKg: number | null;
  defaultFreightAmount: number | null;
  defaultDriverBonus: number | null;
  notes: string;
  isActive: boolean;
}

function createEmptyRouteForm(defaultCustomerId = ''): RouteFormState {
  return {
    customerId: defaultCustomerId,
    origin: '',
    destination: '',
    distanceKm: null,
    defaultRatePerKg: null,
    defaultFreightAmount: null,
    defaultDriverBonus: null,
    notes: '',
    isActive: true,
  };
}

function routeToFormState(route: RouteRecord): RouteFormState {
  const rate =
    route.defaultRatePerKg ?? (route.ratePerKg != null ? Number(route.ratePerKg) : null);
  return {
    customerId: route.customerId ?? '',
    origin: route.origin ?? route.fromLocation ?? '',
    destination: route.destination ?? route.toLocation ?? '',
    distanceKm: route.distanceKm ?? null,
    defaultRatePerKg: rate !== null && !Number.isNaN(rate) ? rate : null,
    defaultFreightAmount: route.defaultFreightAmount ?? null,
    defaultDriverBonus: route.defaultDriverBonus ?? null,
    notes: route.notes ?? '',
    isActive: route.isActive ?? true,
  };
}

export function RoutesPage() {
  const [filterCustomerId, setFilterCustomerId] = useState<string>('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [formCustomerSheetOpen, setFormCustomerSheetOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState<RouteRecord | null>(null);
  const [formState, setFormState] = useState<RouteFormState>(() =>
    createEmptyRouteForm(),
  );
  const [formError, setFormError] = useState<string | null>(null);

  const [deletingRoute, setDeletingRoute] = useState<RouteRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const customersQuery = useCustomers({ isActive: true });
  const routesQuery = useRoutes(filterCustomerId || undefined, {
    search: search.trim() || undefined,
  });

  const createRoute = useCreateRoute();
  const updateRoute = useUpdateRoute();
  const deleteRoute = useDeleteRoute();

  const customers = customersQuery.data ?? [];
  const routes = routesQuery.data ?? [];

  const customerMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const customer of customers) {
      map.set(customer.id, customer.name);
    }
    return map;
  }, [customers]);

  const customerOptions: ReadonlyArray<SearchableSheetOption> = useMemo(
    () =>
      customers.map((customer) => ({
        value: customer.id,
        label: customer.name,
        subtitle: customer.taxOffice ?? undefined,
        meta: customer.phone ?? undefined,
      })),
    [customers],
  );

  const selectedFilterCustomerName = filterCustomerId
    ? customerMap.get(filterCustomerId) ?? 'Seçili Müşteri'
    : 'Tüm Müşteriler';

  const selectedFormCustomerName = formState.customerId
    ? customerMap.get(formState.customerId) ?? 'Seçili Müşteri'
    : 'Müşteri seçin (isteğe bağlı)';

  const openCreateModal = () => {
    setEditingRoute(null);
    setFormState(createEmptyRouteForm(filterCustomerId));
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (route: RouteRecord) => {
    setEditingRoute(route);
    setFormState(routeToFormState(route));
    setFormError(null);
    setFormOpen(true);
  };

  const openDeleteDialog = (route: RouteRecord) => {
    setDeletingRoute(route);
    setDeleteError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const origin = formState.origin.trim();
    const destination = formState.destination.trim();

    if (origin.length < 2 || destination.length < 2) {
      setFormError('Çıkış ve varış noktaları en az 2 karakter olmalıdır.');
      return;
    }

    const payload: CreateRoutePayload = {
      customerId: formState.customerId || undefined,
      origin,
      destination,
      distanceKm: formState.distanceKm,
      defaultRatePerKg: formState.defaultRatePerKg,
      defaultFreightAmount: formState.defaultFreightAmount,
      defaultDriverBonus: formState.defaultDriverBonus,
      notes: formState.notes.trim() || null,
      isActive: formState.isActive,
    };

    setFormError(null);
    try {
      if (editingRoute) {
        await updateRoute.mutateAsync({ id: editingRoute.id, data: payload });
      } else {
        await createRoute.mutateAsync(payload);
      }
      setFormOpen(false);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Güzergah kaydedilemedi.';
      setFormError(message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingRoute) {
      return;
    }
    setDeleteError(null);
    try {
      await deleteRoute.mutateAsync(deletingRoute.id);
      setDeletingRoute(null);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Güzergah silinemedi.';
      setDeleteError(message);
    }
  };

  const columns: ReadonlyArray<AdaptiveColumn<RouteRecord>> = useMemo(
    () => [
      {
        key: 'route',
        header: 'Güzergah',
        isPrimary: true,
        sortValue: (route) =>
          `${route.origin ?? route.fromLocation ?? ''} ${route.destination ?? route.toLocation ?? ''}`,
        render: (route) => (
          <div className="flex items-center gap-1.5 font-medium text-slate-900">
            <span>{route.origin ?? route.fromLocation ?? ''}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span>{route.destination ?? route.toLocation ?? ''}</span>
            {route.isActive === false && (
              <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                Pasif
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'customer',
        header: 'Müşteri',
        isSecondary: true,
        sortValue: (route) =>
          route.customerName ??
          (route.customerId ? customerMap.get(route.customerId) ?? '' : ''),
        render: (route) => {
          const name =
            route.customerName ??
            (route.customerId ? customerMap.get(route.customerId) : null);
          return name ? (
            <span className="text-slate-700">{name}</span>
          ) : (
            <span className="text-xs text-slate-400">Genel Tarife</span>
          );
        },
      },
      {
        key: 'distanceKm',
        header: 'Mesafe',
        align: 'right',
        sortValue: (route) => route.distanceKm ?? 0,
        render: (route) =>
          route.distanceKm !== null && route.distanceKm !== undefined ? (
            <span className="tabular-nums text-slate-600">{route.distanceKm} km</span>
          ) : (
            <span className="text-slate-400">—</span>
          ),
      },
      {
        key: 'defaultRatePerKg',
        header: 'Birim Fiyat (TL/kg)',
        align: 'right',
        sortValue: (route) => {
          const rate =
            route.defaultRatePerKg ??
            (route.ratePerKg != null ? Number(route.ratePerKg) : null);
          return rate !== null && !Number.isNaN(rate) ? rate : 0;
        },
        render: (route) => {
          const rate =
            route.defaultRatePerKg ??
            (route.ratePerKg != null ? Number(route.ratePerKg) : null);
          return rate !== null && !Number.isNaN(rate) ? (
            <span className="font-semibold tabular-nums text-slate-900">
              {RATE_FORMATTER.format(rate)} TL/kg
            </span>
          ) : (
            <span className="text-slate-400">—</span>
          );
        },
      },
      {
        key: 'defaultFreightAmount',
        header: 'Sabit Navlun',
        align: 'right',
        sortValue: (route) => route.defaultFreightAmount ?? 0,
        render: (route) => (
          <span className="tabular-nums text-slate-700">
            {formatTry(route.defaultFreightAmount)}
          </span>
        ),
      },
      {
        key: 'defaultDriverBonus',
        header: 'Sürücü Primi',
        align: 'right',
        sortValue: (route) => route.defaultDriverBonus ?? 0,
        render: (route) => (
          <span className="tabular-nums text-slate-700">
            {formatTry(route.defaultDriverBonus)}
          </span>
        ),
      },
    ],
    [customerMap],
  );

  const actions: ReadonlyArray<AdaptiveRowAction<RouteRecord>> = useMemo(
    () => [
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
        onClick: openDeleteDialog,
      },
    ],
    [],
  );

  const isSaving = createRoute.isPending || updateRoute.isPending;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Güzergah Tarifeleri
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Müşteri bazlı kg birim fiyatları, sabit navlun ve sürücü primi tanımları
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Yeni Güzergah
        </button>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={() => setFilterSheetOpen(true)}
          aria-label="Müşteri filtresi seç"
          className={clsx(
            'inline-flex min-h-[44px] items-center justify-between gap-2 rounded-md border bg-white px-3.5 text-sm font-medium transition-colors duration-150 hover:bg-slate-50 sm:min-w-[240px]',
            filterCustomerId
              ? 'border-slate-900 text-slate-900'
              : 'border-slate-300 text-slate-700',
          )}
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            <Building2 className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="truncate">{selectedFilterCustomerName}</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        </button>

        <div className="relative flex-1 sm:max-w-sm">
          <label htmlFor="routes-search" className="sr-only">
            Güzergah ara
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="routes-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Çıkış veya varış şehri ara..."
            className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>
      </div>

      <AdaptiveDataView
        data={routes}
        columns={columns}
        keyExtractor={(route) => route.id}
        actions={actions}
        isLoading={routesQuery.isLoading}
        error={routesQuery.error?.message ?? null}
        onRetry={() => {
          void routesQuery.refetch();
        }}
        defaultSortKey="route"
        caption="Müşteri bazlı güzergah tarifeleri"
        emptyTitle="Güzergah tarifesi bulunamadı"
        emptyDescription={
          filterCustomerId
            ? 'Seçili müşteri için kayıtlı güzergah tarifesi yok.'
            : 'Henüz güzergah tarifesi tanımlanmamış.'
        }
        emptyAction={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Güzergah Ekle
          </button>
        }
      />

      <SearchableBottomSheet
        open={filterSheetOpen}
        onOpenChange={setFilterSheetOpen}
        title="Müşteri Filtresi"
        description="Tarifelerini görüntülemek istediğiniz müşteriyi seçin"
        options={customerOptions}
        selectedValue={filterCustomerId || null}
        onSelect={(option) => setFilterCustomerId(option.value)}
        searchPlaceholder="Müşteri ara..."
        isLoading={customersQuery.isLoading}
        error={customersQuery.error?.message ?? null}
        onRetry={() => {
          void customersQuery.refetch();
        }}
        allowClear
        onClear={() => setFilterCustomerId('')}
        clearLabel="Tüm Müşterileri Göster"
      />

      {formOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-slate-950/45"
            aria-hidden="true"
            onClick={() => setFormOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="route-modal-title"
            className="relative z-10 flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-slate-200 bg-white sm:max-w-lg sm:rounded-lg"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2
                id="route-modal-title"
                className="text-base font-semibold tracking-tight text-slate-900"
              >
                {editingRoute ? 'Güzergah Tarifesini Düzenle' : 'Yeni Güzergah Tarifesi'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Kapat"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
            >
              {formError && (
                <div
                  role="alert"
                  className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
                >
                  {formError}
                </div>
              )}

              <div>
                <span className="mb-1.5 block text-sm font-medium text-slate-700">
                  Müşteri
                </span>
                <button
                  type="button"
                  onClick={() => setFormCustomerSheetOpen(true)}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-md border border-slate-300 bg-white px-3 text-left text-sm text-slate-900 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                >
                  <span
                    className={clsx(
                      'truncate',
                      !formState.customerId && 'text-slate-400',
                    )}
                  >
                    {selectedFormCustomerName}
                  </span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="route-origin"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Çıkış Noktası <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="route-origin"
                    type="text"
                    required
                    value={formState.origin}
                    onChange={(event) =>
                      setFormState((prev) => ({ ...prev, origin: event.target.value }))
                    }
                    placeholder="Örn: Gebze"
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="route-destination"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Varış Noktası <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="route-destination"
                    type="text"
                    required
                    value={formState.destination}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        destination: event.target.value,
                      }))
                    }
                    placeholder="Örn: Ankara"
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TurkishNumberInput
                  id="route-rate-per-kg"
                  label="Birim Fiyat (rate_per_kg)"
                  value={formState.defaultRatePerKg}
                  onChange={(value) =>
                    setFormState((prev) => ({ ...prev, defaultRatePerKg: value }))
                  }
                  decimals={4}
                  min={0}
                  suffix="TL/kg"
                  placeholder="0,0000"
                />

                <TurkishNumberInput
                  id="route-distance"
                  label="Mesafe"
                  value={formState.distanceKm}
                  onChange={(value) =>
                    setFormState((prev) => ({ ...prev, distanceKm: value }))
                  }
                  decimals={0}
                  min={0}
                  suffix="km"
                  placeholder="450"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TurkishNumberInput
                  id="route-freight"
                  label="Sabit Navlun"
                  value={formState.defaultFreightAmount}
                  onChange={(value) =>
                    setFormState((prev) => ({ ...prev, defaultFreightAmount: value }))
                  }
                  decimals={2}
                  min={0}
                  suffix="TL"
                  placeholder="0,00"
                />

                <TurkishNumberInput
                  id="route-driver-bonus"
                  label="Sürücü Primi"
                  value={formState.defaultDriverBonus}
                  onChange={(value) =>
                    setFormState((prev) => ({ ...prev, defaultDriverBonus: value }))
                  }
                  decimals={2}
                  min={0}
                  suffix="TL"
                  placeholder="0,00"
                />
              </div>

              <div>
                <label
                  htmlFor="route-notes"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Notlar
                </label>
                <textarea
                  id="route-notes"
                  rows={2}
                  value={formState.notes}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, notes: event.target.value }))
                  }
                  placeholder="Rampa bekleme veya tonaj koşulu"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="route-active"
                  type="checkbox"
                  checked={formState.isActive}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, isActive: event.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <label htmlFor="route-active" className="text-sm text-slate-700">
                  Aktif tarife
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="inline-flex min-h-[44px] items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex min-h-[44px] items-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {isSaving ? 'Kaydediliyor...' : editingRoute ? 'Güncelle' : 'Kaydet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <SearchableBottomSheet
        open={formCustomerSheetOpen}
        onOpenChange={setFormCustomerSheetOpen}
        title="Müşteri Seç"
        description="Güzergah tarifesinin bağlı olacağı müşteriyi seçin"
        options={customerOptions}
        selectedValue={formState.customerId || null}
        onSelect={(option) =>
          setFormState((prev) => ({ ...prev, customerId: option.value }))
        }
        searchPlaceholder="Müşteri ara..."
        isLoading={customersQuery.isLoading}
        error={customersQuery.error?.message ?? null}
        onRetry={() => {
          void customersQuery.refetch();
        }}
        allowClear
        onClear={() => setFormState((prev) => ({ ...prev, customerId: '' }))}
        clearLabel="Genel Tarife Yap"
      />

      {deletingRoute && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/45"
            aria-hidden="true"
            onClick={() => setDeletingRoute(null)}
          />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-route-title"
            className="relative z-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-5"
          >
            <h2
              id="delete-route-title"
              className="text-base font-semibold tracking-tight text-slate-900"
            >
              Güzergah Tarifesini Sil
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              <strong className="font-semibold text-slate-900">
                {deletingRoute.origin ?? deletingRoute.fromLocation ?? ''} —{' '}
                {deletingRoute.destination ?? deletingRoute.toLocation ?? ''}
              </strong>{' '}
              tarifesini silmek istediğinize emin misiniz?
            </p>

            {deleteError && (
              <div
                role="alert"
                className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
              >
                {deleteError}
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingRoute(null)}
                className="inline-flex min-h-[44px] items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={deleteRoute.isPending}
                onClick={() => {
                  void handleConfirmDelete();
                }}
                className="inline-flex min-h-[44px] items-center rounded-md bg-red-700 px-4 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                {deleteRoute.isPending ? 'Siliniyor...' : 'Sil'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default RoutesPage;
