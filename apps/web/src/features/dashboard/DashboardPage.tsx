import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  BellRing,
  CalendarClock,
  FileWarning,
  Navigation,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  INVOICE_PAYMENT_STATUS_LABELS,
  TRIP_STATUS_LABELS,
} from '@aar/shared-domain';
import { useDashboardSummary } from '../../hooks/use-dashboard';
import { useDrivers, type DriverRecord } from '../../hooks/use-fleet';

interface SalaryReminderItem {
  driverId: string;
  fullName: string;
  plate: string | null;
  salary: number;
  dueDate: Date;
  daysRemaining: number;
}

const currencyFormatter = new Intl.NumberFormat('tr-TR', {
  style: 'currency',
  currency: 'TRY',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatCurrency(value: number): string {
  return currencyFormatter.format(value);
}

function formatDate(value: string | Date): string {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

function getNextSalaryDueDate(payDay: number, today: Date): Date {
  const year = today.getFullYear();
  const month = today.getMonth();
  const lastDayCurrentMonth = new Date(year, month + 1, 0).getDate();
  const clampedCurrentDay = Math.min(Math.max(1, payDay), lastDayCurrentMonth);
  const candidate = new Date(year, month, clampedCurrentDay);

  if (candidate.getTime() >= today.getTime()) {
    return candidate;
  }

  const nextMonthLastDay = new Date(year, month + 2, 0).getDate();
  const clampedNextDay = Math.min(Math.max(1, payDay), nextMonthLastDay);
  return new Date(year, month + 1, clampedNextDay);
}

function computeUpcomingSalaryReminders(
  drivers: ReadonlyArray<DriverRecord>,
): SalaryReminderItem[] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msPerDay = 86_400_000;

  const reminders: SalaryReminderItem[] = [];

  for (const driver of drivers) {
    if (driver.isActive === false || !driver.payDay) {
      continue;
    }

    const dueDate = getNextSalaryDueDate(driver.payDay, today);
    const daysRemaining = Math.round((dueDate.getTime() - today.getTime()) / msPerDay);

    if (daysRemaining >= 0 && daysRemaining <= 3) {
      reminders.push({
        driverId: driver.id,
        fullName: driver.fullName,
        plate: driver.currentVehicle?.plate ?? null,
        salary: driver.currentSalary ?? driver.monthlySalary ?? 0,
        dueDate,
        daysRemaining,
      });
    }
  }

  return reminders.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

function getDueBadgeText(daysRemaining: number): string {
  if (daysRemaining === 0) return 'Bugün';
  return `${daysRemaining} gün kaldı`;
}

const TRIP_STATUS_DISPLAY_LABELS: Record<string, string> = {
  ...TRIP_STATUS_LABELS,
  WAITING: 'Bekliyor',
  ON_ROAD: 'Yolda',
  COMPLETED: 'Tamamlandı',
  CANCELLED: 'İptal Edildi',
};

function getTripStatusLabel(status: string): string {
  return TRIP_STATUS_DISPLAY_LABELS[status] ?? 'Bilinmiyor';
}

export function DashboardPage() {
  const {
    data: summary,
    isLoading: isSummaryLoading,
    error: summaryError,
    refetch: refetchSummary,
  } = useDashboardSummary();

  const {
    data: drivers = [],
    isLoading: isDriversLoading,
  } = useDrivers({ isActive: true });

  const salaryReminders = useMemo(
    () => computeUpcomingSalaryReminders(drivers),
    [drivers],
  );

  if (summaryError) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-red-200 bg-red-50/70 p-6 text-center"
      >
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-red-200 bg-white text-red-700">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="mt-3 text-sm font-semibold text-slate-900">
          Özet verileri yüklenemedi
        </h1>
        <p className="mt-1 text-sm text-slate-600">{summaryError.message}</p>
        <button
          type="button"
          onClick={() => void refetchSummary()}
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Tekrar Dene</span>
        </button>
      </div>
    );
  }

  if (isSummaryLoading || !summary) {
    return (
      <div aria-busy="true" aria-label="Özet verileri yükleniyor" className="space-y-5">
        <div className="h-7 w-44 animate-pulse rounded bg-slate-200" />
        <div className="flex gap-3 overflow-x-auto pb-2 lg:grid lg:grid-cols-4 lg:overflow-visible">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="min-w-[220px] shrink-0 rounded-lg border border-slate-200 bg-white p-4 lg:min-w-0"
            >
              <div className="h-3.5 w-24 animate-pulse rounded bg-slate-200" />
              <div className="mt-3 h-6 w-32 animate-pulse rounded bg-slate-200" />
              <div className="mt-2 h-3 w-20 animate-pulse rounded bg-slate-100" />
            </div>
          ))}
        </div>
        <div className="h-36 animate-pulse rounded-lg border border-slate-200 bg-white" />
        <div className="h-44 animate-pulse rounded-lg border border-slate-200 bg-white" />
      </div>
    );
  }

  const isPositiveDiff = summary.netProfit >= 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Genel Özet
          </h1>
          <p className="text-sm text-slate-500">
            Operasyon, tahsilat ve yaklaşan maaş hatırlatmaları.
          </p>
        </div>
      </div>

      <section aria-label="Temel göstergeler">
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:px-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:pb-0">
          <article className="min-w-[220px] shrink-0 snap-start rounded-lg border border-slate-200 bg-white p-4 lg:min-w-0">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Toplam Gelir</span>
              <TrendingUp className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            </div>
            <p className="mt-2 text-lg font-semibold tabular-nums tracking-tight text-slate-900">
              {formatCurrency(summary.totalRevenue)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {summary.completedTripsCount} tamamlanan sefer
            </p>
          </article>

          <article className="min-w-[220px] shrink-0 snap-start rounded-lg border border-slate-200 bg-white p-4 lg:min-w-0">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Toplam Gider</span>
              <TrendingDown className="h-4 w-4 text-red-600" aria-hidden="true" />
            </div>
            <p className="mt-2 text-lg font-semibold tabular-nums tracking-tight text-slate-900">
              {formatCurrency(summary.totalExpenses)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {summary.activeVehiclesCount} aktif araç · {summary.activeDriversCount} şoför
            </p>
          </article>

          <article className="min-w-[220px] shrink-0 snap-start rounded-lg border border-slate-200 bg-white p-4 lg:min-w-0">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Bekleyen Tahsilat</span>
              <FileWarning className="h-4 w-4 text-amber-600" aria-hidden="true" />
            </div>
            <p className="mt-2 text-lg font-semibold tabular-nums tracking-tight text-slate-900">
              {formatCurrency(summary.pendingReceivables)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {summary.unpaidInvoicesCount} açık fatura
              {summary.overdueInvoicesCount > 0
                ? ` (${summary.overdueInvoicesCount} vadesi geçmiş)`
                : ''}
            </p>
          </article>

          <article className="min-w-[220px] shrink-0 snap-start rounded-lg border border-slate-200 bg-white p-4 lg:min-w-0">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Sefer Durumu</span>
              <Navigation className="h-4 w-4 text-slate-600" aria-hidden="true" />
            </div>
            <p className="mt-2 text-lg font-semibold tabular-nums tracking-tight text-slate-900">
              {summary.activeTripsCount} aktif / {summary.totalTripsCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {summary.uninvoicedTripsCount} faturalanmamış sefer
            </p>
          </article>
        </div>
      </section>

      <section
        aria-label="Basit Fark özeti"
        className="rounded-lg border border-slate-200 bg-white p-5"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-600">
                Basit Fark
              </h2>
            </div>
            <p
              className={clsx(
                'mt-2 text-2xl font-bold tabular-nums tracking-tight sm:text-3xl',
                isPositiveDiff ? 'text-emerald-700' : 'text-red-700',
              )}
            >
              {formatCurrency(summary.netProfit)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Toplam gelir ve giderler arasındaki net dönem farkı.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:min-w-[280px]">
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Gelir
              </p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                {formatCurrency(summary.totalRevenue)}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Gider
              </p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                {formatCurrency(summary.totalExpenses)}
              </p>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-label="Yaklaşan maaş hatırlatmaları"
        className={clsx(
          'rounded-lg border p-4 sm:p-5',
          salaryReminders.length > 0
            ? 'border-amber-300 bg-amber-50/70'
            : 'border-slate-200 bg-white',
        )}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={clsx(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-md border',
                salaryReminders.length > 0
                  ? 'border-amber-300 bg-white text-amber-700'
                  : 'border-slate-200 bg-slate-50 text-slate-500',
              )}
            >
              <BellRing className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Yaklaşan Maaş Hatırlatmaları
              </h2>
              <p className="text-xs text-slate-600">
                Ödeme gününe 3 gün ve daha az kalan aktif şoförler
              </p>
            </div>
          </div>

          <Link
            to="/driver-ledger"
            className="inline-flex min-h-[44px] items-center gap-1 rounded-md px-2.5 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-white/80 hover:text-slate-900"
          >
            <span>Şoför Cari</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {isDriversLoading ? (
          <div className="mt-4 space-y-2">
            <div className="h-14 animate-pulse rounded-md bg-slate-200/70" />
            <div className="h-14 animate-pulse rounded-md bg-slate-200/70" />
          </div>
        ) : salaryReminders.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            Önümüzdeki 3 gün içinde yaklaşan maaş ödemesi bulunmuyor.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-amber-200/80 rounded-md border border-amber-200 bg-white">
            {salaryReminders.map((item) => (
              <li
                key={item.driverId}
                className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {item.fullName}
                    </span>
                    {item.plate && (
                      <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                        {item.plate}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                    <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ödeme Tarihi: {formatDate(item.dueDate)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span className="text-sm font-semibold tabular-nums text-slate-900">
                    {formatCurrency(item.salary)}
                  </span>
                  <span
                    className={clsx(
                      'inline-flex rounded-md border px-2 py-0.5 text-xs font-medium',
                      item.daysRemaining === 0
                        ? 'border-red-200 bg-red-50 text-red-700'
                        : 'border-amber-200 bg-amber-50 text-amber-800',
                    )}
                  >
                    {getDueBadgeText(item.daysRemaining)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Son Seferler</h2>
            <Link
              to="/trips"
              className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <span>Tümü</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {summary.recentTrips.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">
              Henüz kayıtlı sefer bulunmuyor.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {summary.recentTrips.slice(0, 5).map((trip) => (
                <li
                  key={trip.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {trip.customerName}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {trip.origin} → {trip.destination} · {formatDate(trip.tripDate)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-slate-900">
                      {formatCurrency(trip.freightAmount)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {getTripStatusLabel(trip.status)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Açık Faturalar</h2>
            <Link
              to="/invoices"
              className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <span>Tümü</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {summary.unpaidInvoices.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">
              Ödenmemiş fatura bulunmuyor.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {summary.unpaidInvoices.slice(0, 5).map((invoice) => (
                <li
                  key={invoice.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {invoice.customerName}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {invoice.invoiceNo} · {formatDate(invoice.invoiceDate)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-slate-900">
                      {formatCurrency(invoice.remainingAmount)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {INVOICE_PAYMENT_STATUS_LABELS[invoice.paymentStatus] ??
                        'Bilinmiyor'}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default DashboardPage;
