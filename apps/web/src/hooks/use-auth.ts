import { useEffect } from 'react';
import { create } from 'zustand';
import {
  ApiError,
  apiClient,
  clearStoredToken,
  getStoredToken,
  isCanceledError,
  normalizeApiError,
  setStoredToken,
  setUnauthorizedHandler,
} from '../lib/api-client';

export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'OPERATOR' | 'DRIVER' | 'VIEWER';

export interface AuthUser {
  id: string;
  username: string;
  email?: string | null;
  fullName: string;
  role: UserRole;
  isActive?: boolean;
  mustChangePassword?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface LoginResponse {
  accessToken?: string;
  token?: string;
  user: AuthUser;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

interface AuthMeWrappedResponse {
  user: AuthUser;
}

function extractAuthUser(data: AuthUser | AuthMeWrappedResponse): AuthUser {
  return 'user' in data ? data.user : data;
}

export interface AuthStoreState {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  isHydrated: boolean;
  error: string | null;
  hydrate: (signal?: AbortSignal) => Promise<AuthUser | null>;
  login: (credentials: LoginCredentials) => Promise<AuthUser>;
  logout: () => void;
  changePassword: (payload: ChangePasswordPayload) => Promise<void>;
  clearError: () => void;
}

let hydratePromise: Promise<AuthUser | null> | null = null;

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  user: null,
  token: getStoredToken(),
  isLoading: false,
  isHydrated: false,
  error: null,

  hydrate: async (signal?: AbortSignal) => {
    if (hydratePromise) {
      return hydratePromise;
    }

    const token = getStoredToken();
    if (!token) {
      set({ user: null, token: null, isLoading: false, isHydrated: true });
      return null;
    }

    set({ token, isLoading: true, error: null });

    hydratePromise = (async () => {
      try {
        const response = await apiClient.get<AuthUser | AuthMeWrappedResponse>('/auth/me', {
          signal,
        });
        const user = extractAuthUser(response.data);
        if (getStoredToken() !== token) {
          set({ isLoading: false, isHydrated: true });
          return get().user;
        }
        set({ user, token, isLoading: false, isHydrated: true, error: null });
        return user;
      } catch (error: unknown) {
        if (isCanceledError(error)) {
          set({ isLoading: false, isHydrated: true });
          return get().user;
        }

        clearStoredToken();
        const apiError = normalizeApiError(error);
        set({
          user: null,
          token: null,
          isLoading: false,
          isHydrated: true,
          error: apiError.status === 401 ? null : apiError.message,
        });
        return null;
      } finally {
        hydratePromise = null;
      }
    })();

    return hydratePromise;
  },

  login: async (credentials: LoginCredentials) => {
    set({ isLoading: true, error: null });

    try {
      const response = await apiClient.post<LoginResponse>('/auth/login', credentials);
      const rawToken = response.data.accessToken ?? response.data.token;
      const token = rawToken?.trim();
      const user = response.data.user;

      if (!token || token === 'undefined' || token === 'null' || !user) {
        throw new ApiError('Oturum bilgileri alınamadı. Lütfen tekrar deneyin.');
      }

      setStoredToken(token);
      set({
        user,
        token,
        isLoading: false,
        isHydrated: true,
        error: null,
      });
      return user;
    } catch (error: unknown) {
      const apiError = normalizeApiError(error);
      set({ isLoading: false, error: apiError.message });
      throw apiError;
    }
  },

  logout: () => {
    clearStoredToken();
    set({
      user: null,
      token: null,
      isLoading: false,
      isHydrated: true,
      error: null,
    });
  },

  changePassword: async (payload: ChangePasswordPayload) => {
    set({ isLoading: true, error: null });

    try {
      await apiClient.post('/auth/change-password', payload);
      const currentUser = get().user;
      set({
        user: currentUser ? { ...currentUser, mustChangePassword: false } : null,
        isLoading: false,
        error: null,
      });
    } catch (error: unknown) {
      const apiError = normalizeApiError(error);
      set({ isLoading: false, error: apiError.message });
      throw apiError;
    }
  },

  clearError: () => set({ error: null }),
}));

setUnauthorizedHandler(() => {
  useAuthStore.setState({
    user: null,
    token: null,
    isLoading: false,
    isHydrated: true,
  });
});

export interface UseAuthReturn {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isHydrated: boolean;
  error: string | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  login: (credentials: LoginCredentials) => Promise<AuthUser>;
  logout: () => void;
  changePassword: (payload: ChangePasswordPayload) => Promise<void>;
  hydrate: (signal?: AbortSignal) => Promise<AuthUser | null>;
  clearError: () => void;
}

export function useAuth(): UseAuthReturn {
  const user = useAuthStore((state) => state.user);
  const token = useAuthStore((state) => state.token);
  const isLoading = useAuthStore((state) => state.isLoading);
  const isHydrated = useAuthStore((state) => state.isHydrated);
  const error = useAuthStore((state) => state.error);
  const hydrate = useAuthStore((state) => state.hydrate);
  const login = useAuthStore((state) => state.login);
  const logout = useAuthStore((state) => state.logout);
  const changePassword = useAuthStore((state) => state.changePassword);
  const clearError = useAuthStore((state) => state.clearError);

  useEffect(() => {
    if (!isHydrated) {
      void hydrate();
    }
  }, [hydrate, isHydrated]);

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const isAdmin = user?.role === 'ADMIN' || isSuperAdmin;

  return {
    user,
    token,
    isAuthenticated: Boolean(token && user),
    isLoading,
    isHydrated,
    error,
    isAdmin,
    isSuperAdmin,
    login,
    logout,
    changePassword,
    hydrate,
    clearError,
  };
}
