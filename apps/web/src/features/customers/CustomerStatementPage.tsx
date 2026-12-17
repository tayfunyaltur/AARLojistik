import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Download,
  Printer,
  RefreshCw,
  Share2,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  CUSTOMER_PAYMENT_METHOD_LABELS,
  CUSTOMER_TYPE_LABELS,
  type CustomerPaymentMethod,
  type CustomerType,
} from '@aar/shared-domain';
import {
  AdaptiveDataView,
  type AdaptiveColumn,
} from '../../components/responsive/AdaptiveDataView';
import {
  useCustomerStatement,
  type CustomerStatement,
  type CustomerStatementEntry,
} from '../../hooks/use-customers';
import {
  downloadPdfBlob,
  generateCustomerStatementPdf,
} from '../../lib/pdf';
import {
  shareReportOrStatement,
  WHATSAPP_TEXT_LIMIT,
} from '../../lib/share';

const CURRENCY_FORMATTER = new Intl.NumberFormat('tr-TR', {
  style: 'currency',
  currency: 'TRY',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatTry(value: number): string {
  return CURRENCY_FORMATTER.format(value);
}

function formatDateTr(value?: string): string {
  if (!value) {
    return '—';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat('tr-TR').format(parsed);
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getDefaultDateRange(): { dateFrom: string; dateTo: string } {
  const now = new Date();
  const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
  return {
    dateFrom: toIsoDate(firstDay),
    dateTo: toIsoDate(now),
  };
}

const PAYMENT_METHOD_BADGE_STYLES: Record<
  Exclude<CustomerPaymentMethod, 'STANDARD'>,
  string
> = {
  FUEL_OFFSET: 'border-sky-200 bg-sky-50 text-sky-800',
  KREDI_KARTI: 'border-violet-200 bg-violet-50 text-violet-800',
  NAKIT: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  HAVALE_EFT: 'border-slate-200 bg-slate-100 text-slate-700',
  CARI_MAHSUP: 'border-amber-200 bg-amber-50 text-amber-800',
};

const CARI_TYPE_BADGE_STYLES: Record<CustomerType, string> = {
  MUSTERI: 'border-slate-200 bg-slate-100 text-slate-700',
  TEDARIKCI: 'border-amber-200 bg-amber-50 text-amber-800',
  MUSTERI_TEDARIKCI: 'border-sky-200 bg-sky-50 text-sky-800',
};

function getDisplayPaymentMethod(
  entry: CustomerStatementEntry,
): Exclude<CustomerPaymentMethod, 'STANDARD'> | null {
  const method = entry.paymentMethod;
  if (
    method === 'FUEL_OFFSET' ||
    method === 'KREDI_KARTI' ||
    method === 'NAKIT' ||
    method === 'HAVALE_EFT' ||
    method === 'CARI_MAHSUP'
  ) {
    return method;
  }
  return null;
}

function resolveCustomerName(statement: CustomerStatement): string {
  const trimmed = statement.customerName.trim();
  return trimmed.length > 0 ? trimmed : 'Cari Hesap';
}

function getBalanceStatus(balance: number): {
  label: string;
  badgeClass: string;
  valueClass: string;
} {
  if (balance > 0) {
    return {
      label: 'Alacaklıyız',
      badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      valueClass: 'text-emerald-700',
    };
  }
  if (balance < 0) {
    return {
      label: 'Borçluyuz',
      badgeClass: 'border-red-200 bg-red-50 text-red-800',
      valueClass: 'text-red-700',
    };
  }
  return {
    label: 'Dengede',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600',
    valueClass: 'text-slate-900',
  };
}

const ENTRY_TYPE_META: Record<
  NonNullable<CustomerStatementEntry['entryType']>,
  { label: string; className: string }
> = {
  INVOICE: {
    label: 'Fatura',
    className: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  TRIP: {
    label: 'Faturasız Sefer',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  PAYMENT: {
    label: 'Tahsilat',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  EXPENSE: {
    label: 'Gider / Alış',
    className: 'border-rose-200 bg-rose-50 text-rose-800',
  },
  OUTGOING_PAYMENT: {
    label: 'Ödeme',
    className: 'border-sky-200 bg-sky-50 text-sky-800',
  },
};

function buildStatementShareText(
  statement: CustomerStatement,
  dateFrom: string,
  dateTo: string,
): string {
  const customerName = resolveCustomerName(statement);
  const cariTypeLabel = CUSTOMER_TYPE_LABELS[statement.cariType] ?? statement.cariType;
  const balanceStatus = getBalanceStatus(statement.closingBalance);

  const lines: string[] = [
    `AAR Lojistik - Cari Hesap Ekstresi`,
    `Cari: ${customerName} (${cariTypeLabel})`,
  ];

  if (statement.taxNumber) {
    lines.push(`Vergi No: ${statement.taxNumber}`);
  }
  if (dateFrom || dateTo) {
    lines.push(`Dönem: ${formatDateTr(dateFrom)} - ${formatDateTr(dateTo)}`);
  }

  lines.push(
    '',
    `Devir Bakiye: ${formatTry(statement.openingBalance)}`,
    `Toplam Borç: ${formatTry(statement.totalDebit)}`,
    `Toplam Alacak: ${formatTry(statement.totalCredit)}`,
    `Kalan Bakiye: ${formatTry(statement.closingBalance)} (${balanceStatus.label})`,
    '',
    'Hareketler:',
  );

  for (const entry of statement.entries) {
    const typeLabel = entry.entryType ? ENTRY_TYPE_META[entry.entryType].label : 'Hareket';
    const paymentMethod = getDisplayPaymentMethod(entry);
    const methodPart = paymentMethod ? ` [${CUSTOMER_PAYMENT_METHOD_LABELS[paymentMethod]}]` : '';
    const docPart = entry.documentNo ? ` [${entry.documentNo}]` : '';
    const platePart = entry.vehiclePlate ? ` (${entry.vehiclePlate})` : '';
    const movement =
      entry.debit > 0
        ? `Borç: ${formatTry(entry.debit)}`
        : `Alacak: ${formatTry(entry.credit)}`;
    lines.push(
      `${formatDateTr(entry.date)} | ${typeLabel}${methodPart}${docPart}${platePart} | ${entry.description} | ${movement} | Bakiye: ${formatTry(entry.balance)}`,
    );
  }

  return lines.join('\n');
}

function createStatementPdfBlob(
  statement: CustomerStatement,
  dateFrom: string,
  dateTo: string,
): Blob {
  const customerName = resolveCustomerName(statement);
  return generateCustomerStatementPdf({
    customerName,
    taxNumber: statement.taxNumber ?? undefined,
    periodStart: dateFrom || statement.periodStart,
    periodEnd: dateTo || statement.periodEnd,
    openingBalance: statement.openingBalance,
    totalDebit: statement.totalDebit,
    totalCredit: statement.totalCredit,
    closingBalance: statement.closingBalance,
    currency: 'TRY',
    entries: statement.entries.map((entry) => {
      const typeLabel = entry.entryType ? ENTRY_TYPE_META[entry.entryType].label : null;
      const paymentMethod = getDisplayPaymentMethod(entry);
      const methodLabel = paymentMethod ? CUSTOMER_PAYMENT_METHOD_LABELS[paymentMethod] : null;
      const prefix = [typeLabel, methodLabel].filter(Boolean).join(' · ');
      const description = prefix ? `[${prefix}] ${entry.description}` : entry.description;

      return {
        date: formatDateTr(entry.date),
        documentNo: entry.documentNo,
        vehiclePlate: entry.vehiclePlate,
        description,
        debit: entry.debit,
        credit: entry.credit,
        balance: entry.balance,
      };
    }),
  });
}

export function CustomerStatementPage() {
  const params = useParams<{ customerId?: string; id?: string }>();
  const customerId = params.customerId ?? params.id;

  const defaults = useMemo(() => getDefaultDateRange(), []);
  const [dateFrom, setDateFrom] = useState(defaults.dateFrom);
  const [dateTo, setDateTo] = useState(defaults.dateTo);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [isSharing, setIsSharing] = useState(false);

  const statementQuery = useCustomerStatement(customerId, {
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  const statement = statementQuery.data;

  const applyPreset = (preset: 'thisMonth' | 'lastMonth' | 'last90' | 'all') => {
    const now = new Date();
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
      return;
    }
    if (preset === 'thisMonth') {
      setDateFrom(toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)));
      setDateTo(toIsoDate(now));
      return;
    }
    if (preset === 'lastMonth') {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      setDateFrom(toIsoDate(start));
      setDateTo(toIsoDate(end));
      return;
    }
    const start90 = new Date(now);
    start90.setDate(now.getDate() - 90);
    setDateFrom(toIsoDate(start90));
    setDateTo(toIsoDate(now));
  };

  const handleDownloadPdf = () => {
    if (!statement) {
      return;
    }
    const customerName = resolveCustomerName(statement);
    const blob = createStatementPdfBlob(statement, dateFrom, dateTo);
    const fileName = `ekstre-${customerName}`;
    downloadPdfBlob(blob, fileName);
  };

  const handleShare = async () => {
    if (!statement) {
      return;
    }
    setIsSharing(true);
    setShareFeedback(null);
    try {
      const customerName = resolveCustomerName(statement);
      const title = `${customerName} - Cari Hesap Ekstresi`;
      const text = buildStatementShareText(statement, dateFrom, dateTo);
      const pdfBlob =
        text.length > WHATSAPP_TEXT_LIMIT
          ? createStatementPdfBlob(statement, dateFrom, dateTo)
          : undefined;

      const result = await shareReportOrStatement({
        title,
        text,
        pdfBlob,
        fileName: `ekstre-${customerName}`,
      });

      if (result.usedPdfFallback) {
        setShareFeedback('Ekstre 6000 karakteri aştığı için PDF olarak paylaşıldı.');
      } else if (result.method === 'download') {
        setShareFeedback('Ekstre PDF olarak indirildi.');
      }
    } finally {
      setIsSharing(false);
    }
  };

  const columns: ReadonlyArray<AdaptiveColumn<CustomerStatementEntry>> = useMemo(
    () => [
      {
        key: 'date',
        header: 'Tarih',
        sortValue: (entry) => entry.date,
        render: (entry) => (
          <span className="tabular-nums text-slate-700">{formatDateTr(entry.date)}</span>
        ),
      },
      {
        key: 'entryType',
        header: 'Tür',
        sortValue: (entry) => entry.entryType ?? '',
        render: (entry) => {
          if (!entry.entryType) {
            return <span className="text-xs text-slate-500">Hareket</span>;
          }
          const meta = ENTRY_TYPE_META[entry.entryType];
          return (
            <span
              className={clsx(
                'inline-flex rounded border px-2 py-0.5 text-xs font-medium',
                meta.className,
              )}
            >
              {meta.label}
            </span>
          );
        },
      },
      {
        key: 'description',
        header: 'Açıklama',
        isPrimary: true,
        render: (entry) => {
          const paymentMethod = getDisplayPaymentMethod(entry);
          return (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="truncate font-medium text-slate-900">{entry.description}</p>
                {paymentMethod && (
                  <span
                    className={clsx(
                      'inline-flex shrink-0 items-center rounded border px-2 py-0.5 text-xs font-medium',
                      PAYMENT_METHOD_BADGE_STYLES[paymentMethod],
                    )}
                  >
                    {CUSTOMER_PAYMENT_METHOD_LABELS[paymentMethod]}
                  </span>
                )}
              </div>
              {(entry.documentNo || entry.vehiclePlate) && (
                <p className="text-xs text-slate-500">
                  {[entry.documentNo, entry.vehiclePlate].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          );
        },
      },
      {
        key: 'debit',
        header: 'Borç',
        align: 'right',
        sortValue: (entry) => entry.debit,
        render: (entry) => (
          <span className="tabular-nums text-slate-800">
            {entry.debit > 0 ? formatTry(entry.debit) : '—'}
          </span>
        ),
      },
      {
        key: 'credit',
        header: 'Alacak',
        align: 'right',
        sortValue: (entry) => entry.credit,
        render: (entry) => (
          <span className="tabular-nums text-emerald-700">
            {entry.credit > 0 ? formatTry(entry.credit) : '—'}
          </span>
        ),
      },
      {
        key: 'balance',
        header: 'Bakiye (₺)',
        align: 'right',
        isSecondary: true,
        sortValue: (entry) => entry.balance,
        render: (entry) => (
          <span
            className={clsx(
              'font-semibold tabular-nums',
              entry.balance < 0
                ? 'text-red-700'
                : entry.balance > 0
                  ? 'text-emerald-700'
                  : 'text-slate-900',
            )}
          >
            {formatTry(entry.balance)}
          </span>
        ),
      },
    ],
    [],
  );

  if (!customerId) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-red-200 bg-red-50/70 p-6 text-center"
      >
        <p className="text-sm font-semibold text-slate-900">Müşteri seçilmedi</p>
        <p className="mt-1 text-sm text-slate-600">
          Ekstre görüntülemek için müşteri listesinden bir kayıt seçin.
        </p>
        <Link
          to="/customers"
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Müşterilere Dön
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <Link
            to="/customers"
            className="no-print inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Müşteriler
          </Link>
          {statementQuery.isLoading ? (
            <div
              aria-label="Cari bilgisi yükleniyor"
              className="flex flex-col gap-1.5 py-0.5"
            >
              <div className="h-7 w-64 animate-pulse rounded-md bg-slate-200" />
              <div className="h-3.5 w-36 animate-pulse rounded bg-slate-100" />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight text-slate-900">
                  {statement
                    ? `${resolveCustomerName(statement)} — Cari Ekstre`
                    : 'Cari Hesap Ekstresi'}
                </h1>
                {statement && (
                  <span
                    className={clsx(
                      'inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium',
                      CARI_TYPE_BADGE_STYLES[statement.cariType],
                    )}
                  >
                    {CUSTOMER_TYPE_LABELS[statement.cariType]}
                  </span>
                )}
              </div>
              {statement?.taxNumber && (
                <p className="text-xs text-slate-500">Vergi No: {statement.taxNumber}</p>
              )}
            </>
          )}
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!statement || isSharing}
            onClick={() => {
              void handleShare();
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-slate-900 px-3.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800 disabled:opacity-45"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            {isSharing ? 'Hazırlanıyor...' : 'WhatsApp / Paylaş'}
          </button>

          <button
            type="button"
            disabled={!statement}
            onClick={handleDownloadPdf}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 disabled:opacity-45"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            PDF İndir
          </button>

          <button
            type="button"
            disabled={!statement}
            onClick={() => window.print()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 disabled:opacity-45"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Yazdır
          </button>
        </div>
      </header>

      {shareFeedback && (
        <div
          role="status"
          className="no-print rounded-md border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-700"
        >
          {shareFeedback}
        </div>
      )}

      <section
        aria-label="Tarih filtresi"
        className="no-print flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 lg:flex-row lg:items-end lg:justify-between"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="statement-date-from"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Başlangıç Tarihi
            </label>
            <input
              id="statement-date-from"
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>

          <div>
            <label
              htmlFor="statement-date-to"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Bitiş Tarihi
            </label>
            <input
              id="statement-date-to"
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              className="min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'thisMonth', label: 'Bu Ay' },
              { id: 'lastMonth', label: 'Geçen Ay' },
              { id: 'last90', label: 'Son 90 Gün' },
              { id: 'all', label: 'Tümü' },
            ] as const
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className="inline-flex min-h-[40px] items-center rounded-md border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </section>

      {statementQuery.isError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50/70 p-6 text-center"
        >
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-red-200 bg-white text-red-700">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-900">
            Ekstre yüklenemedi
          </p>
          <p className="mt-1 text-sm text-slate-600">{statementQuery.error.message}</p>
          <button
            type="button"
            onClick={() => {
              void statementQuery.refetch();
            }}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Tekrar Dene
          </button>
        </div>
      )}

      {!statementQuery.isError && (
        <>
          <section
            aria-label="Ekstre özeti"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          >
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Devir Bakiye
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
                {statementQuery.isLoading
                  ? '—'
                  : formatTry(statement?.openingBalance ?? 0)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Toplam Borç
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
                {statementQuery.isLoading ? '—' : formatTry(statement?.totalDebit ?? 0)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Toplam Alacak
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-emerald-700">
                {statementQuery.isLoading ? '—' : formatTry(statement?.totalCredit ?? 0)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Kalan Bakiye
                </p>
                {!statementQuery.isLoading && statement && (
                  <span
                    className={clsx(
                      'inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium',
                      getBalanceStatus(statement.closingBalance).badgeClass,
                    )}
                  >
                    {getBalanceStatus(statement.closingBalance).label}
                  </span>
                )}
              </div>
              <p
                className={clsx(
                  'mt-1 text-lg font-semibold tabular-nums',
                  statementQuery.isLoading || !statement
                    ? 'text-slate-900'
                    : getBalanceStatus(statement.closingBalance).valueClass,
                )}
              >
                {statementQuery.isLoading
                  ? '—'
                  : formatTry(statement?.closingBalance ?? 0)}
              </p>
            </div>
          </section>

          <AdaptiveDataView
            data={statement?.entries ?? []}
            columns={columns}
            keyExtractor={(entry, index) => entry.id ?? `${entry.date}-${index}`}
            isLoading={statementQuery.isLoading}
            caption="Müşteri cari hesap hareketleri"
            emptyTitle="Seçili aralıkta hareket bulunamadı"
            emptyDescription="Tarih aralığını genişleterek faturaları, faturasız seferleri ve tahsilatları görüntüleyebilirsiniz."
          />
        </>
      )}
    </div>
  );
}

export default CustomerStatementPage;
