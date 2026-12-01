import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  ChevronRight,
  Contact,
  FileText,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import { useAuth, type UserRole } from '../../hooks/use-auth';
import { useIsTablet } from '../../hooks/use-media-query';

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  section: 'primary' | 'secondary';
  adminOnly?: boolean;
  end?: boolean;
}

const NAV_ITEMS: ReadonlyArray<NavItem> = [
  {
    to: '/',
    label: 'Özet',
    icon: LayoutDashboard,
    section: 'primary',
    end: true,
  },
  {
    to: '/trips',
    label: 'Seferler',
    icon: Navigation,
    section: 'primary',
  },
  {
    to: '/customers',
    label: 'Cariler',
    icon: Building2,
    section: 'primary',
  },
  {
    to: '/expenses',
    label: 'Gelir-Gider',
    shortLabel: 'Gelir-Gider',
    icon: Wallet,
    section: 'primary',
  },
  {
    to: '/invoices',
    label: 'Faturalar',
    icon: FileText,
    section: 'secondary',
  },
  {
    to: '/routes',
    label: 'Güzergâhlar',
    icon: Route,
    section: 'secondary',
  },
  {
    to: '/fleet',
    label: 'Filo',
    icon: Truck,
    section: 'secondary',
  },
  {
    to: '/driver-ledger',
    label: 'Şoför Cari',
    icon: Contact,
    section: 'secondary',
  },
  {
    to: '/reports',
    label: 'Raporlar',
    icon: BarChart3,
    section: 'secondary',
  },
  {
    to: '/users',
    label: 'Kullanıcılar',
    icon: Users,
    section: 'secondary',
    adminOnly: true,
  },
];

const ROLE_DISPLAY: Record<UserRole, string> = {
  SUPER_ADMIN: 'Süper Yönetici',
  ADMIN: 'Yönetici',
  OPERATOR: 'Operasyon',
  DRIVER: 'Şoför',
  VIEWER: 'İzleyici',
};

export interface AppShellProps {
  children?: ReactNode;
  title?: string;
  headerActions?: ReactNode;
}

