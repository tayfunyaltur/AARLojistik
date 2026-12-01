import { useEffect, useId, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, User } from 'lucide-react';
import { clsx } from 'clsx';
import { useAuth } from '../../hooks/use-auth';

interface LocationState {
  from?: {
    pathname?: string;
  };
}

export function LoginPage() {
  const { login, isAuthenticated, isLoading, isHydrated, error, clearError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const usernameId = useId();
  const passwordId = useId();
  const errorId = useId();

  const rawFromPath = (location.state as LocationState | null)?.from?.pathname;
  const fromPath = rawFromPath && rawFromPath !== '/login' ? rawFromPath : '/';

  useEffect(() => {
    if (isHydrated && isAuthenticated) {
      navigate(fromPath, { replace: true });
    }
  }, [fromPath, isAuthenticated, isHydrated, navigate]);

  const activeError = validationError ?? error;
  const isBusy = isSubmitting || (isLoading && !isHydrated);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);
    clearError();

    const trimmedUsername = username.trim().toLowerCase();
    if (trimmedUsername.length < 3) {
      setValidationError('Kullanıcı adı en az 3 karakter olmalıdır.');
      return;
    }

    if (!password) {
      setValidationError('Şifre alanı boş bırakılamaz.');
      return;
    }

    setIsSubmitting(true);
    try {
      await login({ username: trimmedUsername, password });
      navigate(fromPath, { replace: true });
    } catch {
      // Error message is captured in auth store state
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isHydrated && isLoading && !isSubmitting) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-slate-900" aria-hidden="true" />
          <span>Oturum kontrol ediliyor...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col justify-center bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-900 text-xs font-bold tracking-tight text-white">
            AAR
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              AAR Lojistik
            </h1>
            <p className="text-xs text-slate-500">Filo, Sefer ve Cari Yönetimi</p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="text-base font-semibold tracking-tight text-slate-900">
              Sisteme Giriş
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Devam etmek için kullanıcı bilgilerinizi girin.
            </p>
          </div>

          {activeError && (
            <div
              id={errorId}
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50/80 px-3.5 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{activeError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label
                htmlFor={usernameId}
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Kullanıcı Adı
              </label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id={usernameId}
                  name="username"
                  type="text"
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    if (validationError) setValidationError(null);
                    if (error) clearError();
                  }}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="username"
                  required
                  disabled={isBusy}
                  aria-invalid={Boolean(activeError)}
                  aria-describedby={activeError ? errorId : undefined}
                  placeholder="ornek.kullanici"
                  className={clsx(
                    'block min-h-[44px] w-full rounded-md border bg-white py-2.5 pl-9 pr-3 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-50 disabled:text-slate-500',
                    activeError ? 'border-red-300' : 'border-slate-300',
                  )}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor={passwordId}
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Şifre
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id={passwordId}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (validationError) setValidationError(null);
                    if (error) clearError();
                  }}
                  autoComplete="current-password"
                  required
                  disabled={isBusy}
                  aria-invalid={Boolean(activeError)}
                  aria-describedby={activeError ? errorId : undefined}
                  placeholder="Şifrenizi girin"
                  className={clsx(
                    'block min-h-[44px] w-full rounded-md border bg-white py-2.5 pl-9 pr-12 text-base text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-50 disabled:text-slate-500',
                    activeError ? 'border-red-300' : 'border-slate-300',
                  )}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={isBusy}
                  aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                  className="absolute right-0.5 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-md text-slate-500 transition-colors duration-150 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Giriş yapılıyor...</span>
                </>
              ) : (
                <span>Giriş Yap</span>
              )}
            </button>
          </form>
        </div>

        <p className="mt-4 text-center text-xs text-slate-500">
          Hesap erişimi için sistem yöneticinizle iletişime geçin.
        </p>
      </div>
    </div>
  );
}

export default LoginPage;
