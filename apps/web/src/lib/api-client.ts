import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';

export const AUTH_TOKEN_STORAGE_KEY = 'aar_auth_token';

export interface ApiErrorPayload {
  message?: string;
  error?: string;
  code?: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly status: number | null;
  readonly code: string | null;
  readonly details: unknown;

  constructor(message: string, status: number | null = null, code: string | null = null, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type UnauthorizedHandler = () => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

function isValidToken(token: string | null): token is string {
  if (!token) {
    return false;
  }
  const trimmed = token.trim();
  return trimmed.length > 0 && trimmed !== 'undefined' && trimmed !== 'null';
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    if (!isValidToken(raw)) {
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      return null;
    }
    return raw.trim();
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (!isValidToken(token)) {
    clearStoredToken();
    return;
  }
  try {
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token.trim());
  } catch {
    // Ignore storage quota or private browsing write failures
  }
}

export function clearStoredToken(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage access failures
  }
}

export function isCanceledError(error: unknown): boolean {
  return axios.isCancel(error) || (error instanceof DOMException && error.name === 'AbortError');
}

export function normalizeApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  if (axios.isAxiosError<ApiErrorPayload>(error)) {
    const status = error.response?.status ?? null;
    const payload = error.response?.data;
    const serverMessage = payload?.message ?? payload?.error;

    if (serverMessage && typeof serverMessage === 'string') {
      return new ApiError(serverMessage, status, payload?.code ?? error.code ?? null, payload?.details);
    }

    if (error.code === 'ECONNABORTED') {
      return new ApiError('İstek zaman aşımına uğradı. Lütfen tekrar deneyin.', status, error.code);
    }

    if (!error.response) {
      return new ApiError('Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.', null, error.code ?? null);
    }

    if (status === 401) {
      return new ApiError('Oturumunuz sona erdi. Lütfen tekrar giriş yapın.', 401, payload?.code ?? null);
    }

    if (status === 403) {
      return new ApiError('Bu işlem için yetkiniz bulunmuyor.', 403, payload?.code ?? null);
    }

    if (status === 404) {
      return new ApiError('İstenen kayıt bulunamadı.', 404, payload?.code ?? null);
    }

    return new ApiError('İstek işlenirken bir hata oluştu.', status, payload?.code ?? error.code ?? null);
  }

  if (error instanceof Error) {
    return new ApiError(error.message);
  }

  return new ApiError('Beklenmeyen bir hata oluştu.');
}

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 30_000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiErrorPayload>) => {
    const status = error.response?.status;
    const requestUrl = error.config?.url ?? '';
    const isLoginRequest = requestUrl.includes('/auth/login');

    if (status === 401 && !isLoginRequest) {
      clearStoredToken();
      unauthorizedHandler?.();

      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.assign('/login');
      }
    }

    return Promise.reject(error);
  },
);

export default apiClient;
