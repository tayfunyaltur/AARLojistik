import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  CariType,
  CreateCustomerDto,
  CreateCustomerPaymentDto,
  CustomerPaymentDirection,
  CustomerQueryDto,
  UpdateCustomerDto,
  VatRate,
  WithholdMode,
} from '@aar/shared-domain';
import { apiClient, normalizeApiError, type ApiError } from '../lib/api-client';

export interface CustomerRecord {
  id: string;
  name: string;
  cariType?: CariType;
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
  totalDebit?: number;
  totalCredit?: number;
  remainingReceivable?: number;
  remainingPayable?: number;
  totalInvoiced?: number;
  totalPaid?: number;
  uninvoicedTripsTotal?: number;
  createdAt?: string;
  updatedAt?: string;
}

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
  | 'FUEL_OFFSET'
  | 'SUPPLIER_EXPENSE'
  | 'OUTGOING_PAYMENT';

export interface CustomerStatementEntry {
  id?: string;
  date: string;
  entryType?: CustomerStatementEntryType;
  description: string;
  documentNo?: string;
  vehiclePlate?: string;
  paymentMethod?: string | null;
  debit: number;
  credit: number;
  balance: number;
}

export interface CustomerStatement {
  customerId: string;
  customerName: string;
  cariType?: CariType;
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

export interface CustomerPaymentRecord {
  id: string;
  customerId: string;
  invoiceId?: string | null;
  paymentDate: string;
  amount: number;
  direction?: CustomerPaymentDirection;
  paymentMethod: CreateCustomerPaymentDto['paymentMethod'];
  referenceNo?: string | null;
  note?: string | null;
  notes?: string | null;
  createdAt?: string;
}

export type RecordCustomerPaymentInput = Omit<
  CreateCustomerPaymentDto,
  'direction' | 'paymentMethod'
> & {
  direction?: CustomerPaymentDirection;
  paymentMethod?: CreateCustomerPaymentDto['paymentMethod'];
};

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

interface RawCustomerStatementEntry {
  id?: string;
  date: string;
  entryType?: CustomerStatementEntryType;
  type?: CustomerStatementEntryType;
  description: string;
  documentNo?: string | null;
  referenceNo?: string | null;
  vehiclePlate?: string | null;
  paymentMethod?: string | null;
  debit?: number | null;
  credit?: number | null;
  balance?: number | null;
  runningBalance?: number | null;
}

interface RawCustomerStatementCustomer {
  id?: string;
  name?: string;
  cariType?: CariType;
  taxNumber?: string | null;
  taxInfo?: string | null;
}

interface RawCustomerStatementResponse {
  customerId?: string;
  customerName?: string;
  cariType?: CariType;
  taxNumber?: string | null;
  customer?: RawCustomerStatementCustomer | null;
  periodStart?: string;
  periodEnd?: string;
  openingBalance?: number | null;
  totalDebit?: number | null;
  totalCredit?: number | null;
  closingBalance?: number | null;
  balance?: number | null;
  remainingReceivable?: number | null;
  remainingPayable?: number | null;
  entries?: RawCustomerStatementEntry[] | null;
  rows?: RawCustomerStatementEntry[] | null;
}

function normalizeCustomerStatement(
  data: RawCustomerStatementResponse,
  fallbackId: string,
): CustomerStatement {
  const rawEntries = data.entries ?? data.rows ?? [];
  const entries: CustomerStatementEntry[] = rawEntries.map((row) => ({
    id: row.id,
    date: row.date,
    entryType: row.entryType ?? row.type,
    description: row.description,
    documentNo: row.documentNo ?? row.referenceNo ?? undefined,
    vehiclePlate: row.vehiclePlate ?? undefined,
    paymentMethod: row.paymentMethod ?? undefined,
    debit: row.debit ?? 0,
    credit: row.credit ?? 0,
    balance: row.balance ?? row.runningBalance ?? 0,
  }));

  return {
    customerId: data.customerId ?? data.customer?.id ?? fallbackId,
    customerName: data.customerName ?? data.customer?.name ?? '',
    cariType: data.cariType ?? data.customer?.cariType,
    taxNumber: data.taxNumber ?? data.customer?.taxInfo ?? data.customer?.taxNumber ?? null,
    periodStart: data.periodStart,
    periodEnd: data.periodEnd,
    openingBalance: data.openingBalance ?? 0,
    totalDebit: data.totalDebit ?? 0,
    totalCredit: data.totalCredit ?? 0,
    closingBalance: data.closingBalance ?? data.balance ?? 0,
    remainingReceivable: data.remainingReceivable ?? undefined,
    remainingPayable: data.remainingPayable ?? undefined,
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
        const response = await apiClient.get<RawCustomerStatementResponse>(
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
  RecordCustomerPaymentInput
> {
  const queryClient = useQueryClient();

  return useMutation<CustomerPaymentRecord, ApiError, RecordCustomerPaymentInput>({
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
