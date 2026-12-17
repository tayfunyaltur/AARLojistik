import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  CreateCustomerDto,
  CreateCustomerPaymentDto,
  CustomerPaymentDirection,
  CustomerPaymentMethod,
  CustomerQueryDto,
  CustomerType,
  UpdateCustomerDto,
  VatRate,
  WithholdMode,
} from '@aar/shared-domain';
import { apiClient, normalizeApiError, type ApiError } from '../lib/api-client';

export interface CustomerRecord {
  id: string;
  name: string;
  cariType?: CustomerType;
  taxInfo?: string | null;
  taxOffice?: string | null;
  taxNumber?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  paymentTermDays?: number;
  defaultVatRate?: VatRate;
  defaultWithholdMode?: WithholdMode;
  note?: string | null;
  notes?: string | null;
  isActive?: boolean;
  balance?: number;
  remainingReceivable?: number;
  remainingPayable?: number;
  invoicesNet?: number;
  completedUninvoicedTripsNet?: number;
  totalDebit?: number;
  totalCredit?: number;
  totalInvoiced?: number;
  totalPaid?: number;
  uninvoicedTripsTotal?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type Customer = CustomerRecord;
export type CustomerWithBalance = CustomerRecord;

export type CustomerFilters = Partial<CustomerQueryDto>;

export interface UpdateCustomerVariables {
  id: string;
  data: UpdateCustomerDto;
}

export interface CustomerStatementRange {
  dateFrom?: string;
  dateTo?: string;
}

export type CustomerStatementEntryType =
  | 'INVOICE'
  | 'TRIP'
  | 'PAYMENT'
  | 'EXPENSE'
  | 'OUTGOING_PAYMENT';

export interface CustomerStatementEntry {
  id?: string;
  date: string;
  entryType?: CustomerStatementEntryType;
  description: string;
  documentNo?: string;
  vehiclePlate?: string;
  debit: number;
  credit: number;
  balance: number;
  paymentMethod?: CustomerPaymentMethod | null;
  direction?: CustomerPaymentDirection | null;
}

export interface CustomerStatement {
  customerId: string;
  customerName: string;
  cariType: CustomerType;
  taxNumber?: string | null;
  periodStart?: string;
  periodEnd?: string;
  openingBalance: number;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  remainingReceivable?: number;
  remainingPayable?: number;
  entries: CustomerStatementEntry[];
}

export type RecordCustomerPaymentPayload = Omit<
  CreateCustomerPaymentDto,
  'direction' | 'paymentMethod'
> & {
  direction?: CustomerPaymentDirection;
  paymentMethod?: CustomerPaymentMethod;
  note?: string | null;
};

export interface CustomerPaymentRecord {
  id: string;
  customerId: string;
  invoiceId?: string | null;
  paymentDate: string;
  amount: number;
  direction?: CustomerPaymentDirection;
  paymentMethod: CustomerPaymentMethod;
  referenceNo?: string | null;
  note?: string | null;
  notes?: string | null;
  createdAt?: string;
}

export interface DeleteCustomerPaymentVariables {
  customerId: string;
  paymentId: string;
}

type CustomersResponsePayload =
  | CustomerRecord[]
  | { items: CustomerRecord[] }
  | { data: CustomerRecord[] };

function extractCustomers(payload: CustomersResponsePayload): CustomerRecord[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  return 'items' in payload ? payload.items : payload.data;
}

interface RawCustomerStatementCustomer {
  id?: string;
  name?: string | null;
  cariType?: CustomerType | null;
  phone?: string | null;
  taxInfo?: string | null;
  taxNumber?: string | null;
  note?: string | null;
}

interface RawCustomerStatementRow {
  id?: string;
  type?: CustomerStatementEntryType | null;
  entryType?: CustomerStatementEntryType | null;
  date?: string | null;
  referenceNo?: string | null;
  documentNo?: string | null;
  vehiclePlate?: string | null;
  description?: string | null;
  debit?: number | string | null;
  credit?: number | string | null;
  runningBalance?: number | string | null;
  balance?: number | string | null;
  paymentMethod?: CustomerPaymentMethod | null;
  direction?: CustomerPaymentDirection | null;
}

export interface RawCustomerStatement {
  customerId?: string;
  customerName?: string | null;
  cariType?: CustomerType | null;
  taxNumber?: string | null;
  customer?: RawCustomerStatementCustomer | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  dateRange?: {
    from?: string | null;
    to?: string | null;
  } | null;
  openingBalance?: number | string | null;
  totalDebit?: number | string | null;
  totalCredit?: number | string | null;
  balance?: number | string | null;
  closingBalance?: number | string | null;
  remainingReceivable?: number | string | null;
  remainingPayable?: number | string | null;
  rows?: RawCustomerStatementRow[] | null;
  entries?: RawCustomerStatementRow[] | null;
}

function toOptionalFiniteNumber(value: number | string | null | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

function toFiniteNumber(value: number | string | null | undefined, fallback = 0): number {
  return toOptionalFiniteNumber(value) ?? fallback;
}

export function normalizeCustomerStatement(
  raw: RawCustomerStatement,
  fallbackCustomerId = '',
): CustomerStatement {
  const openingBalance = toFiniteNumber(raw.openingBalance, 0);
  const totalDebit = toFiniteNumber(raw.totalDebit, 0);
  const totalCredit = toFiniteNumber(raw.totalCredit, 0);
  const closingBalance =
    toOptionalFiniteNumber(raw.balance) ??
    toOptionalFiniteNumber(raw.closingBalance) ??
    openingBalance + totalDebit - totalCredit;

  const remainingReceivable = toOptionalFiniteNumber(raw.remainingReceivable);
  const remainingPayable = toOptionalFiniteNumber(raw.remainingPayable);
  const sourceRows = raw.rows ?? raw.entries ?? [];

  const entries: CustomerStatementEntry[] = sourceRows.map((row) => ({
    ...(row.id !== undefined ? { id: row.id } : {}),
    date: row.date ?? '',
    entryType: row.type ?? row.entryType ?? undefined,
    description: row.description ?? '',
    documentNo: row.referenceNo ?? row.documentNo ?? undefined,
    vehiclePlate: row.vehiclePlate ?? undefined,
    debit: toFiniteNumber(row.debit, 0),
    credit: toFiniteNumber(row.credit, 0),
    balance: toFiniteNumber(row.runningBalance ?? row.balance, 0),
    ...(row.paymentMethod !== undefined ? { paymentMethod: row.paymentMethod } : {}),
    ...(row.direction !== undefined ? { direction: row.direction } : {}),
  }));

  return {
    customerId: raw.customer?.id ?? raw.customerId ?? fallbackCustomerId,
    customerName: raw.customer?.name ?? raw.customerName ?? '',
    cariType: raw.customer?.cariType ?? raw.cariType ?? 'MUSTERI',
    taxNumber: raw.customer?.taxInfo ?? raw.customer?.taxNumber ?? raw.taxNumber ?? null,
    periodStart: raw.periodStart ?? raw.dateRange?.from ?? undefined,
    periodEnd: raw.periodEnd ?? raw.dateRange?.to ?? undefined,
    openingBalance,
    totalDebit,
    totalCredit,
    closingBalance,
    ...(remainingReceivable !== undefined ? { remainingReceivable } : {}),
    ...(remainingPayable !== undefined ? { remainingPayable } : {}),
    entries,
  };
}

function buildCustomerParams(
  filters?: CustomerFilters,
): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = {};
  if (!filters) {
    return params;
  }
  if (filters.search) {
    params.search = filters.search;
  }
  if (filters.cariType) {
    params.cariType = filters.cariType;
  }
  if (filters.isActive !== undefined) {
    params.isActive = filters.isActive;
  }
  if (filters.page !== undefined) {
    params.page = filters.page;
  }
  if (filters.limit !== undefined) {
    params.limit = filters.limit;
  }
  return params;
}

function buildStatementParams(range?: CustomerStatementRange): Record<string, string> {
  const params: Record<string, string> = {};
  if (!range) {
    return params;
  }
  if (range.dateFrom) {
    params.dateFrom = range.dateFrom;
  }
  if (range.dateTo) {
    params.dateTo = range.dateTo;
  }
  return params;
}

export const customerKeys = {
  all: ['customers'] as const,
  lists: () => [...customerKeys.all, 'list'] as const,
  list: (filters?: CustomerFilters) => [...customerKeys.lists(), filters ?? {}] as const,
  detail: (id: string) => [...customerKeys.all, 'detail', id] as const,
  statement: (id: string, range?: CustomerStatementRange) =>
    [...customerKeys.detail(id), 'statement', range ?? {}] as const,
};

async function invalidateCustomerDependents(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: customerKeys.all }),
    queryClient.invalidateQueries({ queryKey: ['routes'] }),
    queryClient.invalidateQueries({ queryKey: ['trips'] }),
    queryClient.invalidateQueries({ queryKey: ['invoices'] }),
    queryClient.invalidateQueries({ queryKey: ['expenses'] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    queryClient.invalidateQueries({ queryKey: ['reports'] }),
  ]);
}

