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
  CreateDriverDto,
  CreateVehicleDto,
  DriverQueryDto,
  UpdateDriverDto,
  UpdateVehicleDto,
  VehicleQueryDto,
} from '@aar/shared-domain';
import {
  apiClient,
  isCanceledError,
  normalizeApiError,
  type ApiError,
} from '../lib/api-client';

export type VehicleOwnershipType = 'OWNED' | 'RENTED' | 'SUBCONTRACTOR';

export interface DriverSummary {
  id: string;
  name?: string;
  fullName?: string;
  phone?: string | null;
}

export interface VehicleSummary {
  id: string;
  plate: string;
  plateKey?: string;
}

export interface VehicleRecord {
  id: string;
  plate: string;
  plateKey?: string;
  trailerPlate?: string | null;
  brand?: string | null;
  model?: string | null;
  modelYear?: number | null;
  capacityKg?: number | null;
  ownershipType?: VehicleOwnershipType;
  currentDriverId?: string | null;
  currentDriver?: DriverSummary | null;
  description?: string | null;
  notes?: string | null;
  isActive?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VehicleAssignmentRecord {
  id: string;
  vehicleId: string;
  driverId: string | null;
  driver?: DriverSummary | null;
  effectiveFrom: string;
  note?: string | null;
  createdAt: string;
}

export interface DriverRecord {
  id: string;
  name?: string;
  fullName: string;
  normalizedName?: string;
  phone?: string | null;
  nationalId?: string | null;
  licenseClass?: string | null;
  startDate?: string;
  endDate?: string | null;
  monthlySalary?: number;
  currentSalary?: number;
  payDay?: number;
  firstAutoPeriod?: string | null;
  defaultVehicleId?: string | null;
  currentVehicle?: VehicleSummary | null;
  notes?: string | null;
  isActive?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DriverSalaryHistoryRecord {
  id: string;
  driverId: string;
  effectiveFrom: string;
  salary: number;
  note?: string | null;
  createdAt: string;
}

export type VehicleListFilters = Partial<VehicleQueryDto>;
export type DriverListFilters = Partial<DriverQueryDto>;

export interface UpdateVehicleVariables {
  id: string;
  payload: UpdateVehicleDto;
}

export interface UpdateDriverVariables {
  id: string;
  payload: UpdateDriverDto;
}

export interface AddDriverSalaryHistoryPayload {
  driverId: string;
  effectiveFrom: string;
  salary: number;
  note?: string | null;
}

interface ListEnvelope<T> {
  items?: T[];
  data?: T[];
}

function extractList<T>(payload: T[] | ListEnvelope<T>): T[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (Array.isArray(payload.items)) {
    return payload.items;
  }
  if (Array.isArray(payload.data)) {
    return payload.data;
  }
  return [];
}

function cleanParams<T extends object>(
  filters?: T,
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

export const fleetKeys = {
  all: ['fleet'] as const,
  vehicles: () => [...fleetKeys.all, 'vehicles'] as const,
  vehicleList: (filters?: VehicleListFilters) =>
    [...fleetKeys.vehicles(), filters ?? {}] as const,
  vehicleHistory: (vehicleId: string) =>
    [...fleetKeys.vehicles(), vehicleId, 'history'] as const,
  drivers: () => [...fleetKeys.all, 'drivers'] as const,
  driverList: (filters?: DriverListFilters) =>
    [...fleetKeys.drivers(), filters ?? {}] as const,
  driverSalaryHistory: (driverId: string) =>
    [...fleetKeys.drivers(), driverId, 'salary-history'] as const,
};

export function useVehicles(
  filters?: VehicleListFilters,
  options?: Omit<
    UseQueryOptions<VehicleRecord[], ApiError>,
    'queryKey' | 'queryFn'
  >,
): UseQueryResult<VehicleRecord[], ApiError> {
  return useQuery<VehicleRecord[], ApiError>({
    queryKey: fleetKeys.vehicleList(filters),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<
          VehicleRecord[] | ListEnvelope<VehicleRecord>
        >('/vehicles', {
          params: cleanParams(filters),
          signal,
        });
        return extractList(response.data);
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

export function useCreateVehicle(
  options?: UseMutationOptions<VehicleRecord, ApiError, CreateVehicleDto>,
): UseMutationResult<VehicleRecord, ApiError, CreateVehicleDto> {
  const queryClient = useQueryClient();

  return useMutation<VehicleRecord, ApiError, CreateVehicleDto>({
    mutationFn: async (payload) => {
      try {
        const response = await apiClient.post<VehicleRecord>(
          '/vehicles',
          payload,
        );
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({ queryKey: fleetKeys.vehicles() });
      await options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}

export function useUpdateVehicle(
  options?: UseMutationOptions<VehicleRecord, ApiError, UpdateVehicleVariables>,
): UseMutationResult<VehicleRecord, ApiError, UpdateVehicleVariables> {
  const queryClient = useQueryClient();

  return useMutation<VehicleRecord, ApiError, UpdateVehicleVariables>({
    mutationFn: async ({ id, payload }) => {
      try {
        const response = await apiClient.patch<VehicleRecord>(
          `/vehicles/${id}`,
          payload,
        );
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, variables, onMutateResult, context) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: fleetKeys.vehicles() }),
        queryClient.invalidateQueries({
          queryKey: fleetKeys.vehicleHistory(variables.id),
        }),
      ]);
      await options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}

export function useDeleteVehicle(
  options?: UseMutationOptions<void, ApiError, string>,
): UseMutationResult<void, ApiError, string> {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: async (id) => {
      try {
        await apiClient.delete(`/vehicles/${id}`);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, id, onMutateResult, context) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: fleetKeys.vehicles() }),
        queryClient.invalidateQueries({ queryKey: ['trips'] }),
        queryClient.invalidateQueries({ queryKey: ['invoices'] }),
        queryClient.invalidateQueries({ queryKey: ['expenses'] }),
        queryClient.invalidateQueries({ queryKey: ['driver-ledger'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
      ]);
      await options?.onSuccess?.(data, id, onMutateResult, context);
    },
  });
}

export function useVehicleHistory(
  vehicleId: string | null | undefined,
  options?: Omit<
    UseQueryOptions<VehicleAssignmentRecord[], ApiError>,
    'queryKey' | 'queryFn'
  >,
): UseQueryResult<VehicleAssignmentRecord[], ApiError> {
  return useQuery<VehicleAssignmentRecord[], ApiError>({
    queryKey: fleetKeys.vehicleHistory(vehicleId ?? ''),
    enabled: Boolean(vehicleId) && (options?.enabled ?? true),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<
          VehicleAssignmentRecord[] | ListEnvelope<VehicleAssignmentRecord>
        >(`/vehicles/${vehicleId}/history`, { signal });
        return extractList(response.data);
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

export function useDrivers(
  filters?: DriverListFilters,
  options?: Omit<
    UseQueryOptions<DriverRecord[], ApiError>,
    'queryKey' | 'queryFn'
  >,
): UseQueryResult<DriverRecord[], ApiError> {
  return useQuery<DriverRecord[], ApiError>({
    queryKey: fleetKeys.driverList(filters),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<
          DriverRecord[] | ListEnvelope<DriverRecord>
        >('/drivers', {
          params: cleanParams(filters),
          signal,
        });
        return extractList(response.data);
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

export function useCreateDriver(
  options?: UseMutationOptions<DriverRecord, ApiError, CreateDriverDto>,
): UseMutationResult<DriverRecord, ApiError, CreateDriverDto> {
  const queryClient = useQueryClient();

  return useMutation<DriverRecord, ApiError, CreateDriverDto>({
    mutationFn: async (payload) => {
      try {
        const response = await apiClient.post<DriverRecord>(
          '/drivers',
          payload,
        );
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({ queryKey: fleetKeys.drivers() });
      await options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}

export function useUpdateDriver(
  options?: UseMutationOptions<DriverRecord, ApiError, UpdateDriverVariables>,
): UseMutationResult<DriverRecord, ApiError, UpdateDriverVariables> {
  const queryClient = useQueryClient();

  return useMutation<DriverRecord, ApiError, UpdateDriverVariables>({
    mutationFn: async ({ id, payload }) => {
      try {
        const response = await apiClient.patch<DriverRecord>(
          `/drivers/${id}`,
          payload,
        );
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, variables, onMutateResult, context) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: fleetKeys.drivers() }),
        queryClient.invalidateQueries({
          queryKey: fleetKeys.driverSalaryHistory(variables.id),
        }),
      ]);
      await options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}

export function useDeleteDriver(
  options?: UseMutationOptions<void, ApiError, string>,
): UseMutationResult<void, ApiError, string> {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: async (id) => {
      try {
        await apiClient.delete(`/drivers/${id}`);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, id, onMutateResult, context) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: fleetKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['trips'] }),
        queryClient.invalidateQueries({ queryKey: ['invoices'] }),
        queryClient.invalidateQueries({ queryKey: ['expenses'] }),
        queryClient.invalidateQueries({ queryKey: ['driver-ledger'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
      ]);
      await options?.onSuccess?.(data, id, onMutateResult, context);
    },
  });
}

export function useDriverSalaryHistory(
  driverId: string | null | undefined,
  options?: Omit<
    UseQueryOptions<DriverSalaryHistoryRecord[], ApiError>,
    'queryKey' | 'queryFn'
  >,
): UseQueryResult<DriverSalaryHistoryRecord[], ApiError> {
  return useQuery<DriverSalaryHistoryRecord[], ApiError>({
    queryKey: fleetKeys.driverSalaryHistory(driverId ?? ''),
    enabled: Boolean(driverId) && (options?.enabled ?? true),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<
          DriverSalaryHistoryRecord[] | ListEnvelope<DriverSalaryHistoryRecord>
        >(`/drivers/${driverId}/salary-history`, { signal });
        return extractList(response.data);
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

export function useAddDriverSalaryHistory(
  options?: UseMutationOptions<
    DriverSalaryHistoryRecord,
    ApiError,
    AddDriverSalaryHistoryPayload
  >,
): UseMutationResult<
  DriverSalaryHistoryRecord,
  ApiError,
  AddDriverSalaryHistoryPayload
> {
  const queryClient = useQueryClient();

  return useMutation<
    DriverSalaryHistoryRecord,
    ApiError,
    AddDriverSalaryHistoryPayload
  >({
    mutationFn: async ({ driverId, effectiveFrom, salary, note }) => {
      try {
        const response = await apiClient.post<DriverSalaryHistoryRecord>(
          `/drivers/${driverId}/salary-history`,
          {
            effectiveFrom,
            salary,
            ...(note !== undefined ? { note } : {}),
          },
        );
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
    onSuccess: async (data, variables, onMutateResult, context) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: fleetKeys.driverSalaryHistory(variables.driverId),
        }),
        queryClient.invalidateQueries({ queryKey: fleetKeys.drivers() }),
      ]);
      await options?.onSuccess?.(data, variables, onMutateResult, context);
    },
  });
}
