import {
  forwardRef,
  useEffect,
  useId,
  useState,
  type ChangeEvent,
  type FocusEvent,
} from 'react';
import { clsx } from 'clsx';
import { parseTurkishNumber } from '@aar/shared-domain';

export interface TurkishNumberInputProps {
  id?: string;
  name?: string;
  label?: string;
  value: number | null | undefined;
  onChange: (value: number | null, rawText: string) => void;
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  placeholder?: string;
  helperText?: string;
  error?: string | null;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  allowNegative?: boolean;
  min?: number;
  max?: number;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  autoFocus?: boolean;
  className?: string;
  inputClassName?: string;
  'aria-label'?: string;
}

function formatTurkishDisplay(
  value: number | null | undefined,
  decimals: number,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '';
  }

  return new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);
}

export const TurkishNumberInput = forwardRef<
  HTMLInputElement,
  TurkishNumberInputProps
>(function TurkishNumberInput(
  {
    id,
    name,
    label,
    value,
    onChange,
    onBlur,
    placeholder = '0,00',
    helperText,
    error,
    prefix,
    suffix,
    decimals = 2,
    allowNegative = false,
    min,
    max,
    required = false,
    disabled = false,
    readOnly = false,
    autoFocus = false,
    className,
    inputClassName,
    'aria-label': ariaLabel,
  },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const helperId = `${inputId}-helper`;
  const errorId = `${inputId}-error`;

  const [isFocused, setIsFocused] = useState(false);
  const [rawText, setRawText] = useState<string>(() =>
    formatTurkishDisplay(value, decimals),
  );

  useEffect(() => {
    if (!isFocused) {
      setRawText(formatTurkishDisplay(value, decimals));
    }
  }, [value, decimals, isFocused]);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextRaw = event.target.value;
    setRawText(nextRaw);

    const trimmed = nextRaw.trim();
    if (trimmed === '') {
      onChange(null, nextRaw);
      return;
    }

    const parsed = parseTurkishNumber(trimmed);
    if (!Number.isFinite(parsed)) {
      onChange(null, nextRaw);
      return;
    }

    if (!allowNegative && parsed < 0) {
      return;
    }

    onChange(parsed, nextRaw);
  };

  const handleFocus = () => {
    setIsFocused(true);
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    setIsFocused(false);

    const trimmed = rawText.trim();
    if (trimmed === '') {
      setRawText('');
      onChange(null, '');
    } else {
      const parsed = parseTurkishNumber(trimmed);
      if (Number.isFinite(parsed) && (allowNegative || parsed >= 0)) {
        let clamped = parsed;
        if (min !== undefined && clamped < min) {
          clamped = min;
        }
        if (max !== undefined && clamped > max) {
          clamped = max;
        }
        const formatted = formatTurkishDisplay(clamped, decimals);
        setRawText(formatted);
        onChange(clamped, formatted);
      } else {
        setRawText(formatTurkishDisplay(value, decimals));
      }
    }

    onBlur?.(event);
  };

  const describedBy =
    [error ? errorId : null, helperText ? helperId : null]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div className={clsx('w-full', className)}>
      {label && (
        <label
          htmlFor={inputId}
          className="mb-1.5 block text-sm font-medium text-slate-700"
        >
          {label}
          {required && (
            <span className="ml-0.5 text-red-600" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      <div className="relative flex items-center">
        {prefix && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 select-none text-sm font-medium text-slate-500"
          >
            {prefix}
          </span>
        )}

        <input
          ref={ref}
          id={inputId}
          name={name}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={rawText}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          autoFocus={autoFocus}
          aria-label={ariaLabel}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={clsx(
            'min-h-[44px] w-full rounded-md border bg-white py-2 text-base tabular-nums text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500',
            prefix ? 'pl-8' : 'pl-3',
            suffix ? 'pr-12' : 'pr-3',
            error
              ? 'border-red-400 focus:border-red-600 focus:ring-red-600/15'
              : 'border-slate-300 focus:border-slate-900 focus:ring-slate-900/15',
            inputClassName,
          )}
        />

        {suffix && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3 select-none text-sm font-medium text-slate-500"
          >
            {suffix}
          </span>
        )}
      </div>

      {error && (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-red-600">
          {error}
        </p>
      )}

      {!error && helperText && (
        <p id={helperId} className="mt-1 text-xs text-slate-500">
          {helperText}
        </p>
      )}
    </div>
  );
});

export default TurkishNumberInput;
