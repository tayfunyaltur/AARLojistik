import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import { UserRole } from '@aar/database';
import * as bcrypt from 'bcryptjs';
import type { PrismaService } from '../../prisma/prisma.service';
import { AuthService, type AuthUserProfile, type JwtPayload } from './auth.service';
import { UsersService, type SafeUser } from '../users/users.service';

const PASSWORD_PLAINTEXT = 'Lojistik2026!';
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD_PLAINTEXT, 4);

interface AuthPrismaMock {
  user: {
    findUnique: ReturnType<typeof mock.fn>;
    update: ReturnType<typeof mock.fn>;
  };
}

interface UsersPrismaMock {
  user: {
    findMany: ReturnType<typeof mock.fn>;
    findUnique: ReturnType<typeof mock.fn>;
    create: ReturnType<typeof mock.fn>;
    update: ReturnType<typeof mock.fn>;
    delete: ReturnType<typeof mock.fn>;
  };
}

function makeAuthProfile(overrides: Partial<AuthUserProfile> = {}): AuthUserProfile {
  const now = new Date('2026-03-10T09:00:00.000Z');
  return {
    id: 'user-mehmet',
    username: 'mehmet.yilmaz',
    fullName: 'Mehmet Yılmaz',
    role: UserRole.USER,
    isActive: true,
    lastLoginAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeSafeUser(overrides: Partial<SafeUser> = {}): SafeUser {
  const now = new Date('2026-03-10T09:00:00.000Z');
  return {
    id: 'user-super-admin',
    username: 'super_admin',
    fullName: 'Sistem Yöneticisi',
    role: UserRole.SUPER_ADMIN,
    isActive: true,
    lastLoginAt: null,
    createdById: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createAuthHarness() {
  const prismaMock: AuthPrismaMock = {
    user: {
      findUnique: mock.fn(),
      update: mock.fn(),
    },
  };
  const signAsync = mock.fn(async (_payload: JwtPayload) => 'signed.jwt.token');
  const jwtMock = { signAsync } as unknown as JwtService;
  const service = new AuthService(prismaMock as unknown as PrismaService, jwtMock);

  return { service, prismaMock, signAsync };
}

function createUsersHarness() {
  const prismaMock: UsersPrismaMock = {
    user: {
      findMany: mock.fn(),
      findUnique: mock.fn(),
      create: mock.fn(),
      update: mock.fn(),
      delete: mock.fn(),
    },
  };
  const service = new UsersService(prismaMock as unknown as PrismaService);

  return { service, prismaMock };
}

describe('AuthService', () => {
  it('logs in using case-insensitive and trimmed username', async () => {
    const { service, prismaMock, signAsync } = createAuthHarness();
    const profile = makeAuthProfile({ username: 'mehmet.yilmaz' });

    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      id: profile.id,
      passwordHash: PASSWORD_HASH,
      isActive: true,
    }));
    prismaMock.user.update.mock.mockImplementationOnce(async () => profile);

    const result = await service.login({
      username: '  MeHmEt.YiLmAz  ',
      password: PASSWORD_PLAINTEXT,
    });

    assert.equal(result.accessToken, 'signed.jwt.token');
    assert.equal(result.user.username, 'mehmet.yilmaz');

    const findArgs = prismaMock.user.findUnique.mock.calls[0]?.arguments[0] as {
      where: { username: string };
    };
    assert.equal(findArgs.where.username, 'mehmet.yilmaz');
    assert.equal(prismaMock.user.update.mock.callCount(), 1);
    assert.deepEqual(signAsync.mock.calls[0]?.arguments[0], {
      sub: profile.id,
      username: profile.username,
      role: profile.role,
    });
  });

  it('rejects login for inactive users (isActive = false)', async () => {
    const { service, prismaMock, signAsync } = createAuthHarness();

    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'user-pasif',
      passwordHash: PASSWORD_HASH,
      isActive: false,
    }));

    await assert.rejects(
      () =>
        service.login({
          username: 'pasif.kullanici',
          password: PASSWORD_PLAINTEXT,
        }),
      (error: unknown) =>
        error instanceof UnauthorizedException && error.getStatus() === 401,
    );

    assert.equal(prismaMock.user.update.mock.callCount(), 0);
    assert.equal(signAsync.mock.callCount(), 0);
  });

  it('rejects login when user does not exist', async () => {
    const { service, prismaMock } = createAuthHarness();
    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => null);

    await assert.rejects(
      () =>
        service.login({
          username: 'olmayan.kullanici',
          password: PASSWORD_PLAINTEXT,
        }),
      UnauthorizedException,
    );
  });

  it('rejects login when password does not match', async () => {
    const { service, prismaMock, signAsync } = createAuthHarness();
    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'user-mehmet',
      passwordHash: PASSWORD_HASH,
      isActive: true,
    }));

    await assert.rejects(
      () =>
        service.login({
          username: 'mehmet.yilmaz',
          password: 'YanlisSifre99!',
        }),
      UnauthorizedException,
    );

    assert.equal(prismaMock.user.update.mock.callCount(), 0);
    assert.equal(signAsync.mock.callCount(), 0);
  });

  it('rejects getProfile for inactive or missing users', async () => {
    const { service, prismaMock } = createAuthHarness();
    prismaMock.user.findUnique.mock.mockImplementationOnce(async () =>
      makeAuthProfile({ isActive: false }),
    );

    await assert.rejects(
      () => service.getProfile('user-mehmet'),
      UnauthorizedException,
    );

    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => null);
    await assert.rejects(
      () => service.getProfile('missing-id'),
      NotFoundException,
    );
  });

  it('rejects changePassword for inactive users and wrong current password', async () => {
    const { service, prismaMock } = createAuthHarness();
    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'user-mehmet',
      passwordHash: PASSWORD_HASH,
      isActive: false,
    }));

    await assert.rejects(
      () =>
        service.changePassword('user-mehmet', {
          currentPassword: PASSWORD_PLAINTEXT,
          newPassword: 'YeniSifre2026!',
        }),
      UnauthorizedException,
    );

    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'user-mehmet',
      passwordHash: PASSWORD_HASH,
      isActive: true,
    }));

    await assert.rejects(
      () =>
        service.changePassword('user-mehmet', {
          currentPassword: 'YanlisMevcutSifre!',
          newPassword: 'YeniSifre2026!',
        }),
      UnauthorizedException,
    );
    assert.equal(prismaMock.user.update.mock.callCount(), 0);
  });
});