export function AppShell({ children, title, headerActions }: AppShellProps) {
  const { user, isAdmin, logout } = useAuth();
  const isTablet = useIsTablet();
  const location = useLocation();
  const navigate = useNavigate();

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const touchStartYRef = useRef<number | null>(null);
  const drawerTitleId = useId();

  useEffect(() => {
    setIsSidebarCollapsed(isTablet);
  }, [isTablet]);

  useEffect(() => {
    setIsDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!isDrawerOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsDrawerOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDrawerOpen]);

  const visibleItems = useMemo(
    () => NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin),
    [isAdmin],
  );

  const primaryItems = useMemo(
    () => visibleItems.filter((item) => item.section === 'primary'),
    [visibleItems],
  );

  const secondaryItems = useMemo(
    () => visibleItems.filter((item) => item.section === 'secondary'),
    [visibleItems],
  );

  const isSecondaryRouteActive = useMemo(
    () =>
      secondaryItems.some(
        (item) =>
          location.pathname === item.to ||
          location.pathname.startsWith(`${item.to}/`),
      ),
    [location.pathname, secondaryItems],
  );

  const currentPageTitle = useMemo(() => {
    if (title) {
      return title;
    }
    const matched = visibleItems.find((item) =>
      item.end
        ? location.pathname === item.to
        : location.pathname === item.to ||
          location.pathname.startsWith(`${item.to}/`),
    );
    return matched?.label ?? 'AAR Lojistik';
  }, [location.pathname, title, visibleItems]);

  const handleLogout = () => {
    setIsDrawerOpen(false);
    logout();
    navigate('/login', { replace: true });
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = event.touches[0]?.clientY ?? null;
  };

  const handleTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null) {
      return;
    }
    const currentY = event.touches[0]?.clientY ?? touchStartYRef.current;
    const delta = currentY - touchStartYRef.current;
    if (delta > 0) {
      setDragOffsetY(delta);
    }
  };

  const handleTouchEnd = () => {
    if (dragOffsetY > 88) {
      setIsDrawerOpen(false);
    }
    setDragOffsetY(0);
    touchStartYRef.current = null;
  };

  const collapsed = isTablet && isSidebarCollapsed;
  const userRoleLabel = user ? ROLE_DISPLAY[user.role] ?? user.role : '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <aside
        aria-label="Ana menü"
        className={clsx(
          'no-print fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-slate-200 bg-white transition-[width] duration-150 md:flex',
          collapsed ? 'w-[76px]' : 'w-64',
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-900 text-xs font-bold tracking-tight text-white">
              AAR
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight text-slate-900">
                  AAR Lojistik
                </p>
                <p className="truncate text-xs text-slate-500">
                  Filo & Cari Yönetimi
                </p>
              </div>
            )}
          </div>

          {isTablet && (
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed((prev) => !prev)}
              aria-label={collapsed ? 'Menüyü genişlet' : 'Menüyü daralt'}
              aria-expanded={!collapsed}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-5 w-5" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Modüller">
          {!collapsed && (
            <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Operasyon
            </p>
          )}
          <ul className="space-y-1">
            {primaryItems.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      clsx(
                        'flex min-h-[44px] items-center gap-3 rounded-md px-2.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                        collapsed && 'justify-center px-0',
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
                      )
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden={true} />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                </li>
              );
            })}
          </ul>

          <div className="my-4 border-t border-slate-200" />

          {!collapsed && (
            <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Diğer Modüller
            </p>
          )}
          <ul className="space-y-1">
            {secondaryItems.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      clsx(
                        'flex min-h-[44px] items-center gap-3 rounded-md px-2.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
                        collapsed && 'justify-center px-0',
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
                      )
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden={true} />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="border-t border-slate-200 p-3">
          {!collapsed && user && (
            <div className="mb-2 rounded-md bg-slate-50 px-2.5 py-2">
              <p className="truncate text-sm font-medium text-slate-900">
                {user.fullName}
              </p>
              <p className="truncate text-xs text-slate-500">{userRoleLabel}</p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            title={collapsed ? 'Çıkış Yap' : undefined}
            aria-label="Çıkış Yap"
            className={clsx(
              'flex min-h-[44px] w-full items-center gap-3 rounded-md px-2.5 text-sm font-medium text-slate-600 transition-colors duration-150 hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900',
              collapsed && 'justify-center px-0',
            )}
          >
            <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
            {!collapsed && <span>Çıkış Yap</span>}
          </button>
        </div>
      </aside>

      <div
        className={clsx(
          'flex min-h-screen flex-col transition-[padding] duration-150',
          collapsed ? 'md:pl-[76px]' : 'md:pl-64',
        )}
      >
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 pt-safe md:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-900 text-[11px] font-bold tracking-tight text-white">
              AAR
            </div>
            <h1 className="truncate text-base font-semibold tracking-tight text-slate-900">
              {currentPageTitle}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {headerActions}
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Çıkış Yap"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:px-6 md:py-6 md:pb-8">
          {children ?? <Outlet />}
        </main>
      </div>

      <nav
        aria-label="Alt navigasyon"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="grid grid-cols-5">
          {primaryItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  clsx(
                    'flex min-h-[56px] min-w-[44px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900',
                    isActive
                      ? 'text-slate-900'
                      : 'text-slate-500 hover:text-slate-800',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={clsx(
                        'flex h-7 w-11 items-center justify-center rounded-full transition-colors duration-150',
                        isActive ? 'bg-slate-900 text-white' : 'bg-transparent',
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden={true} />
                    </span>
                    <span className="max-w-full truncate">
                      {item.shortLabel ?? item.label}
                    </span>
                  </>
                )}
              </NavLink>
            );
          })}

          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={isDrawerOpen}
            className={clsx(
              'flex min-h-[56px] min-w-[44px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900',
              isDrawerOpen || isSecondaryRouteActive
                ? 'text-slate-900'
                : 'text-slate-500 hover:text-slate-800',
            )}
          >
            <span
              className={clsx(
                'flex h-7 w-11 items-center justify-center rounded-full transition-colors duration-150',
                isDrawerOpen || isSecondaryRouteActive
                  ? 'bg-slate-900 text-white'
                  : 'bg-transparent',
              )}
            >
              <LayoutGrid className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="max-w-full truncate">Diğer</span>
          </button>
        </div>
      </nav>

      {isDrawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 md:hidden">
            <div
              className="fixed inset-0 bg-slate-950/45 transition-opacity"
              aria-hidden="true"
              onClick={() => setIsDrawerOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={drawerTitleId}
              style={{
                transform:
                  dragOffsetY > 0 ? `translateY(${dragOffsetY}px)` : undefined,
              }}
              className="fixed inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] transition-transform duration-150"
            >
              <div
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                className="flex flex-col items-center pt-2.5 pb-1"
              >
                <span className="h-1.5 w-10 rounded-full bg-slate-300" />
              </div>

              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
                <h2
                  id={drawerTitleId}
                  className="text-base font-semibold tracking-tight text-slate-900"
                >
                  Diğer Modüller
                </h2>
                <button
                  type="button"
                  onClick={() => setIsDrawerOpen(false)}
                  aria-label="Kapat"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              <div className="overflow-y-auto px-3 py-3">
                <ul className="space-y-1">
                  {secondaryItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.to}>
                        <NavLink
                          to={item.to}
                          onClick={() => setIsDrawerOpen(false)}
                          className={({ isActive }) =>
                            clsx(
                              'flex min-h-[48px] items-center justify-between rounded-lg px-3 text-sm font-medium transition-colors duration-150',
                              isActive
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-800 hover:bg-slate-100',
                            )
                          }
                        >
                          <span className="flex items-center gap-3">
                            <Icon className="h-5 w-5 shrink-0" aria-hidden={true} />
                            <span>{item.label}</span>
                          </span>
                          <ChevronRight className="h-4 w-4 opacity-60" aria-hidden="true" />
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>

                {user && (
                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-200 pt-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {user.fullName}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {userRoleLabel}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-md border border-slate-200 px-3.5 text-sm font-medium text-red-700 transition-colors duration-150 hover:bg-red-50"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      Çıkış Yap
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

export default AppShell;
