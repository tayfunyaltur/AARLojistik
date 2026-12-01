import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { InvoicePaymentStatus, TripStatus } from '@aar/shared-domain';
import { apiClient, normalizeApiError, type ApiError } from '../lib/api-client';

export interface DashboardSummaryParams {
  dateFrom?: string;
  dateTo?: string;
  year?: number;
  month?: number;
}

export interface DashboardRecentTrip {
  id: string;
  tripNo: string;
  tripDate: string;
  customerName: string;
  origin: string;
  destination: string;
  plateSnapshot?: string | null;
  driverNameSnapshot?: string | null;
  freightAmount: number;
  status: TripStatus;
}

export interface DashboardUnpaidInvoice {
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  dueDate?: string | null;
  customerId: string;
  customerName: string;
  netCollectible: number;
  remainingAmount: number;
  paymentStatus: InvoicePaymentStatus;
}

export interface DashboardMonthlyPoint {
  period: string;
  revenue: number;
  expenses: number;
  netProfit: number;
  tripCount: number;
}

export interface DashboardSummary {
  totalTripsCount: number;
  activeTripsCount: number;
  completedTripsCount: number;
  uninvoicedTripsCount: number;
  totalRevenue: number;
  totalExpenses: number;
  netProfit: number;
  pendingReceivables: number;
  unpaidInvoicesCount: number;
  overdueInvoicesCount: number;
  activeVehiclesCount: number;
  activeDriversCount: number;
  activeCustomersCount: number;
  monthlyTrend?: DashboardMonthlyPoint[];
  recentTrips: DashboardRecentTrip[];
  unpaidInvoices: DashboardUnpaidInvoice[];
}

function buildDashboardParams(
  params?: DashboardSummaryParams,
): Record<string, string | number> {
  const query: Record<string, string | number> = {};
  if (!params) {
    return query;
  }
  if (params.dateFrom) {
    query.dateFrom = params.dateFrom;
  }
  if (params.dateTo) {
    query.dateTo = params.dateTo;
  }
  if (params.year !== undefined) {
    query.year = params.year;
  }
  if (params.month !== undefined) {
    query.month = params.month;
  }
  return query;
}

export const dashboardKeys = {
  all: ['dashboard'] as const,
  summary: (params?: DashboardSummaryParams) =>
    [...dashboardKeys.all, 'summary', params ?? {}] as const,
};

export function useDashboardSummary(
  params?: DashboardSummaryParams,
): UseQueryResult<DashboardSummary, ApiError> {
  return useQuery<DashboardSummary, ApiError>({
    queryKey: dashboardKeys.summary(params),
    queryFn: async ({ signal }) => {
      try {
        const response = await apiClient.get<DashboardSummary>('/dashboard/summary', {
          params: buildDashboardParams(params),
          signal,
        });
        return response.data;
      } catch (error: unknown) {
        throw normalizeApiError(error);
      }
    },
  });
}
