import { useMemo, useState } from 'react';
import {
  AlertCircle,
  FileJson,
  FileSpreadsheet,
  FileText,
  Inbox,
  Printer,
  RefreshCw,
  RotateCcw,
  Share2,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  EXPENSE_CATEGORY_LABELS,
  REPORT_PERIOD_MODE_LABELS,
  ReportPeriodMode,
} from '@aar/shared-domain';
import {
  useExportReport,
  useGeneralReport,
  type GeneralReportFilters,
} from '../../hooks/use-reports';
import { downloadPdfBlob, generateReportPdf } from '../../lib/pdf';
import { shareReportOrStatement } from '../../lib/share';
import {
  A4LandscapeReport,
  type PrintReportColumn,
  type PrintReportRow,
} from '../../print-templates/A4LandscapeReport';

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

const QUARTER_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: '1. Çeyrek (Oca–Mar)' },
  { value: 2, label: '2. Çeyrek (Nis–Haz)' },
  { value: 3, label: '3. Çeyrek (Tem–Eyl)' },
  { value: 4, label: '4. Çeyrek (Eki–Ara)' },
];

const PRINT_COLUMNS: ReadonlyArray<PrintReportColumn> = [
  { key: 'group', header: 'Bölüm', align: 'left' },
  { key: 'item', header: 'Kalem', align: 'left' },
  { key: 'detail', header: 'Açıklama', align: 'left' },
  { key: 'amount', header: 'Tutar', align: 'right' },
];

function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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

