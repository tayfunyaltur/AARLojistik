import type { ReactNode } from 'react';
import { AlertCircle, Loader2, Save } from 'lucide-react';
import { clsx } from 'clsx';

export interface StickyCalculationBarProps {
  baseAmount?: number;
  vatAmount: number;
  vatRate?: number;
  withholdAmount: number;
  withholdRate?: number;
  netCollectible: number;
  currency?: string;
  onSubmit?: () => void;
  submitLabel?: string;
  submittingLabel?: string;
  submitType?: 'button' | 'submit';
  formId?: string;
  isSubmitting?: boolean;
  isDisabled?: boolean;
  error?: string | null;
  secondaryAction?: ReactNode;
  className?: string;
}

function formatMoney(amount: number, currency: string): string {
  const safeValue = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeValue);
}

function formatWithholdRatio(rate: number | undefined): string {
  if (!rate || rate <= 0) {
    return '';
  }
  const tenths = Math.round(rate * 10);
  if (Math.abs(rate * 10 - tenths) < 0.001) {
    return ` (${tenths}/10)`;
  }
  return ` (%${Math.round(rate * 100)})`;
}

export function StickyCalculationBar({
  baseAmount,
  vatAmount,
  vatRate,
  withholdAmount,
  withholdRate,
  netCollectible,
  currency = 'TRY',
  onSubmit,
  submitLabel = 'Kaydet',
  submittingLabel = 'Kaydediliyor...',
  submitType = 'submit',
  formId,
  isSubmitting = false,
  isDisabled = false,
  error = null,
  secondaryAction,
  className,
}: StickyCalculationBarProps) {
  const vatLabel = vatRate !== undefined ? `KDV (%${vatRate})` : 'KDV';
  const withholdLabel = `Tevkifat${formatWithholdRatio(withholdRate)}`;

  return (
    <div
      role="region"
      aria-label="Hesaplama özeti"
      className={clsx(
        'no-print sticky bottom-0 z-20 -mx-4 border-t border-slate-200 bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:mx-0 md:rounded-lg md:border md:px-5 md:py-3.5',
        className,
      )}
    >
      {error && (
        <div
          role="alert"
          className="mb-3 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:flex sm:flex-wrap sm:items-center sm:gap-x-6">
          {baseAmount !== undefined && (
            <div>
              <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Matrah
              </dt>
              <dd className="text-sm font-medium tabular-nums text-slate-800">
                {formatMoney(baseAmount, currency)}
              </dd>
            </div>
          )}

          <div>
            <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              {vatLabel}
            </dt>
            <dd className="text-sm font-medium tabular-nums text-slate-800">
              {formatMoney(vatAmount, currency)}
            </dd>
          </div>

          <div>
            <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
              {withholdLabel}
            </dt>
            <dd
              className={clsx(
                'text-sm font-medium tabular-nums',
                withholdAmount > 0 ? 'text-amber-700' : 'text-slate-500',
              )}
            >
              {withholdAmount > 0
                ? `-${formatMoney(withholdAmount, currency)}`
                : formatMoney(0, currency)}
            </dd>
          </div>

          <div className="col-span-2 border-t border-slate-100 pt-2 sm:col-span-1 sm:border-t-0 sm:border-l sm:border-slate-200 sm:pl-5 sm:pt-0">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              Tahsil Edilecek Net Toplam
            </dt>
            <dd
              aria-live="polite"
              className="text-lg font-bold tracking-tight tabular-nums text-slate-900"
            >
              {formatMoney(netCollectible, currency)}
            </dd>
          </div>
        </dl>

        <div className="flex shrink-0 items-center gap-2">
          {secondaryAction}
          <button
            type={submitType}
            form={formId}
            onClick={onSubmit}
            disabled={isDisabled || isSubmitting}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 md:w-auto"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>{submittingLabel}</span>
              </>
            ) : (
              <>
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>{submitLabel}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export default StickyCalculationBar;
