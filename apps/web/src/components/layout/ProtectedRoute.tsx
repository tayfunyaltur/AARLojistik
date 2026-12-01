import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Home, Loader2, ShieldAlert } from 'lucide-react';
import { useAuth, type UserRole } from '../../hooks/use-auth';

export type RouteRole = UserRole | 'ACCOUNTING';

const ROLE_LABELS: Record<RouteRole, string> = {
  SUPER_ADMIN: 'Süper Yönetici',
  ADMIN: 'Yönetici',
  OPERATOR: 'Operasyon',
  ACCOUNTING: 'Muhasebe',
  DRIVER: 'Şoför',
  VIEWER: 'İzleyici',
};

export interface ProtectedRouteProps {
  allowedRoles?: ReadonlyArray<RouteRole>;
  redirectTo?: string;
  children?: ReactNode;
}

export function ProtectedRoute({
  allowedRoles,
  redirectTo = '/login',
  children,
}: ProtectedRouteProps) {
  const { user, isAuthenticated, isLoading, isHydrated } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (!isHydrated || (isLoading && !user)) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-slate-700"
      >
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-5 py-4">
          <Loader2 className="h-5 w-5 animate-spin text-slate-700" aria-hidden="true" />
          <span className="text-sm font-medium">Oturum doğrulanıyor...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <Navigate
        to={redirectTo}
        state={location.pathname === redirectTo ? undefined : { from: location }}
        replace
      />
    );
  }

  const userRole = user.role as RouteRole;
  const isRoleAllowed =
    !allowedRoles ||
    allowedRoles.length === 0 ||
    allowedRoles.includes(userRole);

  if (!isRoleAllowed) {
    const roleLabel = ROLE_LABELS[userRole] ?? user.role;

    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
        <section
          aria-labelledby="forbidden-heading"
          className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-700">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-red-700">
                Hata 403
              </p>
              <h1
                id="forbidden-heading"
                className="text-lg font-semibold tracking-tight text-slate-900"
              >
                Erişim yetkiniz yok
              </h1>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Bu sayfayı görüntülemek için gerekli yetki düzeyine sahip değilsiniz.
            Mevcut rolünüz:{' '}
            <span className="font-medium text-slate-900">{roleLabel}</span>.
          </p>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <Link
              to="/"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              Ana Sayfa
            </Link>
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Önceki Sayfa
            </button>
          </div>
        </section>
      </main>
    );
  }

  return <>{children ?? <Outlet />}</>;
}

export default ProtectedRoute;