async function invalidatePaymentDependents(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: customerKeys.all }),
    queryClient.invalidateQueries({ queryKey: ['invoices'] }),
    queryClient.invalidateQueries({ queryKey: ['expenses'] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    queryClient.invalidateQueries({ queryKey: ['reports'] }),
  ]);
}

export function useCustomers(
  filters?: CustomerFilters,
): UseQueryResult<CustomerRecord[], ApiError> {
  return useQuery<CustomerRecord[], ApiError>({
    queryKey: customerKeys.list(filters),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<CustomersResponsePayload>('/customers', {
          params: buildCustomerParams(filters),
          signal,
        });
        return extractCustomers(response.data);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
  });
}

export function useCreateCustomer(): UseMutationResult<
  CustomerRecord,
  ApiError,
  CreateCustomerDto
> {
  const queryClient = useQueryClient();

  return useMutation<CustomerRecord, ApiError, CreateCustomerDto>({
    mutationFn: async (payload) => {
      try {
        const response = await apiClient.post<CustomerRecord>('/customers', payload);
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateCustomerDependents(queryClient);
    },
  });
}

export function useUpdateCustomer(): UseMutationResult<
  CustomerRecord,
  ApiError,
  UpdateCustomerVariables
> {
  const queryClient = useQueryClient();

  return useMutation<CustomerRecord, ApiError, UpdateCustomerVariables>({
    mutationFn: async ({ id, data }) => {
      try {
        const response = await apiClient.patch<CustomerRecord>(`/customers/${id}`, data);
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateCustomerDependents(queryClient);
    },
  });
}

export function useDeleteCustomer(): UseMutationResult<void, ApiError, string> {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: async (id) => {
      try {
        await apiClient.delete(`/customers/${id}`);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateCustomerDependents(queryClient);
    },
  });
}

export function useCustomerStatement(
  id: string | undefined,
  range?: CustomerStatementRange,
): UseQueryResult<CustomerStatement, ApiError> {
  return useQuery<CustomerStatement, ApiError>({
    queryKey: customerKeys.statement(id ?? '', range),
    enabled: Boolean(id),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<RawCustomerStatement>(
          `/customers/${id}/statement`,
          {
            params: buildStatementParams(range),
            signal,
          },
        );
        return normalizeCustomerStatement(response.data, id ?? '');
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
  });
}

export function useRecordCustomerPayment(): UseMutationResult<
  CustomerPaymentRecord,
  ApiError,
  RecordCustomerPaymentPayload
> {
  const queryClient = useQueryClient();

  return useMutation<CustomerPaymentRecord, ApiError, RecordCustomerPaymentPayload>({
    mutationFn: async (payload) => {
      try {
        const response = await apiClient.post<CustomerPaymentRecord>(
          `/customers/${payload.customerId}/payments`,
          payload,
        );
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidatePaymentDependents(queryClient);
    },
  });
}

export function useDeleteCustomerPayment(): UseMutationResult<
  void,
  ApiError,
  DeleteCustomerPaymentVariables
> {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, DeleteCustomerPaymentVariables>({
    mutationFn: async ({ customerId, paymentId }) => {
      try {
        await apiClient.delete(`/customers/${customerId}/payments/${paymentId}`);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidatePaymentDependents(queryClient);
    },
  });
}
