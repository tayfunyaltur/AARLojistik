import {
  useMutation,
  useQuery,
  type UseMutationOptions,
  type UseMutationResult,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  ExpenseCategory,
  ReportFilterDto,
  VehicleEarningsMode,
  VehicleReportFilterDto,
} from '@aar/shared-domain';
import {
  apiClient,
  isCanceledError,
  normalizeApiError,
  type ApiError,
} from '../lib/api-client';

export type VehicleEarningsFilters = Partial<VehicleReportFilterDto>;
export type GeneralReportFilters = Partial<ReportFilterDto>;

export interface VehicleEarningsRow {
  vehicleId: string;
  plate: string;
  driverName?: string | null;
  tripCount: number;
  completedTripsFreight: number;
  otherIncome: number;
  invoicedNetExpense: number;
  uninvoicedExpense: number;
  unspecifiedExpense: number;
  totalExpenses: number;
  driverEarnings: number;
  netEarnings: number;
}

export interface VehicleEarningsSummary {
  vehicleCount: number;
  tripCount: number;
  completedTripsFreight: number;
  otherIncome: number;
  invoicedNetExpense: number;
  uninvoicedExpense: number;
  unspecifiedExpense: number;
  totalExpenses: number;
  driverEarnings: number;
  netEarnings: number;
}

export interface VehicleEarningsReport {
  periodStart: string;
  periodEnd: string;
  earningsMode: VehicleEarningsMode;
  items: VehicleEarningsRow[];
  summary: VehicleEarningsSummary;
}

export interface ExpenseCategoryBreakdown {
  category: ExpenseCategory;
  amount: number;
  netAmount: number;
  vatAmount: number;
  count: number;
}

export interface MonthlyReportPoint {
  period: string;
  income: number;
  expenses: number;
  driverEarnings: number;
  simpleDiff: number;
}

export interface GeneralReport {
  periodStart: string;
  periodEnd: string;
  invoicesBase: number;
  invoicesVat: number;
  invoicesWithhold: number;
  invoicesNet: number;
  uninvoicedCompletedTripsFreight: number;
  otherIncome: number;
  totalIncome: number;
  invoicedNetExpenses: number;
  uninvoicedExpenses: number;
  unspecifiedExpenses: number;
  totalNetExpenses: number;
  driverEarnings: number;
  driverPayments: number;
  driverBalance?: number;
  simpleDiff: number;
  customerPayments?: number;
  customerReceivables?: number;
  tripCount: number;
  completedTripCount: number;
  expensesByCategory?: ExpenseCategoryBreakdown[];
  monthlySeries?: MonthlyReportPoint[];
}

export type ReportExportType =
  | 'vehicle-earnings'
  | 'general'
  | 'customer'
  | 'driver';

export type ReportExportFormat = 'csv' | 'xlsx' | 'pdf' | 'json';

export interface ExportReportVariables {
  reportType: ReportExportType;
  format: ReportExportFormat;
  filters?: VehicleEarningsFilters & {
    customerId?: string;
    driverId?: string;
  };
  fileName?: string;
  autoDownload?: boolean;
}

export interface ExportReportResult {
  blob: Blob;
  fileName: string;
  contentType: string;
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

function extractFileNameFromHeader(
  headerValue: string | undefined,
  fallback: string,
): string {
  if (!headerValue) {
    return fallback;
  }
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(headerValue);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }
  const quotedMatch = /filename="?([^";]+)"?/i.exec(headerValue);
  return quotedMatch?.[1]?.trim() || fallback;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  const objectUrl = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    window.URL.revokeObjectURL(objectUrl);
  }, 1000);
}

export const reportKeys = {
  all: ['reports'] as const,
  vehicleEarnings: (filters?: VehicleEarningsFilters) =>
    [...reportKeys.all, 'vehicle-earnings', filters ?? {}] as const,
  general: (filters?: GeneralReportFilters) =>
    [...reportKeys.all, 'general', filters ?? {}] as const,
};

export function useVehicleEarnings(
  filters?: VehicleEarningsFilters,
  options?: Omit<
    UseQueryOptions<VehicleEarningsReport, ApiError>,
    'queryKey' | 'queryFn'
  >,
): UseQueryResult<VehicleEarningsReport, ApiError> {
  return useQuery<VehicleEarningsReport, ApiError>({
    queryKey: reportKeys.vehicleEarnings(filters),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<VehicleEarningsReport>(
          '/reports/vehicle-earnings',
          {
            params: cleanParams(filters),
            signal,
          },
        );
        return response.data;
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

export function useGeneralReport(
  filters?: GeneralReportFilters,
  options?: Omit<
    UseQueryOptions<GeneralReport, ApiError>,
    'queryKey' | 'queryFn'
  >,
): UseQueryResult<GeneralReport, ApiError> {
  return useQuery<GeneralReport, ApiError>({
    queryKey: reportKeys.general(filters),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<GeneralReport>(
          '/reports/general',
          {
            params: cleanParams(filters),
            signal,
          },
        );
        return response.data;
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

export function useExportReport(
  options?: UseMutationOptions<
    ExportReportResult,
    ApiError,
    ExportReportVariables
  >,
): UseMutationResult<ExportReportResult, ApiError, ExportReportVariables> {
  return useMutation<ExportReportResult, ApiError, ExportReportVariables>({
    mutationFn: async ({
      reportType,
      format,
      filters,
      fileName,
      autoDownload = true,
    }) => {
      try {
        const response = await apiClient.get<Blob>('/reports/export', {
          params: {
            type: reportType,
            format,
            ...cleanParams(filters),
          },
          responseType: 'blob',
        });

        const fallbackName =
          fileName ?? `aar-${reportType}-rapor.${format}`;
        const disposition = response.headers['content-disposition'] as
          | string
          | undefined;
        const resolvedName = extractFileNameFromHeader(
          disposition,
          fallbackName,
        );
        const contentType =
          (response.headers['content-type'] as string | undefined) ||
          response.data.type ||
          'application/octet-stream';

        if (autoDownload) {
          triggerBlobDownload(response.data, resolvedName);
        }

        return {
          blob: response.data,
          fileName: resolvedName,
          contentType,
        };
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
    ...options,
  });
}
