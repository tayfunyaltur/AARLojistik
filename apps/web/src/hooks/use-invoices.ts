import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  CreateInvoiceDto,
  InvoicePaymentStatus,
  InvoiceQueryDto,
  UpdateInvoiceDto,
  VatRate,
  WithholdMode,
} from '@aar/shared-domain';
import { apiClient, normalizeApiError, type ApiError } from '../lib/api-client';

export interface InvoiceLinkedTrip {
  id: string;
  tripNo: string;
  tripDate: string;
  fromLocation: string;
  toLocation: string;
  status: string;
}

export interface InvoiceRecord {
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  dueDate?: string | null;
  customerId: string;
  customerName?: string;
  tripId?: string | null;
  tripIds?: string[];
  trip?: InvoiceLinkedTrip | null;
  trips?: InvoiceLinkedTrip[];
  baseAmount: number;
  vatRate: VatRate;
  vatAmount: number;
  grossTotal: number;
  withholdMode: WithholdMode;
  withholdRate?: number;
  withholdAmount: number;
  netCollectible: number;
  paidAmount?: number;
  remainingAmount?: number;
  paymentStatus: InvoicePaymentStatus;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type InvoiceFilters = Partial<InvoiceQueryDto>;

export interface UpdateInvoiceVariables {
  id: string;
  data: UpdateInvoiceDto;
}

export interface UpdateInvoiceStatusVariables {
  id: string;
  paymentStatus: InvoicePaymentStatus;
}

export interface LinkTripToInvoiceVariables {
  invoiceId: string;
  existingTripIds: string[];
  tripId: string;
}

type InvoicesResponsePayload =
  | InvoiceRecord[]
  | { items: InvoiceRecord[] }
  | { data: InvoiceRecord[] };

function extractInvoices(payload: InvoicesResponsePayload): InvoiceRecord[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  return 'items' in payload ? payload.items : payload.data;
}

function buildInvoiceParams(filters?: InvoiceFilters): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  if (!filters) {
    return params;
  }
  if (filters.search) {
    params.search = filters.search;
  }
  if (filters.customerId) {
    params.customerId = filters.customerId;
  }
  if (filters.tripId) {
    params.tripId = filters.tripId;
  }
  if (filters.paymentStatus) {
    params.paymentStatus = filters.paymentStatus;
  }
  if (filters.dateFrom) {
    params.dateFrom = filters.dateFrom;
  }
  if (filters.dateTo) {
    params.dateTo = filters.dateTo;
  }
  if (filters.page !== undefined) {
    params.page = filters.page;
  }
  if (filters.limit !== undefined) {
    params.limit = filters.limit;
  }
  return params;
}

export const invoiceKeys = {
  all: ['invoices'] as const,
  lists: () => [...invoiceKeys.all, 'list'] as const,
  list: (filters?: InvoiceFilters) => [...invoiceKeys.lists(), filters ?? {}] as const,
  detail: (id: string) => [...invoiceKeys.all, 'detail', id] as const,
};

async function invalidateInvoiceDependents(
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: invoiceKeys.all }),
    queryClient.invalidateQueries({ queryKey: ['trips'] }),
    queryClient.invalidateQueries({ queryKey: ['customers'] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    queryClient.invalidateQueries({ queryKey: ['reports'] }),
  ]);
}

export function useInvoices(
  filters?: InvoiceFilters,
  options?: { enabled?: boolean },
): UseQueryResult<InvoiceRecord[], ApiError> {
  return useQuery<InvoiceRecord[], ApiError>({
    queryKey: invoiceKeys.list(filters),
    enabled: options?.enabled ?? true,
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<InvoicesResponsePayload>('/invoices', {
          params: buildInvoiceParams(filters),
          signal,
        });
        return extractInvoices(response.data);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
  });
}

export function useCreateInvoice(): UseMutationResult<InvoiceRecord, ApiError, CreateInvoiceDto> {
  const queryClient = useQueryClient();

  return useMutation<InvoiceRecord, ApiError, CreateInvoiceDto>({
    mutationFn: async (payload) => {
      try {
        const response = await apiClient.post<InvoiceRecord>('/invoices', payload);
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateInvoiceDependents(queryClient);
    },
  });
}

export function useUpdateInvoice(): UseMutationResult<
  InvoiceRecord,
  ApiError,
  UpdateInvoiceVariables
> {
  const queryClient = useQueryClient();

  return useMutation<InvoiceRecord, ApiError, UpdateInvoiceVariables>({
    mutationFn: async ({ id, data }) => {
      try {
        const response = await apiClient.patch<InvoiceRecord>(`/invoices/${id}`, data);
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateInvoiceDependents(queryClient);
    },
  });
}

export function useUpdateInvoiceStatus(): UseMutationResult<
  InvoiceRecord,
  ApiError,
  UpdateInvoiceStatusVariables
> {
  const queryClient = useQueryClient();

  return useMutation<InvoiceRecord, ApiError, UpdateInvoiceStatusVariables>({
    mutationFn: async ({ id, paymentStatus }) => {
      try {
        const response = await apiClient.patch<InvoiceRecord>(`/invoices/${id}`, {
          paymentStatus,
        });
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateInvoiceDependents(queryClient);
    },
  });
}

export function useDeleteInvoice(): UseMutationResult<void, ApiError, string> {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: async (id) => {
      try {
        await apiClient.delete(`/invoices/${id}`);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateInvoiceDependents(queryClient);
    },
  });
}

export function useLinkTripToInvoice(): UseMutationResult<
  InvoiceRecord,
  ApiError,
  LinkTripToInvoiceVariables
> {
  const queryClient = useQueryClient();

  return useMutation<InvoiceRecord, ApiError, LinkTripToInvoiceVariables>({
    mutationFn: async ({ invoiceId, existingTripIds, tripId }) => {
      const tripIds = Array.from(new Set([...existingTripIds, tripId]));
      try {
        const response = await apiClient.patch<InvoiceRecord>(`/invoices/${invoiceId}`, {
          tripIds,
        });
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateInvoiceDependents(queryClient);
    },
  });
}
