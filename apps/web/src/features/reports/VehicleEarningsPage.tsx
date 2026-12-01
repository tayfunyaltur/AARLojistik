import { useMemo, useState } from 'react';
import {
  FileJson,
  FileSpreadsheet,
  FileText,
  Printer,
  RotateCcw,
  Share2,
} from 'lucide-react';
import { clsx } from 'clsx';
import { ReportPeriodMode } from '@aar/shared-domain';
import {
  AdaptiveDataView,
  type AdaptiveColumn,
} from '../../components/responsive/AdaptiveDataView';
import { useVehicles } from '../../hooks/use-fleet';
import {
  useExportReport,
  useVehicleEarnings,
  type VehicleEarningsFilters,
  type VehicleEarningsRow,
} from '../../hooks/use-reports';
import { useTrips } from '../../hooks/use-trips';
import { downloadPdfBlob, generateReportPdf } from '../../lib/pdf';
import { shareReportOrStatement } from '../../lib/share';
import {
  A4LandscapeReport,
  type PrintReportColumn,
} from '../../print-templates/A4LandscapeReport';

export type VehicleEarningsFilterMode =
  | 'month'
  | 'year'
  | 'day'
  | 'week'
  | 'range'
  | 'trip';

const FILTER_MODE_OPTIONS: ReadonlyArray<{
  value: VehicleEarningsFilterMode;
  label: string;
}> = [
  { value: 'month', label: 'Aylık' },
  { value: 'year', label: 'Yıllık' },
  { value: 'day', label: 'Günlük' },
  { value: 'week', label: 'Haftalık' },
  { value: 'range', label: 'Tarih Aralığı' },
  { value: 'trip', label: 'Sefer Bazlı' },
];

const MONTH_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: 'Ocak' },
  { value: 2, label: 'Şubat' },
  { value: 3, label: 'Mart' },
  { value: 4, label: 'Nisan' },
  { value: 5, label: 'Mayıs' },
  { value: 6, label: 'Haziran' },
  { value: 7, label: 'Temmuz' },
  { value: 8, label: 'Ağustos' },
  { value: 9, label: 'Eylül' },
  { value: 10, label: 'Ekim' },
  { value: 11, label: 'Kasım' },
  { value: 12, label: 'Aralık' },
];

const PRINT_COLUMNS: ReadonlyArray<PrintReportColumn> = [
  { key: 'plate', header: 'Plaka', align: 'left' },
  { key: 'driverName', header: 'Şoför', align: 'left' },
  { key: 'tripCount', header: 'Sefer', align: 'right' },
  { key: 'completedTripsFreight', header: 'Navlun', align: 'right' },
  { key: 'otherIncome', header: 'Diğer Gelir', align: 'right' },
  { key: 'invoicedNetExpense', header: 'Faturalı Gider', align: 'right' },
  { key: 'totalExpenses', header: 'Toplam Gider', align: 'right' },
  { key: 'driverEarnings', header: 'Şoför Hakediş', align: 'right' },
  { key: 'netEarnings', header: 'Net Kazanç', align: 'right' },
];

function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getWeekBounds(isoDate: string): { start: string; end: string } {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { start: isoDate, end: isoDate };
  }
  const dayOfWeek = parsed.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(parsed);
  monday.setDate(parsed.getDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { start: toIsoDate(monday), end: toIsoDate(sunday) };
}

function formatCurrency(value: number): string {
  return `${new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)} ₺`;
}

