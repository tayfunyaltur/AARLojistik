import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  AuthUserDto,
  CreateUserDto,
  UpdateUserDto,
  UserQueryDto,
} from '@aar/shared-domain';
import { apiClient, normalizeApiError, type ApiError } from '../lib/api-client';

export interface UserRecord extends AuthUserDto {
  email?: string | null;
  lastLoginAt?: string | null;
  createdById?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type UsersListFilters = Partial<UserQueryDto>;

export interface UpdateUserVariables {
  id: string;
  data: UpdateUserDto;
}

type UsersResponsePayload =
  | UserRecord[]
  | { items: UserRecord[] }
  | { data: UserRecord[] };

function extractUsers(payload: UsersResponsePayload): UserRecord[] {
  if (Array.isArray(payload)) {
    return payload;
  }
  return 'items' in payload ? payload.items : payload.data;
}

function buildUserParams(filters?: UsersListFilters): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = {};
  if (!filters) {
    return params;
  }
  if (filters.search) {
    params.search = filters.search;
  }
  if (filters.role) {
    params.role = filters.role;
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

export const userKeys = {
  all: ['users'] as const,
  lists: () => [...userKeys.all, 'list'] as const,
  list: (filters?: UsersListFilters) => [...userKeys.lists(), filters ?? {}] as const,
  detail: (id: string) => [...userKeys.all, 'detail', id] as const,
};

export function useUsers(filters?: UsersListFilters): UseQueryResult<UserRecord[], ApiError> {
  return useQuery<UserRecord[], ApiError>({
    queryKey: userKeys.list(filters),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<UsersResponsePayload>('/users', {
          params: buildUserParams(filters),
          signal,
        });
        return extractUsers(response.data);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
  });
}

export function useCreateUser(): UseMutationResult<UserRecord, ApiError, CreateUserDto> {
  const queryClient = useQueryClient();

  return useMutation<UserRecord, ApiError, CreateUserDto>({
    mutationFn: async (payload) => {
      try {
        const response = await apiClient.post<UserRecord>('/users', payload);
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: userKeys.all });
    },
  });
}

export function useUpdateUser(): UseMutationResult<UserRecord, ApiError, UpdateUserVariables> {
  const queryClient = useQueryClient();

  return useMutation<UserRecord, ApiError, UpdateUserVariables>({
    mutationFn: async ({ id, data }) => {
      try {
        const response = await apiClient.patch<UserRecord>(`/users/${id}`, data);
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: userKeys.all });
    },
  });
}

export function useDeleteUser(): UseMutationResult<void, ApiError, string> {
  const queryClient = useQueryClient();

  return useMutation<void, ApiError, string>({
    mutationFn: async (id) => {
      try {
        await apiClient.delete(`/users/${id}`);
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: userKeys.all });
    },
  });
}
