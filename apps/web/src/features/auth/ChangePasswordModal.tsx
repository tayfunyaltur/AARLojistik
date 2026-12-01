import { useEffect, useId, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import { useAuth } from '../../hooks/use-auth';

export interface ChangePasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  forceChange?: boolean;
}

export function ChangePasswordModal({
  isOpen,
  onClose,
  forceChange = false,
}: ChangePasswordModalProps) {
  const { changePassword, clearError } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const titleId = useId();
  const currentId = useId();
  const newId = useId();
  const confirmId = useId();
  const errorId = useId();

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setFormError(null);
    setIsSuccess(false);
    clearError();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !forceChange && !isSubmitting) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [clearError, forceChange, isOpen, isSubmitting, onClose]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!currentPassword) {
      setFormError('Mevcut şifrenizi girin.');
      return;
    }

    if (newPassword.length < 8) {
      setFormError('Yeni şifre en az 8 karakter olmalıdır.');
      return;
    }

    if (newPassword === currentPassword) {
      setFormError('Yeni şifre mevcut şifreden farklı olmalıdır.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setFormError('Yeni şifre ve tekrar alanı eşleşmiyor.');
      return;
    }

    setIsSubmitting(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setIsSuccess(true);
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Şifre güncellenemedi. Mevcut şifrenizi kontrol edin.';
      setFormError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4">
      <div
        className="fixed inset-0 bg-slate-950/45 transition-opacity"
        aria-hidden="true"
        onClick={() => {
          if (!forceChange && !isSubmitting) {
            onClose();
          }
        }}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:max-w-md md:rounded-lg md:pb-0"
      >
        <div className="flex justify-center pt-2.5 pb-1 md:hidden">
          <span className="h-1.5 w-10 rounded-full bg-slate-300" />
        </div>

        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2
              id={titleId}
              className="text-base font-semibold tracking-tight text-slate-900"
            >
              Şifre Değiştir
            </h2>
          </div>

          {!forceChange && (
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              aria-label="Kapat"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-40"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="overflow-y-auto px-5 py-4">
          {isSuccess ? (
            <div className="py-4 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900">
                Şifreniz güncellendi
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Bir sonraki girişinizde yeni şifrenizi kullanabilirsiniz.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
              >
                Tamam
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {forceChange && (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                  Güvenlik gereği devam etmeden önce şifrenizi güncellemeniz gerekiyor.
                </p>
              )}

              {formError && (
                <div
                  id={errorId}
                  role="alert"
                  className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50/80 px-3.5 py-3 text-sm text-red-800"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                    aria-hidden="true"
                  />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor={currentId}
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Mevcut Şifre
                </label>
                <div className="relative">
                  <input
                    id={currentId}
                    type={showCurrent ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    autoComplete="current-password"
                    required
                    disabled={isSubmitting}
                    aria-invalid={Boolean(formError)}
                    aria-describedby={formError ? errorId : undefined}
                    className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white py-2.5 pl-3 pr-12 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((prev) => !prev)}
                    aria-label={showCurrent ? 'Mevcut şifreyi gizle' : 'Mevcut şifreyi göster'}
                    className="absolute right-0.5 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:text-slate-900"
                  >
                    {showCurrent ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor={newId}
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Yeni Şifre
                </label>
                <div className="relative">
                  <input
                    id={newId}
                    type={showNew ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    disabled={isSubmitting}
                    aria-invalid={Boolean(formError)}
                    aria-describedby={formError ? errorId : undefined}
                    placeholder="En az 8 karakter"
                    className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white py-2.5 pl-3 pr-12 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((prev) => !prev)}
                    aria-label={showNew ? 'Yeni şifreyi gizle' : 'Yeni şifreyi göster'}
                    className="absolute right-0.5 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:text-slate-900"
                  >
                    {showNew ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor={confirmId}
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Yeni Şifre (Tekrar)
                </label>
                <div className="relative">
                  <input
                    id={confirmId}
                    type={showConfirm ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    autoComplete="new-password"
                    required
                    disabled={isSubmitting}
                    aria-invalid={Boolean(formError)}
                    aria-describedby={formError ? errorId : undefined}
                    className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white py-2.5 pl-3 pr-12 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((prev) => !prev)}
                    aria-label={showConfirm ? 'Şifre tekrarını gizle' : 'Şifre tekrarını göster'}
                    className="absolute right-0.5 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:text-slate-900"
                  >
                    {showConfirm ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                {!forceChange && (
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-40"
                  >
                    İptal
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={clsx(
                    'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:pointer-events-none disabled:opacity-60',
                    forceChange && 'w-full',
                  )}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Kaydediliyor...</span>
                    </>
                  ) : (
                    <span>Şifreyi Güncelle</span>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default ChangePasswordModal;
