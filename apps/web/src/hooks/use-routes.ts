import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  CreateRouteDto,
  RouteQueryDto,
  UpdateRouteDto,
} from '@aar/shared-domain';
import { apiClient, normalizeApiError, type ApiError } from '../lib/api-client';

export interface RouteRecord {
  id: string;
  customerId?: string | null;
  customerName?: string | null;
  customer?: { id: string; name: string };
  origin: string;
  destination: string;
  fromLocation?: string;
  toLocation?: string;
  distanceKm?: number | null;
  defaultRatePerKg?: number | null;
  ratePerKg?: number | string | null;
  defaultFreightAmount?: number | null;
  defaultDriverBonus?: number | null;
  notes?: string | null;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type RouteFilters = Partial<RouteQueryDto>;

export interface CreateRoutePayload extends CreateRouteDto {
  customerId?: string;
}

export interface UpdateRoutePayload extends UpdateRouteDto {
  customerId?: string;
}

export interface UpdateRouteVariables {
  id: string;
  data: UpdateRoutePayload;
}

type RoutesResponsePayload =
  | RouteRecord[]
  | { items: RouteRecord[] }
  | { data: RouteRecord[] };

function extractRoutes(payload: RoutesResponsePayload): RouteRecord[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  return 'items' in payload ? payload.items : payload.data;
}

function buildRouteParams(
  customerId?: string,
  filters?: RouteFilters,
): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = {};
  if (customerId) {
    params.customerId = customerId;
  }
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

export const routeKeys = {
  all: ['routes'] as const,
  lists: () => [...routeKeys.all, 'list'] as const,
  list: (customerId?: string, filters?: RouteFilters) =>
    [...routeKeys.lists(), { customerId: customerId ?? null, ...(filters ?? {}) }] as const,
  detail: (id: string) => [...routeKeys.all, 'detail', id] as const,
};

export function useRoutes(
  customerId?: string,
  filters?: RouteFilters,
): UseQueryResult<RouteRecord[], ApiError> {
  return useQuery<RouteRecord[], ApiError>({
    queryKey: routeKeys.list(customerId, filters),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<RoutesResponsePayload>('/routes', {
          params: buildRouteParams(customerId, filters),
          signal,
        });
        return extractRoutes(response.data);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
  });
}

export function useCreateRoute(): UseMutationResult<RouteRecord, ApiError, CreateRoutePayload> {
  const queryClient = useQueryClient();

  return useMutation<RouteRecord, ApiError, CreateRoutePayload>({
    mutationFn: async (payload) => {
      try {
        const response = await apiClient.post<RouteRecord>('/routes', payload);
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: routeKeys.all });
    },
  });
}

export function useUpdateRoute(): UseMutationResult<RouteRecord, ApiError, UpdateRouteVariables> {
  const queryClient = useQueryClient();

  return useMutation<RouteRecord, ApiError, UpdateRouteVariables>({
    mutationFn: async ({ id, data }) => {
      try {
        const response = await apiClient.patch<RouteRecord>(`/routes/${id}`, data);
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: routeKeys.all });
    },
  });
}

export function useDeleteRoute(): UseMutationResult<void, ApiError, string> {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: async (id) => {
      try {
        await apiClient.delete(`/routes/${id}`);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: routeKeys.all });
    },
  });
}
