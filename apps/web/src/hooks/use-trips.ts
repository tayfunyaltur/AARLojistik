import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  CreateTripDto,
  TripQueryDto,
  TripStatus,
  UpdateTripDto,
  UpdateTripStatusDto,
  VatRate,
  WithholdMode,
} from '@aar/shared-domain';
import { apiClient, normalizeApiError, type ApiError } from '../lib/api-client';

export interface TripRecord {
  id: string;
  tripNo: string;
  tripDate: string;
  customerId: string;
  customerName?: string;
  customer?: { id: string; name: string };
  routeId?: string | null;
  vehicleId?: string | null;
  plateSnapshot?: string | null;
  driverId?: string | null;
  driverNameSnapshot?: string | null;
  origin: string;
  destination: string;
  fromLocation?: string;
  toLocation?: string;
  waybillNo?: string | null;
  cargoDescription?: string | null;
  loadDesc?: string | null;
  weightKg?: number | null;
  ratePerKg?: number | null;
  freightAmount: number;
  vatRate: VatRate;
  vatAmount?: number;
  withholdMode: WithholdMode;
  withholdAmount?: number;
  netCollectible?: number;
  driverBonus?: number | null;
  fuelAmount?: number | null;
  fuelCustomerId?: string | null;
  fuelCustomer?: { id: string; name: string } | null;
  fuelInvoiced?: boolean;
  fuelDocNo?: string | null;
  status: TripStatus;
  invoiceId?: string | null;
  invoice?: { id: string; invoiceNo?: string } | null;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type TripFilters = Partial<TripQueryDto>;

export interface UpdateTripVariables {
  id: string;
  data: UpdateTripDto;
}

export interface UpdateTripStatusVariables extends UpdateTripStatusDto {
  id: string;
  notes?: string | null;
}

type TripsResponsePayload =
  | TripRecord[]
  | { items: TripRecord[] }
  | { data: TripRecord[] };

function extractTrips(payload: TripsResponsePayload): TripRecord[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  return 'items' in payload ? payload.items : payload.data;
}

function buildTripParams(filters?: TripFilters): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = {};
  if (!filters) {
    return params;
  }
  if (filters.search) {
    params.search = filters.search;
  }
  if (filters.customerId) {
    params.customerId = filters.customerId;
  }
  if (filters.vehicleId) {
    params.vehicleId = filters.vehicleId;
  }
  if (filters.driverId) {
    params.driverId = filters.driverId;
  }
  if (filters.status) {
    params.status = filters.status;
  }
  if (filters.invoiced !== undefined) {
    params.invoiced = filters.invoiced;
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

export const tripKeys = {
  all: ['trips'] as const,
  lists: () => [...tripKeys.all, 'list'] as const,
  list: (filters?: TripFilters) => [...tripKeys.lists(), filters ?? {}] as const,
  detail: (id: string) => [...tripKeys.all, 'detail', id] as const,
};

async function invalidateTripDependents(queryClient: ReturnType<typeof useQueryClient>): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: tripKeys.all }),
    queryClient.invalidateQueries({ queryKey: ['customers'] }),
    queryClient.invalidateQueries({ queryKey: ['invoices'] }),
    queryClient.invalidateQueries({ queryKey: ['expenses'] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    queryClient.invalidateQueries({ queryKey: ['reports'] }),
  ]);
}

export function useTrips(filters?: TripFilters): UseQueryResult<TripRecord[], ApiError> {
  return useQuery<TripRecord[], ApiError>({
    queryKey: tripKeys.list(filters),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<TripsResponsePayload>('/trips', {
          params: buildTripParams(filters),
          signal,
        });
        return extractTrips(response.data);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
  });
}

export function useCreateTrip(): UseMutationResult<TripRecord, ApiError, CreateTripDto> {
  const queryClient = useQueryClient();

  return useMutation<TripRecord, ApiError, CreateTripDto>({
    mutationFn: async (payload) => {
      try {
        const response = await apiClient.post<TripRecord>('/trips', payload);
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateTripDependents(queryClient);
    },
  });
}

export function useUpdateTrip(): UseMutationResult<TripRecord, ApiError, UpdateTripVariables> {
  const queryClient = useQueryClient();

  return useMutation<TripRecord, ApiError, UpdateTripVariables>({
    mutationFn: async ({ id, data }) => {
      try {
        const response = await apiClient.patch<TripRecord>(`/trips/${id}`, data);
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateTripDependents(queryClient);
    },
  });
}

export function useUpdateTripStatus(): UseMutationResult<
  TripRecord,
  ApiError,
  UpdateTripStatusVariables
> {
  const queryClient = useQueryClient();

  return useMutation<TripRecord, ApiError, UpdateTripStatusVariables>({
    mutationFn: async ({ id, status, notes }) => {
      try {
        const response = await apiClient.patch<TripRecord>(
          `/trips/${id}/status`,
          notes !== undefined ? { status, notes } : { status },
        );
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateTripDependents(queryClient);
    },
  });
}

export function useDeleteTrip(): UseMutationResult<void, ApiError, string> {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: async (id) => {
      try {
        await apiClient.delete(`/trips/${id}`);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await invalidateTripDependents(queryClient);
    },
  });
}
