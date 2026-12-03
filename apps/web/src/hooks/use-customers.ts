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
  CustomerQueryDto,
  UpdateCustomerDto,
  VatRate,
  WithholdMode,
} from '@aar/shared-domain';
import { apiClient, normalizeApiError, type ApiError } from '../lib/api-client';

export interface CustomerRecord {
  id: string;
  name: string;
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

export interface CustomerStatementEntry {
  id?: string;
  date: string;
  entryType?: 'INVOICE' | 'TRIP' | 'PAYMENT';
  description: string;
  documentNo?: string;
  vehiclePlate?: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface CustomerStatement {
  customerId: string;
  customerName: string;
  taxNumber?: string | null;
  periodStart?: string;
  periodEnd?: string;
  openingBalance: number;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  entries: CustomerStatementEntry[];
}

export interface CustomerPaymentRecord {
  id: string;
  customerId: string;
  invoiceId?: string | null;
  paymentDate: string;
  amount: number;
  paymentMethod: CreateCustomerPaymentDto['paymentMethod'];
  referenceNo?: string | null;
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
        const response = await apiClient.get<CustomerStatement>(`/customers/${id}/statement`, {
          params: buildStatementParams(range),
          signal,
        });
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
  });
}

export function useRecordCustomerPayment(): UseMutationResult<
  CustomerPaymentRecord,
  ApiError,
  CreateCustomerPaymentDto
> {
  const queryClient = useQueryClient();

  return useMutation<CustomerPaymentRecord, ApiError, CreateCustomerPaymentDto>({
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
