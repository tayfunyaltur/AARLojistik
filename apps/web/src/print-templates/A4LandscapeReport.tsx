import type { ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { clsx } from 'clsx';

export interface PrintReportMetaItem {
  label: string;
  value: string;
}

export interface PrintReportSummaryItem {
  label: string;
  value: string;
  tone?: 'default' | 'positive' | 'negative';
}

export interface PrintReportColumn {
  key: string;
  header: string;
  align?: 'left' | 'center' | 'right';
}

export type PrintReportCellValue = string | number | null | undefined;
export type PrintReportRow = Record<string, PrintReportCellValue>;

export interface A4LandscapeReportProps {
  title: string;
  subtitle?: string;
  companyName?: string;
  meta?: ReadonlyArray<PrintReportMetaItem>;
  summary?: ReadonlyArray<PrintReportSummaryItem>;
  columns: ReadonlyArray<PrintReportColumn>;
  rows: ReadonlyArray<PrintReportRow>;
  footerRow?: PrintReportRow;
  footnote?: string;
  generatedAt?: string;
  emptyMessage?: string;
  showPrintToolbar?: boolean;
  children?: ReactNode;
  className?: string;
}

const ALIGN_CLASS: Record<'left' | 'center' | 'right', string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

function formatTimestamp(value?: string): string {
  if (value) {
    return value;
  }
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date());
}

function renderCell(value: PrintReportCellValue): string {
  if (value === null || value === undefined || value === '') {
    return '-';
  }
  return String(value);
}

export function A4LandscapeReport({
  title,
  subtitle,
  companyName = 'AAR LOJİSTİK',
  meta,
  summary,
  columns,
  rows,
  footerRow,
  footnote,
  generatedAt,
  emptyMessage = 'Bu dönem için yazdırılacak kayıt bulunamadı.',
  showPrintToolbar = false,
  children,
  className,
}: A4LandscapeReportProps) {
  const timestamp = formatTimestamp(generatedAt);

  return (
    <section
      aria-label={title}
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
            Yazdır (A4 Yatay)
          </button>
        </div>
      )}

      <header className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-slate-600">
            {companyName}
          </p>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight text-slate-950 print:text-base">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-600">{subtitle}</p>
          )}
        </div>
        <div className="text-right text-[11px] text-slate-600">
          <p className="font-medium text-slate-900">Oluşturma Tarihi</p>
          <p className="tabular-nums">{timestamp}</p>
        </div>
      </header>

      {meta && meta.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 border-b border-slate-200 pb-3 text-xs sm:grid-cols-4">
          {meta.map((item) => (
            <div key={item.label}>
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {item.label}
              </dt>
              <dd className="mt-0.5 font-medium text-slate-900">{item.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {summary && summary.length > 0 && (
        <dl
          className="mt-3 grid break-inside-avoid gap-2 border-b border-slate-200 pb-3"
          style={{
            gridTemplateColumns: `repeat(${Math.min(summary.length, 6)}, minmax(0, 1fr))`,
          }}
        >
          {summary.map((item) => (
            <div
              key={item.label}
              className="rounded border border-slate-200 bg-slate-50 px-2.5 py-2 print:bg-slate-50"
            >
              <dt className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {item.label}
              </dt>
              <dd
                className={clsx(
                  'mt-0.5 truncate text-sm font-bold tabular-nums print:text-xs',
                  item.tone === 'positive' && 'text-emerald-800',
                  item.tone === 'negative' && 'text-red-800',
                  (!item.tone || item.tone === 'default') && 'text-slate-950',
                )}
              >
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-3 overflow-x-auto print:overflow-visible">
        <table className="w-full border-collapse text-xs print:text-[10px]">
          <thead>
            <tr className="bg-slate-900 text-white">
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={clsx(
                    'border border-slate-800 px-2 py-2 font-semibold uppercase tracking-wider',
                    ALIGN_CLASS[column.align ?? 'left'],
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="border border-slate-200 px-3 py-6 text-center text-slate-500"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row, rowIndex) => (
                <tr
                  key={rowIndex}
                  className={clsx(
                    'break-inside-avoid',
                    rowIndex % 2 === 1 && 'bg-slate-50/70',
                  )}
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={clsx(
                        'border border-slate-200 px-2 py-1.5 text-slate-800',
                        column.align === 'right' && 'tabular-nums',
                        ALIGN_CLASS[column.align ?? 'left'],
                      )}
                    >
                      {renderCell(row[column.key])}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
          {footerRow && (
            <tfoot>
              <tr className="break-inside-avoid bg-slate-100 font-bold text-slate-950">
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={clsx(
                      'border border-slate-300 px-2 py-2',
                      column.align === 'right' && 'tabular-nums',
                      ALIGN_CLASS[column.align ?? 'left'],
                    )}
                  >
                    {renderCell(footerRow[column.key])}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {children && <div className="mt-4">{children}</div>}

      <footer className="mt-4 flex items-center justify-between border-t border-slate-200 pt-2 text-[10px] text-slate-500">
        <span>{footnote ?? `${companyName} — Kurumsal Rapor Çıktısı`}</span>
        <span className="tabular-nums">{timestamp}</span>
      </footer>
    </section>
  );
}

export default A4LandscapeReport;
