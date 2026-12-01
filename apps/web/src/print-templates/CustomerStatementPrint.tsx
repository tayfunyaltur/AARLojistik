import { Printer } from 'lucide-react';
import { clsx } from 'clsx';

export interface CustomerStatementPrintEntry {
  id?: string;
  date: string;
  entryType?: 'INVOICE' | 'TRIP' | 'PAYMENT';
  description: string;
  documentNo?: string;
  vehiclePlate?: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface CustomerStatementPrintData {
  customerName: string;
  customerCode?: string;
  taxNumber?: string | null;
  taxOffice?: string | null;
  periodStart?: string;
  periodEnd?: string;
  generatedAt?: string;
  openingBalance?: number;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  currency?: string;
  entries: ReadonlyArray<CustomerStatementPrintEntry>;
}

export interface CustomerStatementPrintProps {
  statement: CustomerStatementPrintData;
  companyName?: string;
  companySubtitle?: string;
  showPrintToolbar?: boolean;
  className?: string;
}

const ENTRY_TYPE_LABELS: Record<'INVOICE' | 'TRIP' | 'PAYMENT', string> = {
  INVOICE: 'Fatura',
  TRIP: 'Sefer',
  PAYMENT: 'Tahsilat',
};

function formatCurrency(value: number, currency = 'TRY'): string {
  const formatted = new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return currency === 'TRY' ? `${formatted} ₺` : `${formatted} ${currency}`;
}

function formatDate(value?: string): string {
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

function formatGeneratedAt(value?: string): string {
  if (value) {
    return value;
  }
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date());
}

export function CustomerStatementPrint({
  statement,
  companyName = 'AAR LOJİSTİK',
  companySubtitle = 'Filo ve Cari Hesap Yönetimi',
  showPrintToolbar = false,
  className,
}: CustomerStatementPrintProps) {
  const currency = statement.currency ?? 'TRY';
  const generatedLabel = formatGeneratedAt(statement.generatedAt);
  const periodLabel =
    statement.periodStart || statement.periodEnd
      ? `${formatDate(statement.periodStart)} - ${formatDate(statement.periodEnd)}`
      : 'Tüm Dönemler';

  return (
    <section
      aria-label={`Cari Hesap Ekstresi - ${statement.customerName}`}
      className={clsx(
        'mx-auto w-full max-w-[297mm] bg-white text-slate-950',
        'rounded-lg border border-slate-200 p-6',
        'print:max-w-none print:rounded-none print:border-0 print:p-0',
        className,
      )}
    >
      {showPrintToolbar && (
        <div className="no-print mb-4 flex items-center justify-end border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-md bg-slate-900 px-3.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Ekstreyi Yazdır (A4 Yatay)
          </button>
        </div>
      )}

      <header className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
        <div>
          <p className="text-sm font-bold tracking-tight text-slate-950">
            {companyName}
          </p>
          <p className="text-xs text-slate-600">{companySubtitle}</p>
        </div>
        <div className="text-right">
          <h1 className="text-base font-bold uppercase tracking-wide text-slate-950">
            CARİ HESAP EKSTRESİ
          </h1>
          <p className="mt-0.5 text-[11px] tabular-nums text-slate-600">
            Oluşturma: {generatedLabel}
          </p>
        </div>
      </header>

      <div className="mt-3 grid grid-cols-1 gap-3 border-b border-slate-200 pb-3 sm:grid-cols-2">
        <dl className="space-y-1 text-xs">
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 font-semibold text-slate-500">Müşteri:</dt>
            <dd className="font-semibold text-slate-950">{statement.customerName}</dd>
          </div>
          {statement.customerCode && (
            <div className="flex gap-2">
              <dt className="w-28 shrink-0 font-semibold text-slate-500">Cari Kodu:</dt>
              <dd className="text-slate-800">{statement.customerCode}</dd>
            </div>
          )}
          {(statement.taxOffice || statement.taxNumber) && (
            <div className="flex gap-2">
              <dt className="w-28 shrink-0 font-semibold text-slate-500">Vergi Bilgisi:</dt>
              <dd className="text-slate-800">
                {[statement.taxOffice, statement.taxNumber].filter(Boolean).join(' / ')}
              </dd>
            </div>
          )}
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 font-semibold text-slate-500">Dönem:</dt>
            <dd className="tabular-nums text-slate-800">{periodLabel}</dd>
          </div>
        </dl>

        <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-2">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Devir Bakiye
            </dt>
            <dd className="mt-0.5 font-bold tabular-nums text-slate-900">
              {formatCurrency(statement.openingBalance ?? 0, currency)}
            </dd>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-2">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Toplam Borç
            </dt>
            <dd className="mt-0.5 font-bold tabular-nums text-slate-900">
              {formatCurrency(statement.totalDebit, currency)}
            </dd>
          </div>
          <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-2">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Toplam Alacak
            </dt>
            <dd className="mt-0.5 font-bold tabular-nums text-emerald-800">
              {formatCurrency(statement.totalCredit, currency)}
            </dd>
          </div>
          <div className="rounded border border-slate-900 bg-slate-900 px-2.5 py-2 text-white">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
              Kapanış Bakiyesi
            </dt>
            <dd className="mt-0.5 font-bold tabular-nums text-white">
              {formatCurrency(statement.closingBalance, currency)}
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-3 overflow-x-auto print:overflow-visible">
        <table className="w-full border-collapse text-xs print:text-[10px]">
          <thead>
            <tr className="bg-slate-900 text-white">
              <th scope="col" className="w-24 border border-slate-800 px-2 py-2 text-left font-semibold uppercase tracking-wider">
                Tarih
              </th>
              <th scope="col" className="w-20 border border-slate-800 px-2 py-2 text-left font-semibold uppercase tracking-wider">
                Tür
              </th>
              <th scope="col" className="w-28 border border-slate-800 px-2 py-2 text-left font-semibold uppercase tracking-wider">
                Belge No
              </th>
              <th scope="col" className="w-24 border border-slate-800 px-2 py-2 text-left font-semibold uppercase tracking-wider">
                Plaka
              </th>
              <th scope="col" className="border border-slate-800 px-2 py-2 text-left font-semibold uppercase tracking-wider">
                Açıklama
              </th>
              <th scope="col" className="w-28 border border-slate-800 px-2 py-2 text-right font-semibold uppercase tracking-wider">
                Borç
              </th>
              <th scope="col" className="w-28 border border-slate-800 px-2 py-2 text-right font-semibold uppercase tracking-wider">
                Alacak
              </th>
              <th scope="col" className="w-32 border border-slate-800 px-2 py-2 text-right font-semibold uppercase tracking-wider">
                Bakiye
              </th>
            </tr>
          </thead>
          <tbody>
            {typeof statement.openingBalance === 'number' && (
              <tr className="break-inside-avoid bg-slate-50 font-medium">
                <td className="border border-slate-200 px-2 py-1.5 tabular-nums text-slate-700">
                  {formatDate(statement.periodStart)}
                </td>
                <td className="border border-slate-200 px-2 py-1.5 text-slate-600">
                  Devir
                </td>
                <td className="border border-slate-200 px-2 py-1.5 text-slate-500">-</td>
                <td className="border border-slate-200 px-2 py-1.5 text-slate-500">-</td>
                <td className="border border-slate-200 px-2 py-1.5 text-slate-900">
                  Dönem Başı Devir Bakiye
                </td>
                <td className="border border-slate-200 px-2 py-1.5 text-right tabular-nums text-slate-500">
                  -
                </td>
                <td className="border border-slate-200 px-2 py-1.5 text-right tabular-nums text-slate-500">
                  -
                </td>
                <td className="border border-slate-200 px-2 py-1.5 text-right font-semibold tabular-nums text-slate-950">
                  {formatCurrency(statement.openingBalance, currency)}
                </td>
              </tr>
            )}

            {statement.entries.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="border border-slate-200 px-3 py-6 text-center text-slate-500"
                >
                  Seçili dönem aralığında cari hareket bulunmamaktadır.
                </td>
              </tr>
            ) : (
              statement.entries.map((entry, index) => (
                <tr
                  key={entry.id ?? `${entry.date}-${entry.documentNo ?? index}-${index}`}
                  className={clsx(
                    'break-inside-avoid',
                    index % 2 === 1 && 'bg-slate-50/60',
                  )}
                >
                  <td className="border border-slate-200 px-2 py-1.5 tabular-nums text-slate-700">
                    {formatDate(entry.date)}
                  </td>
                  <td className="border border-slate-200 px-2 py-1.5 text-slate-700">
                    {entry.entryType ? ENTRY_TYPE_LABELS[entry.entryType] : '-'}
                  </td>
                  <td className="border border-slate-200 px-2 py-1.5 tabular-nums text-slate-700">
                    {entry.documentNo || '-'}
                  </td>
                  <td className="border border-slate-200 px-2 py-1.5 font-medium text-slate-800">
                    {entry.vehiclePlate || '-'}
                  </td>
                  <td className="border border-slate-200 px-2 py-1.5 text-slate-800">
                    {entry.description}
                  </td>
                  <td className="border border-slate-200 px-2 py-1.5 text-right tabular-nums text-slate-900">
                    {entry.debit > 0 ? formatCurrency(entry.debit, currency) : '-'}
                  </td>
                  <td className="border border-slate-200 px-2 py-1.5 text-right tabular-nums text-emerald-800">
                    {entry.credit > 0 ? formatCurrency(entry.credit, currency) : '-'}
                  </td>
                  <td className="border border-slate-200 px-2 py-1.5 text-right font-semibold tabular-nums text-slate-950">
                    {formatCurrency(entry.balance, currency)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="break-inside-avoid bg-slate-100 font-bold text-slate-950">
              <td colSpan={5} className="border border-slate-300 px-2 py-2 text-right uppercase tracking-wider">
                Genel Toplam
              </td>
              <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">
                {formatCurrency(statement.totalDebit, currency)}
              </td>
              <td className="border border-slate-300 px-2 py-2 text-right tabular-nums text-emerald-800">
                {formatCurrency(statement.totalCredit, currency)}
              </td>
              <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">
                {formatCurrency(statement.closingBalance, currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <footer className="mt-6 grid break-inside-avoid grid-cols-2 gap-8 border-t border-slate-200 pt-3 text-[11px] text-slate-600">
        <div>
          <p className="font-semibold text-slate-900">Hazırlayan / {companyName}</p>
          <p className="mt-6 border-t border-dashed border-slate-300 pt-1 text-[10px] text-slate-500">
            İmza / Kaşe
          </p>
        </div>
        <div>
          <p className="font-semibold text-slate-900">Mutabakat / {statement.customerName}</p>
          <p className="mt-6 border-t border-dashed border-slate-300 pt-1 text-[10px] text-slate-500">
            İmza / Kaşe
          </p>
        </div>
      </footer>
    </section>
  );
}

export default CustomerStatementPrint;
