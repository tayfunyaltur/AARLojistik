import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CreditCard,
  FileText,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  CustomerPaymentDirection,
  EXPENSE_PAYMENT_METHOD_LABELS,
  VAT_RATES,
  WITHHOLD_MODES,
  WITHHOLD_MODE_LABELS,
  WithholdMode,
  type CreateCustomerDto,
  type CreateCustomerPaymentDto,
  type VatRate,
} from '@aar/shared-domain';
import {
  AdaptiveDataView,
  type AdaptiveColumn,
  type AdaptiveRowAction,
} from '../../components/responsive/AdaptiveDataView';
import { TurkishNumberInput } from '../../components/responsive/TurkishNumberInput';
import {
  useCreateCustomer,
  useCustomers,
  useDeleteCustomer,
  useRecordCustomerPayment,
  useUpdateCustomer,
  type CustomerRecord,
} from '../../hooks/use-customers';

type PaymentMethod = CreateCustomerPaymentDto['paymentMethod'];

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  ...EXPENSE_PAYMENT_METHOD_LABELS,
  BANK_TRANSFER: 'Havale / EFT',
  CASH: 'Nakit',
  CHECK: 'Çek',
  PROMISSORY_NOTE: 'Senet',
  OTHER: 'Diğer',
};

const CURRENCY_FORMATTER = new Intl.NumberFormat('tr-TR', {
  style: 'currency',
  currency: 'TRY',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatTry(value: number): string {
  return CURRENCY_FORMATTER.format(value);
}

function getRemainingBalance(customer: CustomerRecord): number {
  if (typeof customer.balance === 'number') {
    return customer.balance;
  }
  const invoiced = customer.totalInvoiced ?? 0;
  const uninvoiced = customer.uninvoicedTripsTotal ?? 0;
  const paid = customer.totalPaid ?? 0;
  return invoiced + uninvoiced - paid;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

interface CustomerFormState {
  name: string;
  phone: string;
  taxOffice: string;
  taxNumber: string;
  email: string;
  address: string;
  paymentTermDays: number | null;
  defaultVatRate: VatRate;
  defaultWithholdMode: WithholdMode;
  notes: string;
  isActive: boolean;
}

function createEmptyCustomerForm(): CustomerFormState {
  return {
    name: '',
    phone: '',
    taxOffice: '',
    taxNumber: '',
    email: '',
    address: '',
    paymentTermDays: 30,
    defaultVatRate: 20,
    defaultWithholdMode: WithholdMode.AUTO,
    notes: '',
    isActive: true,
  };
}

function customerToFormState(customer: CustomerRecord): CustomerFormState {
  let taxOffice = customer.taxOffice ?? '';
  let taxNumber = customer.taxNumber ?? '';
  if (!taxOffice && !taxNumber && customer.taxInfo) {
    const parts = customer.taxInfo.split(' / ');
    if (parts.length >= 2) {
      taxOffice = parts[0].trim();
      taxNumber = parts.slice(1).join(' / ').trim();
    } else {
      taxOffice = customer.taxInfo.trim();
    }
  }

  return {
    name: customer.name,
    phone: customer.phone ?? '',
    taxOffice,
    taxNumber,
    email: customer.email ?? '',
    address: customer.address ?? '',
    paymentTermDays: customer.paymentTermDays ?? 30,
    defaultVatRate: customer.defaultVatRate ?? 20,
    defaultWithholdMode: customer.defaultWithholdMode ?? WithholdMode.AUTO,
    notes: customer.notes ?? customer.note ?? '',
    isActive: customer.isActive ?? true,
  };
}

interface PaymentFormState {
  paymentDate: string;
  amount: number | null;
  paymentMethod: PaymentMethod;
  referenceNo: string;
  notes: string;
}

function createEmptyPaymentForm(): PaymentFormState {
  return {
    paymentDate: todayIsoDate(),
    amount: null,
    paymentMethod: 'BANK_TRANSFER',
    referenceNo: '',
    notes: '',
  };
}

export function CustomersPage() {
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('active');

  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [formState, setFormState] = useState<CustomerFormState>(createEmptyCustomerForm);
  const [formError, setFormError] = useState<string | null>(null);

  const [paymentCustomer, setPaymentCustomer] = useState<CustomerRecord | null>(null);
  const [paymentForm, setPaymentForm] = useState<PaymentFormState>(createEmptyPaymentForm);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [deletingCustomer, setDeletingCustomer] = useState<CustomerRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const customersQuery = useCustomers({
    search: search.trim() || undefined,
    isActive: statusFilter === 'all' ? undefined : statusFilter === 'active',
  });

  const createCustomer = useCreateCustomer();
  const updateCustomer = useUpdateCustomer();
  const deleteCustomer = useDeleteCustomer();
  const recordPayment = useRecordCustomerPayment();

  const customers = customersQuery.data ?? [];

  const totalReceivable = useMemo(
    () => customers.reduce((sum, customer) => sum + Math.max(0, getRemainingBalance(customer)), 0),
    [customers],
  );

  const openCreateModal = () => {
    setEditingCustomer(null);
    setFormState(createEmptyCustomerForm());
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (customer: CustomerRecord) => {
    setEditingCustomer(customer);
    setFormState(customerToFormState(customer));
    setFormError(null);
    setFormOpen(true);
  };

  const openPaymentModal = (customer: CustomerRecord) => {
    setPaymentCustomer(customer);
    setPaymentForm(createEmptyPaymentForm());
    setPaymentError(null);
  };

  const openDeleteDialog = (customer: CustomerRecord) => {
    setDeletingCustomer(customer);
    setDeleteError(null);
  };

  const handleCustomerSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = formState.name.trim();
    if (trimmedName.length < 2) {
      setFormError('Müşteri adı en az 2 karakter olmalıdır.');
      return;
    }

    const payload: CreateCustomerDto = {
      name: trimmedName,
      phone: formState.phone.trim() || null,
      taxOffice: formState.taxOffice.trim() || null,
      taxNumber: formState.taxNumber.trim() || null,
      email: formState.email.trim() || null,
      address: formState.address.trim() || null,
      paymentTermDays: Math.max(0, Math.round(formState.paymentTermDays ?? 0)),
      defaultVatRate: formState.defaultVatRate,
      defaultWithholdMode: formState.defaultWithholdMode,
      notes: formState.notes.trim() || null,
      isActive: formState.isActive,
    };

    setFormError(null);
    try {
      if (editingCustomer) {
        await updateCustomer.mutateAsync({ id: editingCustomer.id, data: payload });
      } else {
        await createCustomer.mutateAsync(payload);
      }
      setFormOpen(false);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Müşteri kaydedilemedi.';
      setFormError(message);
    }
  };

  const handlePaymentSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!paymentCustomer) {
      return;
    }

    if (!paymentForm.amount || paymentForm.amount <= 0) {
      setPaymentError('Tahsilat tutarı sıfırdan büyük olmalıdır.');
      return;
    }

    setPaymentError(null);
    try {
      await recordPayment.mutateAsync({
        customerId: paymentCustomer.id,
        paymentDate: paymentForm.paymentDate,
        amount: paymentForm.amount,
        direction: CustomerPaymentDirection.INCOMING,
        paymentMethod: paymentForm.paymentMethod,
        referenceNo: paymentForm.referenceNo.trim() || null,
        notes: paymentForm.notes.trim() || null,
      });
      setPaymentCustomer(null);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Tahsilat kaydedilemedi.';
      setPaymentError(message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingCustomer) {
      return;
    }
    setDeleteError(null);
    try {
      await deleteCustomer.mutateAsync(deletingCustomer.id);
      setDeletingCustomer(null);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Müşteri silinemedi.';
      setDeleteError(message);
    }
  };

  const columns: ReadonlyArray<AdaptiveColumn<CustomerRecord>> = useMemo(
    () => [
      {
        key: 'name',
        header: 'Müşteri',
        isPrimary: true,
        sortValue: (customer) => customer.name,
        render: (customer) => (
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-900">{customer.name}</span>
            {!customer.isActive && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                Pasif
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'tax',
        header: 'Vergi Bilgisi',
        isSecondary: true,
        sortValue: (customer) => customer.taxNumber ?? '',
        render: (customer) =>
          customer.taxOffice || customer.taxNumber ? (
            <span className="text-xs text-slate-500">
              {[customer.taxOffice, customer.taxNumber].filter(Boolean).join(' / ')}
            </span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          ),
      },
      {
        key: 'phone',
        header: 'Telefon',
        sortValue: (customer) => customer.phone ?? '',
        render: (customer) =>
          customer.phone ? (
            <a
              href={`tel:${customer.phone.replace(/\s+/g, '')}`}
              onClick={(event) => event.stopPropagation()}
              className="inline-flex items-center gap-1.5 text-slate-700 hover:text-slate-900 hover:underline"
            >
              <Phone className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span className="tabular-nums">{customer.phone}</span>
            </a>
          ) : (
            <span className="text-slate-400">—</span>
          ),
      },
      {
        key: 'paymentTermDays',
        header: 'Vade',
        align: 'right',
        sortValue: (customer) => customer.paymentTermDays ?? 0,
        render: (customer) => {
          const paymentTermDays = customer.paymentTermDays ?? 0;
          return (
            <span className="tabular-nums text-slate-600">
              {paymentTermDays > 0 ? `${paymentTermDays} gün` : 'Peşin'}
            </span>
          );
        },
      },
      {
        key: 'balance',
        header: 'Kalan Alacağımız',
        align: 'right',
        sortValue: (customer) => getRemainingBalance(customer),
        render: (customer) => {
          const remaining = getRemainingBalance(customer);
          return (
            <span
              className={clsx(
                'font-semibold tabular-nums',
                remaining > 0
                  ? 'text-red-700'
                  : remaining < 0
                    ? 'text-emerald-700'
                    : 'text-slate-700',
              )}
            >
              {formatTry(remaining)}
            </span>
          );
        },
      },
    ],
    [],
  );

  const actions: ReadonlyArray<AdaptiveRowAction<CustomerRecord>> = useMemo(
    () => [
      {
        id: 'statement',
        label: 'Ekstre',
        icon: <FileText className="h-4 w-4" aria-hidden="true" />,
        onClick: (customer) => navigate(`/customers/${customer.id}/statement`),
      },
      {
        id: 'payment',
        label: 'Tahsilat Ekle',
        icon: <CreditCard className="h-4 w-4" aria-hidden="true" />,
        onClick: openPaymentModal,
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
        onClick: openDeleteDialog,
      },
    ],
    [navigate],
  );

  const isSavingCustomer = createCustomer.isPending || updateCustomer.isPending;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Müşteriler
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Cari hesap bakiyeleri, tahsilat kayıtları ve müşteri ekstreleri
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Yeni Müşteri
        </button>
      </header>

      <section
        aria-label="Müşteri özeti"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      >
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Toplam Müşteri
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">
            {customers.length}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Toplam Kalan Alacağımız
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-red-700">
            {formatTry(totalReceivable)}
          </p>
        </div>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <label htmlFor="customers-search" className="sr-only">
            Müşteri ara
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="customers-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Müşteri adı, telefon veya vergi no..."
            className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>

        <div
          role="group"
          aria-label="Durum filtresi"
          className="inline-flex rounded-md border border-slate-200 bg-white p-0.5"
        >
          {(
            [
              { value: 'active', label: 'Aktif' },
              { value: 'inactive', label: 'Pasif' },
              { value: 'all', label: 'Tümü' },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setStatusFilter(option.value)}
              aria-pressed={statusFilter === option.value}
              className={clsx(
                'min-h-[40px] rounded px-3 text-xs font-medium transition-colors duration-150',
                statusFilter === option.value
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <AdaptiveDataView
        data={customers}
        columns={columns}
        keyExtractor={(customer) => customer.id}
        actions={actions}
        onRowClick={(customer) => navigate(`/customers/${customer.id}/statement`)}
        isLoading={customersQuery.isLoading}
        error={customersQuery.error?.message ?? null}
        onRetry={() => {
          void customersQuery.refetch();
        }}
        defaultSortKey="name"
        caption="Müşteri listesi ve kalan alacak bakiyeleri"
        emptyTitle="Müşteri kaydı bulunamadı"
        emptyDescription={
          search.trim()
            ? 'Arama kriterlerinize uyan müşteri bulunamadı.'
            : 'Henüz kayıtlı müşteri yok. İlk müşteriyi ekleyerek başlayabilirsiniz.'
        }
        emptyAction={
          !search.trim() ? (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Yeni Müşteri Ekle
            </button>
          ) : undefined
        }
      />

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-slate-950/45"
            aria-hidden="true"
            onClick={() => setFormOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-modal-title"
            className="relative z-10 flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-slate-200 bg-white sm:max-w-xl sm:rounded-lg"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2
                id="customer-modal-title"
                className="text-base font-semibold tracking-tight text-slate-900"
              >
                {editingCustomer ? 'Müşteri Düzenle' : 'Yeni Müşteri'}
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
              onSubmit={handleCustomerSubmit}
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
                <label
                  htmlFor="customer-name"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Müşteri Unvanı <span className="text-red-600">*</span>
                </label>
                <input
                  id="customer-name"
                  type="text"
                  required
                  value={formState.name}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, name: event.target.value }))
                  }
                  placeholder="Örn: Marmara Çelik Sanayi A.Ş."
                  className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="customer-phone"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Telefon
                  </label>
                  <input
                    id="customer-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={formState.phone}
                    onChange={(event) =>
                      setFormState((prev) => ({ ...prev, phone: event.target.value }))
                    }
                    placeholder="0532 000 00 00"
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="customer-email"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    E-posta
                  </label>
                  <input
                    id="customer-email"
                    type="email"
                    value={formState.email}
                    onChange={(event) =>
                      setFormState((prev) => ({ ...prev, email: event.target.value }))
                    }
                    placeholder="muhasebe@firma.com.tr"
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="customer-tax-office"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Vergi Dairesi
                  </label>
                  <input
                    id="customer-tax-office"
                    type="text"
                    value={formState.taxOffice}
                    onChange={(event) =>
                      setFormState((prev) => ({ ...prev, taxOffice: event.target.value }))
                    }
                    placeholder="Gebze V.D."
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="customer-tax-number"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Vergi / TC No
                  </label>
                  <input
                    id="customer-tax-number"
                    type="text"
                    inputMode="numeric"
                    value={formState.taxNumber}
                    onChange={(event) =>
                      setFormState((prev) => ({ ...prev, taxNumber: event.target.value }))
                    }
                    placeholder="1234567890"
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <TurkishNumberInput
                  id="customer-payment-term"
                  label="Vade (Gün)"
                  value={formState.paymentTermDays}
                  onChange={(value) =>
                    setFormState((prev) => ({ ...prev, paymentTermDays: value }))
                  }
                  decimals={0}
                  min={0}
                  max={365}
                  placeholder="30"
                />

                <div>
                  <label
                    htmlFor="customer-vat-rate"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Varsayılan KDV
                  </label>
                  <select
                    id="customer-vat-rate"
                    value={formState.defaultVatRate}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        defaultVatRate: Number(event.target.value) as VatRate,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  >
                    {VAT_RATES.map((rate) => (
                      <option key={rate} value={rate}>
                        %{rate}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="customer-withhold-mode"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Tevkifat
                  </label>
                  <select
                    id="customer-withhold-mode"
                    value={formState.defaultWithholdMode}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        defaultWithholdMode: event.target.value as WithholdMode,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  >
                    {WITHHOLD_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {WITHHOLD_MODE_LABELS[mode]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="customer-address"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Adres
                </label>
                <textarea
                  id="customer-address"
                  rows={2}
                  value={formState.address}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, address: event.target.value }))
                  }
                  placeholder="Organize Sanayi Bölgesi, Kocaeli"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                />
              </div>

              <div>
                <label
                  htmlFor="customer-notes"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Notlar
                </label>
                <textarea
                  id="customer-notes"
                  rows={2}
                  value={formState.notes}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, notes: event.target.value }))
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="customer-active"
                  type="checkbox"
                  checked={formState.isActive}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, isActive: event.target.checked }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <label htmlFor="customer-active" className="text-sm text-slate-700">
                  Aktif müşteri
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
                  disabled={isSavingCustomer}
                  className="inline-flex min-h-[44px] items-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {isSavingCustomer
                    ? 'Kaydediliyor...'
                    : editingCustomer
                      ? 'Güncelle'
                      : 'Kaydet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {paymentCustomer && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-slate-950/45"
            aria-hidden="true"
            onClick={() => setPaymentCustomer(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-modal-title"
            className="relative z-10 w-full rounded-t-2xl border border-slate-200 bg-white sm:max-w-md sm:rounded-lg"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="min-w-0">
                <h2
                  id="payment-modal-title"
                  className="text-base font-semibold tracking-tight text-slate-900"
                >
                  Tahsilat Ekle
                </h2>
                <p className="truncate text-xs text-slate-500">{paymentCustomer.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentCustomer(null)}
                aria-label="Kapat"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handlePaymentSubmit} className="space-y-4 px-5 py-4">
              <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
                <span className="text-slate-600">Güncel Kalan Alacak</span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {formatTry(getRemainingBalance(paymentCustomer))}
                </span>
              </div>

              {paymentError && (
                <div
                  role="alert"
                  className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
                >
                  {paymentError}
                </div>
              )}

              <TurkishNumberInput
                id="payment-amount"
                label="Tahsilat Tutarı"
                required
                suffix="TL"
                min={0.01}
                value={paymentForm.amount}
                onChange={(value) =>
                  setPaymentForm((prev) => ({ ...prev, amount: value }))
                }
                placeholder="0,00"
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="payment-date"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Tarih <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="payment-date"
                    type="date"
                    required
                    value={paymentForm.paymentDate}
                    onChange={(event) =>
                      setPaymentForm((prev) => ({
                        ...prev,
                        paymentDate: event.target.value,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="payment-method"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Ödeme Yöntemi
                  </label>
                  <select
                    id="payment-method"
                    value={paymentForm.paymentMethod}
                    onChange={(event) =>
                      setPaymentForm((prev) => ({
                        ...prev,
                        paymentMethod: event.target.value as PaymentMethod,
                      }))
                    }
                    className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  >
                    {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map(
                      (method) => (
                        <option key={method} value={method}>
                          {PAYMENT_METHOD_LABELS[method]}
                        </option>
                      ),
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="payment-reference"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Dekont / Referans No
                </label>
                <input
                  id="payment-reference"
                  type="text"
                  value={paymentForm.referenceNo}
                  onChange={(event) =>
                    setPaymentForm((prev) => ({
                      ...prev,
                      referenceNo: event.target.value,
                    }))
                  }
                  placeholder="EFT-2026-0412"
                  className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                />
              </div>

              <div>
                <label
                  htmlFor="payment-notes"
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Açıklama
                </label>
                <input
                  id="payment-notes"
                  type="text"
                  value={paymentForm.notes}
                  onChange={(event) =>
                    setPaymentForm((prev) => ({ ...prev, notes: event.target.value }))
                  }
                  placeholder="Kasım ayı nakliye tahsilatı"
                  className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setPaymentCustomer(null)}
                  className="inline-flex min-h-[44px] items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={recordPayment.isPending}
                  className="inline-flex min-h-[44px] items-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {recordPayment.isPending ? 'Kaydediliyor...' : 'Tahsilatı Kaydet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/45"
            aria-hidden="true"
            onClick={() => setDeletingCustomer(null)}
          />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-customer-title"
            className="relative z-10 w-full max-w-md rounded-lg border border-slate-200 bg-white p-5"
          >
            <h2
              id="delete-customer-title"
              className="text-base font-semibold tracking-tight text-slate-900"
            >
              Müşteriyi Sil
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              <strong className="font-semibold text-slate-900">
                {deletingCustomer.name}
              </strong>{' '}
              kaydını silmek istediğinize emin misiniz? Bu müşteriye bağlı tüm güzergahlar,
              seferler, faturalar ve tahsilat kayıtları da kalıcı olarak silinecektir. Bu
              işlem geri alınamaz.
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
                onClick={() => setDeletingCustomer(null)}
                className="inline-flex min-h-[44px] items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={deleteCustomer.isPending}
                onClick={() => {
                  void handleConfirmDelete();
                }}
                className="inline-flex min-h-[44px] items-center rounded-md bg-red-700 px-4 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                {deleteCustomer.isPending ? 'Siliniyor...' : 'Sil'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default CustomersPage;