describe('UsersService super_admin protection', () => {
  it('prevents deleting super_admin', async () => {
    const { service, prismaMock } = createUsersHarness();
    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'user-super-admin',
      username: 'super_admin',
    }));

    await assert.rejects(
      () => service.remove('user-super-admin'),
      (error: unknown) =>
        error instanceof ForbiddenException && error.getStatus() === 403,
    );

    assert.equal(prismaMock.user.delete.mock.callCount(), 0);
  });

  it('allows deleting a non-super_admin user', async () => {
    const { service, prismaMock } = createUsersHarness();
    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'user-operasyon',
      username: 'operasyon.ali',
    }));
    prismaMock.user.delete.mock.mockImplementationOnce(async () => ({
      id: 'user-operasyon',
    }));

    const result = await service.remove('user-operasyon');

    assert.deepEqual(result, { deleted: true, id: 'user-operasyon' });
    assert.equal(prismaMock.user.delete.mock.callCount(), 1);
  });

  it('prevents deactivating super_admin even by itself', async () => {
    const { service, prismaMock } = createUsersHarness();
    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'user-super-admin',
      username: 'super_admin',
      role: UserRole.SUPER_ADMIN,
    }));

    await assert.rejects(
      () =>
        service.update(
          'user-super-admin',
          { isActive: false },
          {
            id: 'user-super-admin',
            username: 'super_admin',
            role: UserRole.SUPER_ADMIN,
          },
        ),
      (error: unknown) =>
        error instanceof ForbiddenException && error.getStatus() === 403,
    );

    assert.equal(prismaMock.user.update.mock.callCount(), 0);
  });

  it('prevents demoting super_admin to ADMIN or USER', async () => {
    const { service, prismaMock } = createUsersHarness();
    const superActor = {
      id: 'user-super-admin',
      username: 'super_admin',
      role: UserRole.SUPER_ADMIN,
    };

    for (const demotedRole of [UserRole.ADMIN, UserRole.USER]) {
      prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
        id: 'user-super-admin',
        username: 'super_admin',
        role: UserRole.SUPER_ADMIN,
      }));

      await assert.rejects(
        () =>
          service.update(
            'user-super-admin',
            { role: demotedRole },
            superActor,
          ),
        (error: unknown) =>
          error instanceof ForbiddenException && error.getStatus() === 403,
      );
    }

    assert.equal(prismaMock.user.update.mock.callCount(), 0);
  });

  it('prevents another user from modifying super_admin', async () => {
    const { service, prismaMock } = createUsersHarness();
    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'user-super-admin',
      username: 'super_admin',
      role: UserRole.SUPER_ADMIN,
    }));

    await assert.rejects(
      () =>
        service.update(
          'user-super-admin',
          { fullName: 'Yetkisiz Değişiklik' },
          {
            id: 'user-admin-2',
            username: 'yonetici.ayse',
            role: UserRole.ADMIN,
          },
        ),
      ForbiddenException,
    );

    assert.equal(prismaMock.user.update.mock.callCount(), 0);
  });

  it('allows super_admin to update its own display name while keeping role and active state', async () => {
    const { service, prismaMock } = createUsersHarness();
    const updatedUser = makeSafeUser({ fullName: 'AAR Süper Yönetici' });

    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'user-super-admin',
      username: 'super_admin',
      role: UserRole.SUPER_ADMIN,
    }));
    prismaMock.user.update.mock.mockImplementationOnce(async () => updatedUser);

    const result = await service.update(
      'user-super-admin',
      {
        fullName: '  AAR Süper Yönetici  ',
        role: UserRole.SUPER_ADMIN,
        isActive: true,
      },
      {
        id: 'user-super-admin',
        username: 'super_admin',
        role: UserRole.SUPER_ADMIN,
      },
    );

    assert.equal(result.fullName, 'AAR Süper Yönetici');
    assert.equal(prismaMock.user.update.mock.callCount(), 1);
  });

  it('rejects non-SUPER_ADMIN actor assigning SUPER_ADMIN role on create', async () => {
    const { service, prismaMock } = createUsersHarness();
    prismaMock.user.findUnique.mock.mockImplementationOnce(async () => ({
      role: UserRole.ADMIN,
    }));

    await assert.rejects(
      () =>
        service.create(
          {
            username: 'yeni.super',
            fullName: 'Yeni Yönetici',
            password: PASSWORD_PLAINTEXT,
            role: UserRole.SUPER_ADMIN,
          },
          'user-admin-2',
        ),
      ForbiddenException,
    );

    assert.equal(prismaMock.user.create.mock.callCount(), 0);
  });
});
