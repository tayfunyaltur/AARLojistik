import { useId, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  USER_ROLES,
  USER_ROLE_LABELS,
  type UserRole,
} from '@aar/shared-domain';
import {
  AdaptiveDataView,
  type AdaptiveColumn,
  type AdaptiveRowAction,
} from '../../components/responsive/AdaptiveDataView';
import { useAuth } from '../../hooks/use-auth';
import {
  useCreateUser,
  useDeleteUser,
  useUpdateUser,
  useUsers,
  type UserRecord,
} from '../../hooks/use-users';

type ActiveFilter = 'all' | 'active' | 'inactive';

function isProtectedSuperAdmin(record: UserRecord): boolean {
  return (
    String(record.role).toUpperCase() === 'SUPER_ADMIN' ||
    record.username.toLowerCase() === 'super_admin'
  );
}

function getRoleBadgeLabel(record: UserRecord): string {
  if (isProtectedSuperAdmin(record)) {
    return 'Süper Yönetici';
  }
  return USER_ROLE_LABELS[record.role] ?? record.role;
}

function formatDate(value?: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | ''>('');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('all');

  const queryFilters = useMemo(
    () => ({
      search: search.trim() || undefined,
      role: roleFilter || undefined,
      isActive:
        activeFilter === 'all' ? undefined : activeFilter === 'active',
    }),
    [activeFilter, roleFilter, search],
  );

  const { data: users = [], isLoading, error, refetch } = useUsers(queryFilters);
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  const deleteUser = useDeleteUser();

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [formUsername, setFormUsername] = useState('');
  const [formFullName, setFormFullName] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('OPERATOR');
  const [formPassword, setFormPassword] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const [resetTarget, setResetTarget] = useState<UserRecord | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<UserRecord | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const searchId = useId();
  const roleFilterId = useId();
  const statusFilterId = useId();
  const modalTitleId = useId();
  const resetTitleId = useId();
  const deleteTitleId = useId();

  const openCreateModal = () => {
    setEditingUser(null);
    setFormUsername('');
    setFormFullName('');
    setFormRole('OPERATOR');
    setFormPassword('');
    setFormIsActive(true);
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditModal = (record: UserRecord) => {
    setEditingUser(record);
    setFormUsername(record.username);
    setFormFullName(record.fullName);
    setFormRole(record.role);
    setFormPassword('');
    setFormIsActive(record.isActive);
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleFormSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const trimmedName = formFullName.trim();
    if (trimmedName.length < 2) {
      setFormError('Ad soyad en az 2 karakter olmalıdır.');
      return;
    }

    if (editingUser) {
      const protectedUser = isProtectedSuperAdmin(editingUser);
      try {
        await updateUser.mutateAsync({
          id: editingUser.id,
          data: {
            fullName: trimmedName,
            ...(protectedUser ? {} : { role: formRole, isActive: formIsActive }),
          },
        });
        setIsFormOpen(false);
      } catch (err: unknown) {
        setFormError(
          err instanceof Error ? err.message : 'Kullanıcı güncellenemedi.',
        );
      }
      return;
    }

    const trimmedUsername = formUsername.trim().toLowerCase();
    if (trimmedUsername.length < 3) {
      setFormError('Kullanıcı adı en az 3 karakter olmalıdır.');
      return;
    }

    if (formPassword.length < 8) {
      setFormError('Şifre en az 8 karakter olmalıdır.');
      return;
    }

    try {
      await createUser.mutateAsync({
        username: trimmedUsername,
        fullName: trimmedName,
        password: formPassword,
        role: formRole,
        isActive: formIsActive,
      });
      setIsFormOpen(false);
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Kullanıcı oluşturulamadı.',
      );
    }
  };

  const handleResetPasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!resetTarget) return;
    setResetError(null);

    if (resetPasswordValue.length < 8) {
      setResetError('Yeni şifre en az 8 karakter olmalıdır.');
      return;
    }

    try {
      await updateUser.mutateAsync({
        id: resetTarget.id,
        data: { password: resetPasswordValue },
      });
      setResetTarget(null);
      setResetPasswordValue('');
    } catch (err: unknown) {
      setResetError(
        err instanceof Error ? err.message : 'Şifre sıfırlanamadı.',
      );
    }
  };

  const handleToggleActive = async (record: UserRecord) => {
    if (isProtectedSuperAdmin(record) || record.id === currentUser?.id) {
      return;
    }
    setActionError(null);
    try {
      await updateUser.mutateAsync({
        id: record.id,
        data: { isActive: !record.isActive },
      });
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'Kullanıcı durumu güncellenemedi.',
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isProtectedSuperAdmin(deleteTarget)) {
      return;
    }
    setActionError(null);
    try {
      await deleteUser.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'Kullanıcı silinemedi.',
      );
      setDeleteTarget(null);
    }
  };

  const columns: ReadonlyArray<AdaptiveColumn<UserRecord>> = useMemo(
    () => [
      {
        key: 'fullName',
        header: 'Ad Soyad',
        isPrimary: true,
        sortValue: (item) => item.fullName,
        render: (item) => (
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-900">{item.fullName}</span>
            {item.id === currentUser?.id && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                Siz
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'username',
        header: 'Kullanıcı Adı',
        isSecondary: true,
        sortValue: (item) => item.username,
        render: (item) => (
          <span className="font-mono text-xs text-slate-600">@{item.username}</span>
        ),
      },
      {
        key: 'role',
        header: 'Rol',
        sortValue: (item) => getRoleBadgeLabel(item),
        render: (item) => {
          const isSuper = isProtectedSuperAdmin(item);
          return (
            <span
              className={clsx(
                'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium',
                isSuper
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : item.role === 'ADMIN'
                    ? 'border-slate-300 bg-slate-100 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-700',
              )}
            >
              {getRoleBadgeLabel(item)}
            </span>
          );
        },
      },
      {
        key: 'isActive',
        header: 'Durum',
        sortValue: (item) => (item.isActive ? 1 : 0),
        render: (item) => (
          <span
            className={clsx(
              'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium',
              item.isActive
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-slate-100 text-slate-600',
            )}
          >
            <span
              className={clsx(
                'h-1.5 w-1.5 rounded-full',
                item.isActive ? 'bg-emerald-600' : 'bg-slate-400',
              )}
              aria-hidden="true"
            />
            {item.isActive ? 'Aktif' : 'Pasif'}
          </span>
        ),
      },
      {
        key: 'createdAt',
        header: 'Kayıt Tarihi',
        sortValue: (item) => item.createdAt ?? '',
        render: (item) => (
          <span className="tabular-nums text-slate-600">
            {formatDate(item.createdAt)}
          </span>
        ),
      },
    ],
    [currentUser?.id],
  );

  const actions: ReadonlyArray<AdaptiveRowAction<UserRecord>> = useMemo(
    () => [
      {
        id: 'edit',
        label: 'Düzenle',
        icon: <Pencil className="h-4 w-4" aria-hidden="true" />,
        onClick: openEditModal,
      },
      {
        id: 'reset-password',
        label: 'Şifre Sıfırla',
        icon: <KeyRound className="h-4 w-4" aria-hidden="true" />,
        onClick: (item) => {
          setResetTarget(item);
          setResetPasswordValue('');
          setResetError(null);
        },
      },
      {
        id: 'toggle-active',
        label: 'Durum Değiştir',
        icon: <Power className="h-4 w-4" aria-hidden="true" />,
        onClick: (item) => void handleToggleActive(item),
        disabled: (item) =>
          isProtectedSuperAdmin(item) ||
          item.id === currentUser?.id ||
          updateUser.isPending,
      },
      {
        id: 'delete',
        label: 'Sil',
        icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
        variant: 'danger',
        onClick: (item) => setDeleteTarget(item),
        disabled: (item) =>
          isProtectedSuperAdmin(item) ||
          item.id === currentUser?.id ||
          deleteUser.isPending,
      },
    ],
    [currentUser?.id, deleteUser.isPending, updateUser.isPending],
  );

  const isEditingProtected = editingUser ? isProtectedSuperAdmin(editingUser) : false;
  const isSavingForm = createUser.isPending || updateUser.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Kullanıcı Yönetimi
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Sistem kullanıcılarını, rollerini ve erişim durumlarını yönetin.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Yeni Kullanıcı</span>
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50/80 px-4 py-3 text-sm text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Uyarıyı kapat"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded text-red-700 hover:bg-red-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:grid-cols-3">
        <div>
          <label htmlFor={searchId} className="sr-only">
            Kullanıcı ara
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id={searchId}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Ad soyad veya kullanıcı adı ara..."
              className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 sm:text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor={roleFilterId} className="sr-only">
            Role göre filtrele
          </label>
          <select
            id={roleFilterId}
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value as UserRole | '')}
            className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 sm:text-sm"
          >
            <option value="">Tüm Roller</option>
            {USER_ROLES.map((role) => (
              <option key={role} value={role}>
                {USER_ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={statusFilterId} className="sr-only">
            Duruma göre filtrele
          </label>
          <select
            id={statusFilterId}
            value={activeFilter}
            onChange={(event) => setActiveFilter(event.target.value as ActiveFilter)}
            className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 sm:text-sm"
          >
            <option value="all">Tüm Durumlar</option>
            <option value="active">Sadece Aktif</option>
            <option value="inactive">Sadece Pasif</option>
          </select>
        </div>
      </div>

      <AdaptiveDataView
        data={users}
        columns={columns}
        keyExtractor={(item) => item.id}
        actions={actions}
        isLoading={isLoading}
        error={error?.message ?? null}
        onRetry={() => void refetch()}
        caption="Sistem kullanıcıları listesi"
        emptyTitle="Kullanıcı bulunamadı"
        emptyDescription="Filtrelere uygun kullanıcı yok veya henüz kullanıcı eklenmedi."
        emptyAction={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-slate-800"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>İlk Kullanıcıyı Ekle</span>
          </button>
        }
      />

      {isFormOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4">
            <div
              className="fixed inset-0 bg-slate-950/45"
              aria-hidden="true"
              onClick={() => !isSavingForm && setIsFormOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={modalTitleId}
              className="relative z-10 flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:max-w-md md:rounded-lg md:pb-0"
            >
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                <h2
                  id={modalTitleId}
                  className="text-base font-semibold tracking-tight text-slate-900"
                >
                  {editingUser ? 'Kullanıcıyı Düzenle' : 'Yeni Kullanıcı'}
                </h2>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  disabled={isSavingForm}
                  aria-label="Kapat"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              <form
                onSubmit={handleFormSubmit}
                noValidate
                className="space-y-4 overflow-y-auto px-5 py-4"
              >
                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-sm text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                    <span>{formError}</span>
                  </div>
                )}

                {!editingUser && (
                  <div>
                    <label
                      htmlFor="user-form-username"
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      Kullanıcı Adı
                    </label>
                    <input
                      id="user-form-username"
                      type="text"
                      value={formUsername}
                      onChange={(event) => setFormUsername(event.target.value)}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      required
                      disabled={isSavingForm}
                      placeholder="mehmet.yilmaz"
                      className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="user-form-fullname"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Ad Soyad
                  </label>
                  <input
                    id="user-form-fullname"
                    type="text"
                    value={formFullName}
                    onChange={(event) => setFormFullName(event.target.value)}
                    required
                    disabled={isSavingForm}
                    placeholder="Mehmet Yılmaz"
                    className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="user-form-role"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Rol
                  </label>
                  <select
                    id="user-form-role"
                    value={formRole}
                    onChange={(event) => setFormRole(event.target.value as UserRole)}
                    disabled={isSavingForm || isEditingProtected}
                    className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                  >
                    {USER_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {USER_ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                  {isEditingProtected && (
                    <p className="mt-1 text-xs text-slate-500">
                      Süper Yönetici rolü ve aktiflik durumu değiştirilemez.
                    </p>
                  )}
                </div>

                {!editingUser && (
                  <div>
                    <label
                      htmlFor="user-form-password"
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      Başlangıç Şifresi
                    </label>
                    <input
                      id="user-form-password"
                      type="password"
                      value={formPassword}
                      onChange={(event) => setFormPassword(event.target.value)}
                      required
                      minLength={8}
                      disabled={isSavingForm}
                      placeholder="En az 8 karakter"
                      className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                )}

                <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={formIsActive}
                    onChange={(event) => setFormIsActive(event.target.checked)}
                    disabled={
                      isSavingForm ||
                      isEditingProtected ||
                      editingUser?.id === currentUser?.id
                    }
                    className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 disabled:opacity-50"
                  />
                  <span>Hesap aktif</span>
                </label>

                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    disabled={isSavingForm}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    İptal
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingForm}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {isSavingForm && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    <span>{editingUser ? 'Güncelle' : 'Oluştur'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {resetTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4">
            <div
              className="fixed inset-0 bg-slate-950/45"
              aria-hidden="true"
              onClick={() => !updateUser.isPending && setResetTarget(null)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={resetTitleId}
              className="relative z-10 w-full rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:max-w-md md:rounded-lg md:pb-0"
            >
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                <h2
                  id={resetTitleId}
                  className="text-base font-semibold tracking-tight text-slate-900"
                >
                  Şifre Sıfırla
                </h2>
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  disabled={updateUser.isPending}
                  aria-label="Kapat"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={handleResetPasswordSubmit} noValidate className="space-y-4 px-5 py-4">
                <p className="text-sm text-slate-600">
                  <span className="font-medium text-slate-900">{resetTarget.fullName}</span>{' '}
                  (@{resetTarget.username}) için yeni şifre belirleyin.
                </p>

                {resetError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-sm text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                    <span>{resetError}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="reset-password-input"
                    className="mb-1.5 block text-sm font-medium text-slate-700"
                  >
                    Yeni Şifre
                  </label>
                  <input
                    id="reset-password-input"
                    type="password"
                    value={resetPasswordValue}
                    onChange={(event) => setResetPasswordValue(event.target.value)}
                    required
                    minLength={8}
                    disabled={updateUser.isPending}
                    placeholder="En az 8 karakter"
                    className="block min-h-[44px] w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>

                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    disabled={updateUser.isPending}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    İptal
                  </button>
                  <button
                    type="submit"
                    disabled={updateUser.isPending}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {updateUser.isPending && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    <span>Şifreyi Sıfırla</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {deleteTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-4">
            <div
              className="fixed inset-0 bg-slate-950/45"
              aria-hidden="true"
              onClick={() => !deleteUser.isPending && setDeleteTarget(null)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={deleteTitleId}
              className="relative z-10 w-full rounded-t-2xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] md:max-w-sm md:rounded-lg md:pb-5"
            >
              <h2
                id={deleteTitleId}
                className="text-base font-semibold tracking-tight text-slate-900"
              >
                Kullanıcıyı Sil
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                <span className="font-medium text-slate-900">{deleteTarget.fullName}</span>{' '}
                kullanıcısını silmek istediğinize emin misiniz? Bu işlem geri alınamaz.
              </p>

              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  disabled={deleteUser.isPending}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  İptal
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmDelete()}
                  disabled={deleteUser.isPending}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-red-600 px-4 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {deleteUser.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>Sil</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

export default UsersPage;