export function GeneralReportPage() {
  const today = useMemo(() => new Date(), []);
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  const currentQuarter = Math.ceil(currentMonth / 3);
  const todayIso = useMemo(() => toIsoDate(today), [today]);
  const monthStartIso = useMemo(
    () => toIsoDate(new Date(currentYear, currentMonth - 1, 1)),
    [currentYear, currentMonth],
  );

  const [periodMode, setPeriodMode] = useState<ReportPeriodMode>(
    ReportPeriodMode.MONTHLY,
  );
  const [year, setYear] = useState<number>(currentYear);
  const [month, setMonth] = useState<number>(currentMonth);
  const [quarter, setQuarter] = useState<number>(currentQuarter);
  const [dateFrom, setDateFrom] = useState<string>(monthStartIso);
  const [dateTo, setDateTo] = useState<string>(todayIso);
  const [feedback, setFeedback] = useState<{
    tone: 'info' | 'error';
    message: string;
  } | null>(null);

  const filters = useMemo<GeneralReportFilters>(() => {
    switch (periodMode) {
      case ReportPeriodMode.MONTHLY:
        return { periodMode, year, month };
      case ReportPeriodMode.QUARTERLY:
        return { periodMode, year, quarter };
      case ReportPeriodMode.YEARLY:
        return { periodMode, year };
      case ReportPeriodMode.CUSTOM:
        return {
          periodMode,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        };
    }
  }, [dateFrom, dateTo, month, periodMode, quarter, year]);

  const reportQuery = useGeneralReport(filters);
  const exportMutation = useExportReport();
  const report = reportQuery.data;

  const yearOptions = useMemo(
    () => Array.from({ length: 6 }, (_, index) => currentYear - index),
    [currentYear],
  );

  const periodDescription = useMemo(() => {
    if (report?.periodStart || report?.periodEnd) {
      return `${formatDateLabel(report.periodStart)} - ${formatDateLabel(report.periodEnd)}`;
    }
    if (periodMode === ReportPeriodMode.CUSTOM) {
      return `${formatDateLabel(dateFrom)} - ${formatDateLabel(dateTo)}`;
    }
    if (periodMode === ReportPeriodMode.MONTHLY) {
      const monthName =
        MONTH_OPTIONS.find((item) => item.value === month)?.label ?? String(month);
      return `${monthName} ${year}`;
    }
    if (periodMode === ReportPeriodMode.QUARTERLY) {
      return `${year} / ${quarter}. Çeyrek`;
    }
    return `${year}`;
  }, [
    dateFrom,
    dateTo,
    month,
    periodMode,
    quarter,
    report?.periodEnd,
    report?.periodStart,
    year,
  ]);

  const isEmptyReport = Boolean(
    report &&
      report.tripCount === 0 &&
      report.invoicesBase === 0 &&
      report.uninvoicedCompletedTripsFreight === 0 &&
      report.otherIncome === 0 &&
      report.totalNetExpenses === 0 &&
      report.driverEarnings === 0,
  );

  const breakdownRows = useMemo<ReadonlyArray<PrintReportRow>>(() => {
    if (!report) {
      return [];
    }
    return [
      {
        group: 'Gelirler (+)',
        item: 'Faturalar Matrahı',
        detail: `KDV: ${formatCurrency(report.invoicesVat)} · Tevkifat: ${formatCurrency(report.invoicesWithhold)} · Net: ${formatCurrency(report.invoicesNet)}`,
        amount: formatCurrency(report.invoicesBase),
      },
      {
        group: 'Gelirler (+)',
        item: 'Faturasız Tamamlanan Seferler',
        detail: `${report.completedTripCount} / ${report.tripCount} tamamlanan sefer`,
        amount: formatCurrency(report.uninvoicedCompletedTripsFreight),
      },
      {
        group: 'Gelirler (+)',
        item: 'Diğer Gelirler',
        detail: 'Fatura ve sefer dışı gelir kayıtları',
        amount: formatCurrency(report.otherIncome),
      },
      {
        group: 'Gelir Toplamı',
        item: 'Toplam Gelir',
        detail: 'Fatura Matrahı + Faturasız Seferler + Diğer Gelir',
        amount: formatCurrency(report.totalIncome),
      },
      {
        group: 'Giderler (-)',
        item: 'Net Giderler',
        detail: `Faturalı Net: ${formatCurrency(report.invoicedNetExpenses)} · Faturasız: ${formatCurrency(report.uninvoicedExpenses)} · Belirsiz: ${formatCurrency(report.unspecifiedExpenses)}`,
        amount: `-${formatCurrency(report.totalNetExpenses)}`,
      },
      {
        group: 'Giderler (-)',
        item: 'Şoför Hakedişleri',
        detail: `Ödenen: ${formatCurrency(report.driverPayments)}${typeof report.driverBalance === 'number' ? ` · Bakiye: ${formatCurrency(report.driverBalance)}` : ''}`,
        amount: `-${formatCurrency(report.driverEarnings)}`,
      },
    ];
  }, [report]);

  const printFooterRow = useMemo<PrintReportRow | undefined>(() => {
    if (!report) {
      return undefined;
    }
    return {
      group: 'SONUÇ',
      item: 'BASİT FARK',
      detail: 'Toplam Gelir - (Net Giderler + Şoför Hakedişleri)',
      amount: formatCurrency(report.simpleDiff),
    };
  }, [report]);

  const handleServerExport = async (format: 'csv' | 'json') => {
    setFeedback(null);
    try {
      await exportMutation.mutateAsync({
        reportType: 'general',
        format,
        filters,
        fileName: `genel-rapor-basit-fark.${format}`,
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
    if (!report) {
      return;
    }
    setFeedback(null);
    const blob = generateReportPdf({
      title: 'GENEL RAPOR (BASIT FARK)',
      subtitle: `Dönem Modu: ${REPORT_PERIOD_MODE_LABELS[periodMode]}`,
      periodStart: formatDateLabel(report.periodStart),
      periodEnd: formatDateLabel(report.periodEnd),
      orientation: 'landscape',
      summary: [
        { label: 'Toplam Gelir', value: formatCurrency(report.totalIncome) },
        { label: 'Net Giderler', value: formatCurrency(report.totalNetExpenses) },
        { label: 'Şoför Hakediş', value: formatCurrency(report.driverEarnings) },
        { label: 'Basit Fark', value: formatCurrency(report.simpleDiff) },
      ],
      columns: PRINT_COLUMNS,
      rows: printFooterRow ? [...breakdownRows, printFooterRow] : breakdownRows,
    });
    downloadPdfBlob(blob, 'genel-rapor-basit-fark.pdf');
    setFeedback({ tone: 'info', message: 'PDF raporu indirildi.' });
  };

  const handleShare = async () => {
    if (!report) {
      return;
    }
    setFeedback(null);
    const text = [
      'AAR Lojistik - Genel Rapor (Basit Fark)',
      `Dönem: ${periodDescription}`,
      '',
      `Faturalar Matrahı: ${formatCurrency(report.invoicesBase)}`,
      `Faturasız Tamamlanan Seferler: ${formatCurrency(report.uninvoicedCompletedTripsFreight)}`,
      `Diğer Gelirler: ${formatCurrency(report.otherIncome)}`,
      `Toplam Gelir: ${formatCurrency(report.totalIncome)}`,
      '',
      `Net Giderler: ${formatCurrency(report.totalNetExpenses)}`,
      `Şoför Hakedişleri: ${formatCurrency(report.driverEarnings)}`,
      '',
      `Basit Fark: ${formatCurrency(report.simpleDiff)}`,
    ].join('\n');

    const result = await shareReportOrStatement({
      title: `Genel Rapor (${periodDescription})`,
      text,
      fileName: 'genel-rapor-basit-fark.pdf',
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
    setPeriodMode(ReportPeriodMode.MONTHLY);
    setYear(currentYear);
    setMonth(currentMonth);
    setQuarter(currentQuarter);
    setDateFrom(monthStartIso);
    setDateTo(todayIso);
    setFeedback(null);
  };

  const isExportDisabled = reportQuery.isLoading || !report || isEmptyReport;

  return (
    <div className="space-y-4">
      <div className="no-print space-y-4">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Genel Rapor
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Basit Fark analizi: gelir kalemleri, net giderler ve şoför
              hakedişleri özeti.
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
          aria-label="Tarih aralığı filtresi"
          className="rounded-lg border border-slate-200 bg-white p-4"
        >
          <div className="flex flex-col gap-3">
            <div
              role="group"
              aria-label="Dönem modu"
              className="flex flex-wrap gap-1.5"
            >
              {(
                [
                  ReportPeriodMode.MONTHLY,
                  ReportPeriodMode.QUARTERLY,
                  ReportPeriodMode.YEARLY,
                  ReportPeriodMode.CUSTOM,
                ] as const
              ).map((modeValue) => (
                <button
                  key={modeValue}
                  type="button"
                  aria-pressed={periodMode === modeValue}
                  onClick={() => setPeriodMode(modeValue)}
                  className={clsx(
                    'min-h-[40px] rounded-md border px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                    periodMode === modeValue
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900',
                  )}
                >
                  {REPORT_PERIOD_MODE_LABELS[modeValue]}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {periodMode !== ReportPeriodMode.CUSTOM && (
                <div>
                  <label
                    htmlFor="general-report-year"
                    className="block text-xs font-medium text-slate-600"
                  >
                    Yıl
                  </label>
                  <select
                    id="general-report-year"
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

              {periodMode === ReportPeriodMode.MONTHLY && (
                <div>
                  <label
                    htmlFor="general-report-month"
                    className="block text-xs font-medium text-slate-600"
                  >
                    Ay
                  </label>
                  <select
                    id="general-report-month"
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

              {periodMode === ReportPeriodMode.QUARTERLY && (
                <div>
                  <label
                    htmlFor="general-report-quarter"
                    className="block text-xs font-medium text-slate-600"
                  >
                    Çeyrek
                  </label>
                  <select
                    id="general-report-quarter"
                    value={quarter}
                    onChange={(event) => setQuarter(Number(event.target.value))}
                    className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  >
                    {QUARTER_OPTIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {periodMode === ReportPeriodMode.CUSTOM && (
                <>
                  <div>
                    <label
                      htmlFor="general-report-from"
                      className="block text-xs font-medium text-slate-600"
                    >
                      Başlangıç Tarihi
                    </label>
                    <input
                      id="general-report-from"
                      type="date"
                      value={dateFrom}
                      onChange={(event) => setDateFrom(event.target.value)}
                      className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="general-report-to"
                      className="block text-xs font-medium text-slate-600"
                    >
                      Bitiş Tarihi
                    </label>
                    <input
                      id="general-report-to"
                      type="date"
                      value={dateTo}
                      onChange={(event) => setDateTo(event.target.value)}
                      className="mt-1 block min-h-[44px] w-full rounded-md border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 transition-colors duration-150 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        </section>

        {reportQuery.error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50/70 p-6 text-center"
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-red-200 bg-white text-red-700">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-900">
              Genel rapor yüklenemedi
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {reportQuery.error.message}
            </p>
            <button
              type="button"
              onClick={() => {
                void reportQuery.refetch();
              }}
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Tekrar Dene
            </button>
          </div>
        )}

        {reportQuery.isLoading && (
          <div
            aria-busy="true"
            aria-label="Genel rapor yükleniyor"
            className="space-y-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={index}
                  className="rounded-lg border border-slate-200 bg-white p-4"
                >
                  <div className="h-3.5 w-24 animate-pulse rounded bg-slate-200" />
                  <div className="mt-3 h-7 w-36 animate-pulse rounded bg-slate-200" />
                </div>
              ))}
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="space-y-3">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div
                    key={index}
                    className="flex items-center justify-between border-b border-slate-100 pb-3 last:border-b-0 last:pb-0"
                  >
                    <div className="h-4 w-48 animate-pulse rounded bg-slate-200" />
                    <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {!reportQuery.isLoading && !reportQuery.error && isEmptyReport && (
          <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
              <Inbox className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-900">
              Seçili dönem için finansal hareket yok
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {periodDescription} aralığında fatura, sefer veya gider kaydı
              bulunamadı.
            </p>
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Bu Aya Dön
              </button>
            </div>
          </div>
        )}

        {!reportQuery.isLoading && !reportQuery.error && report && !isEmptyReport && (
          <>
            <section
              aria-label="Özet göstergeler"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Toplam Gelir
                </p>
                <p className="mt-1.5 text-xl font-bold tabular-nums tracking-tight text-slate-900">
                  {formatCurrency(report.totalIncome)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {report.completedTripCount} / {report.tripCount} tamamlanan
                  sefer
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Net Giderler
                </p>
                <p className="mt-1.5 text-xl font-bold tabular-nums tracking-tight text-slate-900">
                  {formatCurrency(report.totalNetExpenses)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Faturalı KDV hariç + faturasız
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Şoför Hakedişleri
                </p>
                <p className="mt-1.5 text-xl font-bold tabular-nums tracking-tight text-slate-900">
                  {formatCurrency(report.driverEarnings)}
                </p>
                <p className="mt-1 text-xs tabular-nums text-slate-500">
                  Ödenen: {formatCurrency(report.driverPayments)}
                </p>
              </div>

              <div
                className={clsx(
                  'rounded-lg border p-4',
                  report.simpleDiff >= 0
                    ? 'border-emerald-200 bg-emerald-50/60'
                    : 'border-red-200 bg-red-50/60',
                )}
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Basit Fark
                </p>
                <p
                  className={clsx(
                    'mt-1.5 text-xl font-bold tabular-nums tracking-tight',
                    report.simpleDiff >= 0
                      ? 'text-emerald-800'
                      : 'text-red-800',
                  )}
                >
                  {formatCurrency(report.simpleDiff)}
                </p>
                <p className="mt-1 text-xs tabular-nums text-slate-600">
                  {periodDescription}
                </p>
              </div>
            </section>

            <section
              aria-label="Basit Fark kırılımı"
              className="overflow-hidden rounded-lg border border-slate-200 bg-white"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
                <h2 className="text-sm font-semibold tracking-tight text-slate-900">
                  Basit Fark Hesaplama Kırılımı
                </h2>
                <span className="text-xs tabular-nums text-slate-500">
                  {periodDescription}
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                <div className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      Faturalar Matrahı
                    </p>
                    <p className="text-xs tabular-nums text-slate-500">
                      KDV: {formatCurrency(report.invoicesVat)} · Tevkifat:{' '}
                      {formatCurrency(report.invoicesWithhold)} · Tahsil Edilecek
                      Net: {formatCurrency(report.invoicesNet)}
                    </p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-slate-900">
                    +{formatCurrency(report.invoicesBase)}
                  </p>
                </div>

                <div className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      Faturasız Tamamlanan Seferler
                    </p>
                    <p className="text-xs text-slate-500">
                      Tamamlanmış ancak henüz faturaya bağlanmamış sefer navlunu
                    </p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-slate-900">
                    +{formatCurrency(report.uninvoicedCompletedTripsFreight)}
                  </p>
                </div>

                <div className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      Diğer Gelirler
                    </p>
                    <p className="text-xs text-slate-500">
                      Sefer ve fatura dışı ek gelir kayıtları
                    </p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-slate-900">
                    +{formatCurrency(report.otherIncome)}
                  </p>
                </div>

                <div className="flex flex-col gap-1 bg-slate-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    Toplam Gelir
                  </p>
                  <p className="text-sm font-bold tabular-nums text-slate-900">
                    {formatCurrency(report.totalIncome)}
                  </p>
                </div>

                <div className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      Net Giderler
                    </p>
                    <p className="text-xs tabular-nums text-slate-500">
                      Faturalı Net: {formatCurrency(report.invoicedNetExpenses)}{' '}
                      · Faturasız: {formatCurrency(report.uninvoicedExpenses)} ·
                      Belirsiz: {formatCurrency(report.unspecifiedExpenses)}
                    </p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-red-700">
                    -{formatCurrency(report.totalNetExpenses)}
                  </p>
                </div>

                <div className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      Şoför Hakedişleri
                    </p>
                    <p className="text-xs tabular-nums text-slate-500">
                      Dönem Ödemeleri: {formatCurrency(report.driverPayments)}
                      {typeof report.driverBalance === 'number'
                        ? ` · Kalan Bakiye: ${formatCurrency(report.driverBalance)}`
                        : ''}
                    </p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-red-700">
                    -{formatCurrency(report.driverEarnings)}
                  </p>
                </div>

                <div className="flex flex-col gap-1 bg-slate-900 px-4 py-4 text-white sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-wider">
                      Basit Fark
                    </p>
                    <p className="text-xs text-slate-300">
                      Toplam Gelir − (Net Giderler + Şoför Hakedişleri)
                    </p>
                  </div>
                  <p
                    className={clsx(
                      'text-lg font-bold tabular-nums',
                      report.simpleDiff >= 0
                        ? 'text-emerald-300'
                        : 'text-red-300',
                    )}
                  >
                    {formatCurrency(report.simpleDiff)}
                  </p>
                </div>
              </div>
            </section>

            {(typeof report.customerPayments === 'number' ||
              typeof report.customerReceivables === 'number') && (
              <section
                aria-label="Müşteri tahsilat durumu"
                className="grid grid-cols-1 gap-3 sm:grid-cols-2"
              >
                {typeof report.customerPayments === 'number' && (
                  <div className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                      Dönem Müşteri Tahsilatları
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                      {formatCurrency(report.customerPayments)}
                    </p>
                  </div>
                )}
                {typeof report.customerReceivables === 'number' && (
                  <div className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                      Açık Müşteri Alacakları
                    </p>
                    <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                      {formatCurrency(report.customerReceivables)}
                    </p>
                  </div>
                )}
              </section>
            )}

            {report.expensesByCategory && report.expensesByCategory.length > 0 && (
              <section
                aria-label="Kategori bazlı gider dağılımı"
                className="overflow-hidden rounded-lg border border-slate-200 bg-white"
              >
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <h2 className="text-sm font-semibold tracking-tight text-slate-900">
                    Kategori Bazlı Gider Dağılımı
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50/70">
                      <tr>
                        <th
                          scope="col"
                          className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          Kategori
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          Kayıt
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          Brüt Tutar
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          KDV
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          Net Tutar
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.expensesByCategory.map((item) => (
                        <tr key={item.category}>
                          <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-900">
                            {EXPENSE_CATEGORY_LABELS[item.category] ??
                              item.category}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-600">
                            {item.count}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-700">
                            {formatCurrency(item.amount)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-600">
                            {formatCurrency(item.vatAmount)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                            {formatCurrency(item.netAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {report.monthlySeries && report.monthlySeries.length > 0 && (
              <section
                aria-label="Dönemsel trend"
                className="overflow-hidden rounded-lg border border-slate-200 bg-white"
              >
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <h2 className="text-sm font-semibold tracking-tight text-slate-900">
                    Aylık Özet Serisi
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50/70">
                      <tr>
                        <th
                          scope="col"
                          className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          Dönem
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          Gelir
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          Net Gider
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          Şoför Hakediş
                        </th>
                        <th
                          scope="col"
                          className="px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wider text-slate-600"
                        >
                          Basit Fark
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.monthlySeries.map((point) => (
                        <tr key={point.period}>
                          <td className="whitespace-nowrap px-4 py-2.5 font-medium tabular-nums text-slate-900">
                            {point.period}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-700">
                            {formatCurrency(point.income)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-700">
                            {formatCurrency(point.expenses)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-700">
                            {formatCurrency(point.driverEarnings)}
                          </td>
                          <td
                            className={clsx(
                              'whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums',
                              point.simpleDiff >= 0
                                ? 'text-emerald-700'
                                : 'text-red-700',
                            )}
                          >
                            {formatCurrency(point.simpleDiff)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {report && (
        <div className="hidden print:block">
          <A4LandscapeReport
            title="GENEL RAPOR (BASİT FARK)"
            subtitle={`Dönem Modu: ${REPORT_PERIOD_MODE_LABELS[periodMode]}`}
            meta={[
              { label: 'Dönem', value: periodDescription },
              {
                label: 'Tamamlanan Sefer',
                value: `${report.completedTripCount} / ${report.tripCount}`,
              },
              {
                label: 'Toplam Gelir',
                value: formatCurrency(report.totalIncome),
              },
              {
                label: 'Basit Fark',
                value: formatCurrency(report.simpleDiff),
              },
            ]}
            summary={[
              {
                label: 'Toplam Gelir',
                value: formatCurrency(report.totalIncome),
              },
              {
                label: 'Net Giderler',
                value: formatCurrency(report.totalNetExpenses),
              },
              {
                label: 'Şoför Hakediş',
                value: formatCurrency(report.driverEarnings),
              },
              {
                label: 'Basit Fark',
                value: formatCurrency(report.simpleDiff),
                tone: report.simpleDiff >= 0 ? 'positive' : 'negative',
              },
            ]}
            columns={PRINT_COLUMNS}
            rows={breakdownRows}
            footerRow={printFooterRow}
          />
        </div>
      )}
    </div>
  );
}

export default GeneralReportPage;
