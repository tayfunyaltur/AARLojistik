import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationOptions,
  type UseMutationResult,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  CreateExpenseDto,
  CustomerType,
  ExpenseCategory,
  ExpenseDocType,
  ExpensePaymentMethod,
  ExpensePaymentStatus,
  ExpenseQueryDto,
  ExpenseType,
  MarkExpensePaidDto,
  UpdateExpenseDto,
} from '@aar/shared-domain';
import {
  apiClient,
  isCanceledError,
  normalizeApiError,
  type ApiError,
} from '../lib/api-client';

export interface ExpenseVehicleRef {
  id: string;
  plate: string;
}

export interface ExpenseTripRef {
  id: string;
  tripNo: string;
}

export interface ExpenseDriverRef {
  id: string;
  fullName?: string;
  name?: string;
}

export interface ExpenseCariRef {
  id: string;
  name: string;
  cariType?: CustomerType;
}

export interface ExpenseRecord {
  id: string;
  expenseDate: string;
  type: ExpenseType;
  category: ExpenseCategory;
  docType: ExpenseDocType;
  vehicleId?: string | null;
  plateRef?: string | null;
  vehicle?: ExpenseVehicleRef | null;
  tripId?: string | null;
  trip?: ExpenseTripRef | null;
  driverId?: string | null;
  driver?: ExpenseDriverRef | null;
  amount: number;
  vatAmount: number;
  netAmount?: number;
  netExpense?: number;
  documentNo?: string | null;
  invoiceNo?: string | null;
  vendorName?: string | null;
  firmName?: string | null;
  description?: string | null;
  paymentStatus?: ExpensePaymentStatus;
  paymentMethod?: ExpensePaymentMethod | null;
  paidAt?: string | null;
  cariId?: string | null;
  cari?: ExpenseCariRef | null;
  createdById?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type Expense = ExpenseRecord;

export type ExpenseFilters = Partial<ExpenseQueryDto>;
export type ExpenseListParams = ExpenseFilters;

export type CreateExpensePayload = CreateExpenseDto & {
  firmName?: string | null;
  invoiceNo?: string | null;
  plateRef?: string | null;
};

export type UpdateExpensePayload = UpdateExpenseDto & {
  firmName?: string | null;
  invoiceNo?: string | null;
  plateRef?: string | null;
};

export interface ExpenseListResponse {
  items: ExpenseRecord[];
  total: number;
  page: number;
  limit: number;
  totalAmount?: number;
  totalNetAmount?: number;
  totalVatAmount?: number;
}

export interface UpdateExpenseVariables {
  id: string;
  payload: UpdateExpensePayload;
}

export type MarkExpensePaidVariables =
  | ({ id: string } & MarkExpensePaidDto)
  | { id: string; payload: MarkExpensePaidDto };

interface RawExpenseListEnvelope {
  items?: ExpenseRecord[];
  data?: ExpenseRecord[];
  total?: number;
  page?: number;
  limit?: number;
  totalAmount?: number;
  totalNetAmount?: number;
  totalVatAmount?: number;
}

function normalizeExpenseList(
  payload: ExpenseRecord[] | RawExpenseListEnvelope,
  filters?: ExpenseFilters,
): ExpenseListResponse {
  if (Array.isArray(payload)) {
    return {
      items: payload,
      total: payload.length,
      page: filters?.page ?? 1,
      limit: filters?.limit ?? (payload.length || 50),
    };
  }

  const items = payload.items ?? payload.data ?? [];
  return {
    items,
    total: payload.total ?? items.length,
    page: payload.page ?? filters?.page ?? 1,
    limit: payload.limit ?? filters?.limit ?? 50,
    totalAmount: payload.totalAmount,
    totalNetAmount: payload.totalNetAmount,
    totalVatAmount: payload.totalVatAmount,
  };
}

function cleanParams(
  filters?: ExpenseFilters,
): Record<string, string | number | boolean> | undefined {
  if (!filters) {
    return undefined;
  }
  const cleaned: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && value !== '') {
      cleaned[key] = value as string | number | boolean;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export const expenseKeys = {
  all: ['expenses'] as const,
  lists: () => [...expenseKeys.all, 'list'] as const,
  list: (filters?: ExpenseFilters) =>
    [...expenseKeys.lists(), filters ?? {}] as const,
};

async function invalidateExpenseDependents(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: expenseKeys.all }),
    queryClient.invalidateQueries({ queryKey: ['customers'] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    queryClient.invalidateQueries({ queryKey: ['reports'] }),
  ]);
}