function formatDateLabel(value?: string): string {
  if (!value) {
    return '-';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

export function VehicleEarningsPage() {
  const today = useMemo(() => new Date(), []);
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  const todayIso = useMemo(() => toIsoDate(today), [today]);
  const monthStartIso = useMemo(
    () => toIsoDate(new Date(currentYear, currentMonth - 1, 1)),
    [currentYear, currentMonth],
  );

  const [mode, setMode] = useState<VehicleEarningsFilterMode>('month');
  const [vehicleId, setVehicleId] = useState<string>('');
  const [year, setYear] = useState<number>(currentYear);
  const [month, setMonth] = useState<number>(currentMonth);
  const [selectedDay, setSelectedDay] = useState<string>(todayIso);
  const [weekAnchorDate, setWeekAnchorDate] = useState<string>(todayIso);
  const [dateFrom, setDateFrom] = useState<string>(monthStartIso);
  const [dateTo, setDateTo] = useState<string>(todayIso);
  const [selectedTripId, setSelectedTripId] = useState<string>('');
  const [feedback, setFeedback] = useState<{
    tone: 'info' | 'error';
    message: string;
  } | null>(null);

  const vehiclesQuery = useVehicles({ isActive: true, limit: 200 });
  const tripsQuery = useTrips(
    mode === 'trip'
      ? {
          vehicleId: vehicleId || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          limit: 100,
        }
      : undefined,
  );

  const selectedTrip = useMemo(
    () => (tripsQuery.data ?? []).find((trip) => trip.id === selectedTripId),
    [selectedTripId, tripsQuery.data],
  );

  const weekBounds = useMemo(
    () => getWeekBounds(weekAnchorDate),
    [weekAnchorDate],
  );

  const queryFilters = useMemo<VehicleEarningsFilters>(() => {
    const base: VehicleEarningsFilters = {
      ...(vehicleId ? { vehicleId } : {}),
    };

    switch (mode) {
      case 'month':
        return {
          ...base,
          periodMode: ReportPeriodMode.MONTHLY,
          year,
          month,
          earningsMode: 'full',
        };
      case 'year':
        return {
          ...base,
          periodMode: ReportPeriodMode.YEARLY,
          year,
          earningsMode: 'full',
        };
      case 'day':
        return {
          ...base,
          periodMode: ReportPeriodMode.CUSTOM,
          dateFrom: selectedDay,
          dateTo: selectedDay,
          earningsMode: 'full',
        };
      case 'week':
        return {
          ...base,
          periodMode: ReportPeriodMode.CUSTOM,
          dateFrom: weekBounds.start,
          dateTo: weekBounds.end,
          earningsMode: 'full',
        };
      case 'range':
        return {
          ...base,
          periodMode: ReportPeriodMode.CUSTOM,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          earningsMode: 'full',
        };
      case 'trip': {
        const tripDay = selectedTrip?.tripDate
          ? selectedTrip.tripDate.slice(0, 10)
          : undefined;
        return {
          ...base,
          ...(selectedTrip?.vehicleId && !vehicleId
            ? { vehicleId: selectedTrip.vehicleId }
            : {}),
          periodMode: ReportPeriodMode.CUSTOM,
          dateFrom: tripDay ?? (dateFrom || undefined),
          dateTo: tripDay ?? (dateTo || undefined),
          earningsMode: 'trip',
        };
      }
    }
  }, [
    dateFrom,
    dateTo,
    mode,
    month,
    selectedDay,
    selectedTrip,
    vehicleId,
    weekBounds.end,
    weekBounds.start,
    year,
  ]);

  const reportQuery = useVehicleEarnings(queryFilters);
  const exportMutation = useExportReport();

  const vehicles = vehiclesQuery.data ?? [];
  const selectedVehicle = vehicles.find((item) => item.id === vehicleId);
  const rows = reportQuery.data?.items ?? [];
  const summary = reportQuery.data?.summary;

  const yearOptions = useMemo(
    () => Array.from({ length: 6 }, (_, index) => currentYear - index),
    [currentYear],
  );

  const periodDescription = useMemo(() => {
    if (reportQuery.data?.periodStart || reportQuery.data?.periodEnd) {
      return `${formatDateLabel(reportQuery.data.periodStart)} - ${formatDateLabel(reportQuery.data.periodEnd)}`;
    }
    if (mode === 'week') {
      return `${formatDateLabel(weekBounds.start)} - ${formatDateLabel(weekBounds.end)}`;
    }
    if (mode === 'day') {
      return formatDateLabel(selectedDay);
    }
    if (mode === 'month') {
      const monthName =
        MONTH_OPTIONS.find((item) => item.value === month)?.label ?? String(month);
      return `${monthName} ${year}`;
    }
    if (mode === 'year') {
      return `${year}`;
    }
    return `${formatDateLabel(dateFrom)} - ${formatDateLabel(dateTo)}`;
  }, [
    dateFrom,
    dateTo,
    mode,
    month,
    reportQuery.data?.periodEnd,
    reportQuery.data?.periodStart,
    selectedDay,
    weekBounds.end,
    weekBounds.start,
    year,
  ]);

  const columns = useMemo<ReadonlyArray<AdaptiveColumn<VehicleEarningsRow>>>(
    () => [
      {
        key: 'plate',
        header: 'Plaka',
        isPrimary: true,
        sortValue: (row) => row.plate,
        render: (row) => (
          <span className="font-semibold tracking-tight text-slate-900">
            {row.plate}
          </span>
        ),
      },
      {
        key: 'driverName',
        header: 'Şoför',
        isSecondary: true,
        sortValue: (row) => row.driverName ?? '',
        render: (row) => (
          <span className="text-slate-700">{row.driverName || 'Atanmadı'}</span>
        ),
      },
      {
        key: 'tripCount',
        header: 'Sefer',
        align: 'right',
        sortValue: (row) => row.tripCount,
        className: 'tabular-nums',
        render: (row) => row.tripCount,
      },
      {
        key: 'completedTripsFreight',
        header: 'Navlun',
        align: 'right',
        sortValue: (row) => row.completedTripsFreight,
        className: 'tabular-nums',
        render: (row) => formatCurrency(row.completedTripsFreight),
      },
      {
        key: 'otherIncome',
        header: 'Diğer Gelir',
        align: 'right',
        sortValue: (row) => row.otherIncome,
        className: 'tabular-nums',
        render: (row) => formatCurrency(row.otherIncome),
      },
      {
        key: 'invoicedNetExpense',
        header: 'Faturalı Gider',
        align: 'right',
        sortValue: (row) => row.invoicedNetExpense,
        className: 'tabular-nums',
        render: (row) => formatCurrency(row.invoicedNetExpense),
      },
      {
        key: 'totalExpenses',
        header: 'Toplam Gider',
        align: 'right',
        sortValue: (row) => row.totalExpenses,
        className: 'tabular-nums',
        render: (row) => (
          <span
            title={`Faturasız: ${formatCurrency(row.uninvoicedExpense)} · Belirsiz: ${formatCurrency(row.unspecifiedExpense)}`}
          >
            {formatCurrency(row.totalExpenses)}
          </span>
        ),
      },
      {
        key: 'driverEarnings',
        header: 'Şoför Hakediş',
        align: 'right',
        sortValue: (row) => row.driverEarnings,
        className: 'tabular-nums',
        render: (row) => formatCurrency(row.driverEarnings),
      },
      {
        key: 'netEarnings',
        header: 'Net Kazanç',
        align: 'right',
        sortValue: (row) => row.netEarnings,
        className: 'tabular-nums font-semibold',
        render: (row) => (
          <span
            className={clsx(
              row.netEarnings > 0 && 'text-emerald-700',
              row.netEarnings < 0 && 'text-red-700',
              row.netEarnings === 0 && 'text-slate-700',
            )}
          >
            {formatCurrency(row.netEarnings)}
          </span>
        ),
      },
    ],
    [],
  );

  const printRows = useMemo(
    () =>
      rows.map((row) => ({
        plate: row.plate,
        driverName: row.driverName || 'Atanmadı',
        tripCount: row.tripCount,
        completedTripsFreight: formatCurrency(row.completedTripsFreight),
        otherIncome: formatCurrency(row.otherIncome),
        invoicedNetExpense: formatCurrency(row.invoicedNetExpense),
        totalExpenses: formatCurrency(row.totalExpenses),
        driverEarnings: formatCurrency(row.driverEarnings),
        netEarnings: formatCurrency(row.netEarnings),
      })),
    [rows],
  );

  const printFooterRow = useMemo(() => {
    if (!summary) {
      return undefined;
    }
    return {
      plate: `TOPLAM (${summary.vehicleCount} Araç)`,
      driverName: '',
      tripCount: summary.tripCount,
      completedTripsFreight: formatCurrency(summary.completedTripsFreight),
      otherIncome: formatCurrency(summary.otherIncome),
      invoicedNetExpense: formatCurrency(summary.invoicedNetExpense),
      totalExpenses: formatCurrency(summary.totalExpenses),
      driverEarnings: formatCurrency(summary.driverEarnings),
      netEarnings: formatCurrency(summary.netEarnings),
    };
  }, [summary]);

  const buildPdfBlob = () => {
    const modeLabel =
      FILTER_MODE_OPTIONS.find((item) => item.value === mode)?.label ?? mode;
    const summaryItems = summary
      ? [
          { label: 'Araç / Sefer', value: `${summary.vehicleCount} / ${summary.tripCount}` },
          { label: 'Navlun', value: formatCurrency(summary.completedTripsFreight) },
          { label: 'Toplam Gider', value: formatCurrency(summary.totalExpenses) },
          { label: 'Şoför Hakediş', value: formatCurrency(summary.driverEarnings) },
          { label: 'Net Kazanç', value: formatCurrency(summary.netEarnings) },
        ]
      : undefined;

    return generateReportPdf({
      title: 'ARAÇ KAZANÇ RAPORU',
      subtitle: `Mod: ${modeLabel}`,
      plateNumber: selectedVehicle?.plate ?? 'Tüm Araçlar',
      periodStart: reportQuery.data?.periodStart
        ? formatDateLabel(reportQuery.data.periodStart)
        : undefined,
      periodEnd: reportQuery.data?.periodEnd
        ? formatDateLabel(reportQuery.data.periodEnd)
        : undefined,
      orientation: 'landscape',
      summary: summaryItems,
      columns: PRINT_COLUMNS,
      rows: printFooterRow ? [...printRows, printFooterRow] : printRows,
    });
  };

  const handleServerExport = async (format: 'csv' | 'json') => {
    setFeedback(null);
    try {
      await exportMutation.mutateAsync({
        reportType: 'vehicle-earnings',
        format,
        filters: queryFilters,
        fileName: `arac-kazanc-${selectedVehicle?.plate ?? 'tum-araclar'}.${format}`,
      });
      setFeedback({
        tone: 'info',
        message: `${format.toUpperCase()} dosyası indirildi.`,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Dışa aktarma başarısız oldu.';
      setFeedback({ tone: 'error', message });
    }
  };

  const handlePdfDownload = () => {
    setFeedback(null);
    const blob = buildPdfBlob();
    downloadPdfBlob(
      blob,
      `arac-kazanc-${selectedVehicle?.plate ?? 'tum-araclar'}.pdf`,
    );
    setFeedback({ tone: 'info', message: 'PDF raporu indirildi.' });
  };

  const handleShare = async () => {
    if (!summary) {
      return;
    }
    setFeedback(null);
    const modeLabel =
      FILTER_MODE_OPTIONS.find((item) => item.value === mode)?.label ?? mode;
    const plateLabel = selectedVehicle?.plate ?? 'Tüm Araçlar';

    const lines = [
      `AAR Lojistik - Araç Kazanç Raporu`,
      `Dönem: ${periodDescription} (${modeLabel})`,
      `Araç: ${plateLabel}`,
      `Sefer Sayısı: ${summary.tripCount}`,
      `Navlun Geliri: ${formatCurrency(summary.completedTripsFreight)}`,
      `Diğer Gelir: ${formatCurrency(summary.otherIncome)}`,
      `Toplam Gider: ${formatCurrency(summary.totalExpenses)}`,
      `Şoför Hakediş: ${formatCurrency(summary.driverEarnings)}`,
      `Net Kazanç: ${formatCurrency(summary.netEarnings)}`,
    ];

    if (rows.length > 0 && rows.length <= 15) {
      lines.push('', 'Araç Dağılımı:');
      for (const row of rows) {
        lines.push(
          `- ${row.plate}: ${row.tripCount} sefer | Net ${formatCurrency(row.netEarnings)}`,
        );
      }
    }

    const result = await shareReportOrStatement({
      title: `Araç Kazanç Raporu (${plateLabel})`,
      text: lines.join('\n'),
      fileName: `arac-kazanc-${plateLabel}.pdf`,
    });

    if (result.shared) {
      setFeedback({
        tone: 'info',
        message:
          result.method === 'whatsapp'
            ? 'WhatsApp paylaşım penceresi açıldı.'
            : result.method === 'download'
              ? 'Paylaşım için PDF dosyası indirildi.'
              : 'Rapor paylaşıldı.',
      });
    }
  };

  const handleResetFilters = () => {
    setMode('month');
    setVehicleId('');
    setYear(currentYear);
    setMonth(currentMonth);
    setSelectedDay(todayIso);
    setWeekAnchorDate(todayIso);
    setDateFrom(monthStartIso);
    setDateTo(todayIso);
    setSelectedTripId('');
    setFeedback(null);
  };

  const isExportDisabled =
    reportQuery.isLoading || !reportQuery.data || rows.length === 0;
  const activeModeLabel =
    FILTER_MODE_OPTIONS.find((item) => item.value === mode)?.label ?? mode;

  return (
    <div className="space-y-4">
      <div className="no-print space-y-4">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Araç Kazanç Raporu
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Plaka ve dönem bazında navlun, gider ve net araç kârlılığı.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isExportDisabled || exportMutation.isPending}
              onClick={() => handleServerExport('csv')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:pointer-events-none disabled:opacity-40"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              CSV
            </button>
            <button
              type="button"
              disabled={isExportDisabled || exportMutation.isPending}
              onClick={() => handleServerExport('json')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:pointer-events-none disabled:opacity-40"
            >
              <FileJson className="h-4 w-4" aria-hidden="true" />
              JSON
            </button>
            <button
              type="button"
              disabled={isExportDisabled}
              onClick={handlePdfDownload}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:pointer-events-none disabled:opacity-40"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              PDF
            </button>
            <button
              type="button"
              disabled={isExportDisabled}
              onClick={() => window.print()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:pointer-events-none disabled:opacity-40"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Yazdır
            </button>
            <button
              type="button"
              disabled={isExportDisabled}
              onClick={handleShare}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:pointer-events-none disabled:opacity-40"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              Paylaş / WhatsApp
            </button>
          </div>
        </header>

        {feedback && (
          <div
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            className={clsx(
              'rounded-md border px-3.5 py-2.5 text-xs font-medium',
              feedback.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-slate-200 bg-white text-slate-700',
            )}
          >
            {feedback.message}
          </div>
        )}

        <section
          aria-label="Rapor filtreleri"
          className="rounded-lg border border-slate-200 bg-white p-4"
        >
          <div className="flex flex-col gap-3">
            <div
              role="group"
              aria-label="Rapor modu"
              className="flex flex-wrap gap-1.5"
            >
              {FILTER_MODE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={mode === option.value}
                  onClick={() => {
                    setMode(option.value);
                    if (option.value !== 'trip') {
                      setSelectedTripId('');
                    }
                  }}
                  className={clsx(
                    'min-h-[40px] rounded-md border px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                    mode === option.value
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="vehicle-earnings-plate"
                  className="block text-xs font-medium text-slate-600"
                >
                  Araç / Plaka
                </label>
                <select
                  id="vehicle-earnings-plate"
                  value={vehicleId}
                  onChange={(event) => {
                    setVehicleId(event.target.value);
                    setSelectedTripId('');
                  }}
                  className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                >
                  <option value="">Tüm Araçlar</option>
                  {vehicles.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.plate}
                      {vehicle.currentDriver?.fullName
                        ? ` — ${vehicle.currentDriver.fullName}`
                        : ''}
                    </option>
                  ))}
                </select>
              </div>

              {(mode === 'month' || mode === 'year') && (
                <div>
                  <label
                    htmlFor="vehicle-earnings-year"
                    className="block text-xs font-medium text-slate-600"
                  >
                    Yıl
                  </label>
                  <select
                    id="vehicle-earnings-year"
                    value={year}
                    onChange={(event) => setYear(Number(event.target.value))}
                    className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    {yearOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {mode === 'month' && (
                <div>
                  <label
                    htmlFor="vehicle-earnings-month"
                    className="block text-xs font-medium text-slate-600"
                  >
                    Ay
                  </label>
                  <select
                    id="vehicle-earnings-month"
                    value={month}
                    onChange={(event) => setMonth(Number(event.target.value))}
                    className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    {MONTH_OPTIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {mode === 'day' && (
                <div>
                  <label
                    htmlFor="vehicle-earnings-day"
                    className="block text-xs font-medium text-slate-600"
                  >
                    Gün
                  </label>
                  <input
                    id="vehicle-earnings-day"
                    type="date"
                    value={selectedDay}
                    onChange={(event) => setSelectedDay(event.target.value)}
                    className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
              )}

              {mode === 'week' && (
                <div>
                  <label
                    htmlFor="vehicle-earnings-week"
                    className="block text-xs font-medium text-slate-600"
                  >
                    Hafta (Pzt–Paz: {formatDateLabel(weekBounds.start)} –{' '}
                    {formatDateLabel(weekBounds.end)})
                  </label>
                  <input
                    id="vehicle-earnings-week"
                    type="date"
                    value={weekAnchorDate}
                    onChange={(event) => setWeekAnchorDate(event.target.value)}
                    className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  />
                </div>
              )}

              {(mode === 'range' || mode === 'trip') && (
                <>
                  <div>
                    <label
                      htmlFor="vehicle-earnings-from"
                      className="block text-xs font-medium text-slate-600"
                    >
                      Başlangıç Tarihi
                    </label>
                    <input
                      id="vehicle-earnings-from"
                      type="date"
                      value={dateFrom}
                      onChange={(event) => setDateFrom(event.target.value)}
                      className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="vehicle-earnings-to"
                      className="block text-xs font-medium text-slate-600"
                    >
                      Bitiş Tarihi
                    </label>
                    <input
                      id="vehicle-earnings-to"
                      type="date"
                      value={dateTo}
                      onChange={(event) => setDateTo(event.target.value)}
                      className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                </>
              )}

              {mode === 'trip' && (
                <div>
                  <label
                    htmlFor="vehicle-earnings-trip"
                    className="block text-xs font-medium text-slate-600"
                  >
                    Sefer Seçimi (Opsiyonel)
                  </label>
                  <select
                    id="vehicle-earnings-trip"
                    value={selectedTripId}
                    onChange={(event) => setSelectedTripId(event.target.value)}
                    className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    <option value="">Aralıktaki Tüm Seferler</option>
                    {(tripsQuery.data ?? []).map((trip) => (
                      <option key={trip.id} value={trip.id}>
                        {trip.tripNo} · {trip.plateSnapshot || '-'} ·{' '}
                        {trip.origin}–{trip.destination} (
                        {formatDateLabel(trip.tripDate)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {mode === 'trip' && (
              <p className="text-xs text-slate-500">
                Sefer bazlı modda sabit şoför maaş maliyeti düşülmeden sefer
                kârlılığı hesaplanır.
              </p>
            )}
          </div>
        </section>

        <AdaptiveDataView
          data={rows}
          columns={columns}
          keyExtractor={(row) => row.vehicleId}
          isLoading={reportQuery.isLoading}
          error={reportQuery.error?.message ?? null}
          onRetry={() => {
            void reportQuery.refetch();
          }}
          defaultSortKey="netEarnings"
          defaultSortDirection="desc"
          caption={`Araç Kazanç Raporu (${periodDescription})`}
          emptyTitle="Araç kazanç kaydı bulunamadı"
          emptyDescription="Seçili dönem veya plaka filtresi için raporlanacak veri yok."
          emptyAction={
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Filtreleri Sıfırla
            </button>
          }
        />

        {summary && rows.length > 0 && (
          <section
            aria-label="Genel toplamlar"
            className="rounded-lg border border-slate-200 bg-white p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Toplam Özet ({summary.vehicleCount} Araç · {summary.tripCount}{' '}
                Sefer)
              </h2>
              <span className="text-xs tabular-nums text-slate-500">
                {periodDescription}
              </span>
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Navlun
                </dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                  {formatCurrency(summary.completedTripsFreight)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Diğer Gelir
                </dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                  {formatCurrency(summary.otherIncome)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Faturalı Gider
                </dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                  {formatCurrency(summary.invoicedNetExpense)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Toplam Gider
                </dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                  {formatCurrency(summary.totalExpenses)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Şoför Hakediş
                </dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                  {formatCurrency(summary.driverEarnings)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Net Kazanç
                </dt>
                <dd
                  className={clsx(
                    'mt-0.5 text-sm font-bold tabular-nums',
                    summary.netEarnings > 0 && 'text-emerald-700',
                    summary.netEarnings < 0 && 'text-red-700',
                    summary.netEarnings === 0 && 'text-slate-900',
                  )}
                >
                  {formatCurrency(summary.netEarnings)}
                </dd>
              </div>
            </dl>
          </section>
        )}
      </div>

      <div className="hidden print:block">
        <A4LandscapeReport
          title="ARAÇ KAZANÇ RAPORU"
          subtitle={`${activeModeLabel} Görünüm`}
          meta={[
            { label: 'Dönem', value: periodDescription },
            { label: 'Araç', value: selectedVehicle?.plate ?? 'Tüm Araçlar' },
            { label: 'Mod', value: activeModeLabel },
            {
              label: 'Toplam Sefer',
              value: String(summary?.tripCount ?? 0),
            },
          ]}
          summary={
            summary
              ? [
                  {
                    label: 'Navlun Geliri',
                    value: formatCurrency(summary.completedTripsFreight),
                  },
                  {
                    label: 'Diğer Gelir',
                    value: formatCurrency(summary.otherIncome),
                  },
                  {
                    label: 'Toplam Gider',
                    value: formatCurrency(summary.totalExpenses),
                  },
                  {
                    label: 'Şoför Hakediş',
                    value: formatCurrency(summary.driverEarnings),
                  },
                  {
                    label: 'Net Kazanç',
                    value: formatCurrency(summary.netEarnings),
                    tone:
                      summary.netEarnings > 0
                        ? 'positive'
                        : summary.netEarnings < 0
                          ? 'negative'
                          : 'default',
                  },
                ]
              : undefined
          }
          columns={PRINT_COLUMNS}
          rows={printRows}
          footerRow={printFooterRow}
        />
      </div>
    </div>
  );
}

export default VehicleEarningsPage;