export function useExpenses(
  filters?: ExpenseFilters,
  options?: Omit<
    UseQueryOptions<ExpenseListResponse, ApiError>,
    'queryKey' | 'queryFn'
  >,
): UseQueryResult<ExpenseListResponse, ApiError> {
  return useQuery<ExpenseListResponse, ApiError>({
    queryKey: expenseKeys.list(filters),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<
          ExpenseRecord[] | RawExpenseListEnvelope
        >('/expenses', {
          params: cleanParams(filters),
          signal,
        });
        return normalizeExpenseList(response.data, filters);
      } catch (error: unknown) {
        if (isCanceledError(error)) {
          throw error;
        }
        throw normalizeApiError(error);
      }
    },
    ...options,
  });
}

export function useCreateExpense(
  options?: UseMutationOptions<ExpenseRecord, ApiError, CreateExpensePayload>,
): UseMutationResult<ExpenseRecord, ApiError, CreateExpensePayload> {
  const queryClient = useQueryClient();

  return useMutation<ExpenseRecord, ApiError, CreateExpensePayload>({
    mutationFn: async (payload) => {
      try {
        const response = await apiClient.post<ExpenseRecord>(
          '/expenses',
          payload,
        );
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, variables, onMutateResult, context) => {
      await invalidateExpenseDependents(queryClient);
      await options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}

export function useUpdateExpense(
  options?: UseMutationOptions<ExpenseRecord, ApiError, UpdateExpenseVariables>,
): UseMutationResult<ExpenseRecord, ApiError, UpdateExpenseVariables> {
  const queryClient = useQueryClient();

  return useMutation<ExpenseRecord, ApiError, UpdateExpenseVariables>({
    mutationFn: async ({ id, payload }) => {
      try {
        const response = await apiClient.patch<ExpenseRecord>(
          `/expenses/${id}`,
          payload,
        );
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, variables, onMutateResult, context) => {
      await invalidateExpenseDependents(queryClient);
      await options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}

export function useDeleteExpense(
  options?: UseMutationOptions<void, ApiError, string>,
): UseMutationResult<void, ApiError, string> {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: async (id) => {
      try {
        await apiClient.delete(`/expenses/${id}`);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, id, onMutateResult, context) => {
      await invalidateExpenseDependents(queryClient);
      await options?.onSuccess?.(data, id, onMutateResult, context);
    },
  });
}

export function useMarkExpensePaid(
  options?: UseMutationOptions<ExpenseRecord, ApiError, MarkExpensePaidVariables>,
): UseMutationResult<ExpenseRecord, ApiError, MarkExpensePaidVariables> {
  const queryClient = useQueryClient();

  return useMutation<ExpenseRecord, ApiError, MarkExpensePaidVariables>({
    mutationFn: async (variables) => {
      const body: MarkExpensePaidDto =
        'payload' in variables
          ? variables.payload
          : {
              paymentMethod: variables.paymentMethod,
              ...(variables.paidAt !== undefined ? { paidAt: variables.paidAt } : {}),
              ...(variables.note !== undefined ? { note: variables.note } : {}),
            };
      try {
        const response = await apiClient.patch<ExpenseRecord>(
          `/expenses/${variables.id}/mark-paid`,
          body,
        );
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, variables, onMutateResult, context) => {
      await invalidateExpenseDependents(queryClient);
      await options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}
