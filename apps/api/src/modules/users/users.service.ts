import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole, type Prisma } from '@aar/database';
import {
  normalizeUsername,
  type CreateUserDto,
  type UpdateUserDto,
  type UserRole as SharedUserRole,
} from '@aar/shared-domain';
import * as bcrypt from 'bcryptjs';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

const BCRYPT_ROUNDS = 12;
const SUPER_ADMIN_USERNAME = 'super_admin';

const USER_PUBLIC_SELECT = {
  id: true,
  username: true,
  fullName: true,
  role: true,
  isActive: true,
  lastLoginAt: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.UserSelect;

export type SafeUser = Prisma.UserGetPayload<{
  select: typeof USER_PUBLIC_SELECT;
}>;

export type CreateUserInput = Omit<CreateUserDto, 'role' | 'isActive'> & {
  role?: UserRole | SharedUserRole;
  isActive?: boolean;
};

export type UpdateUserInput = Omit<UpdateUserDto, 'role'> & {
  role?: UserRole | SharedUserRole;
};

export type UserActor = Pick<AuthenticatedUser, 'id' | 'username' | 'role'>;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<SafeUser[]> {
    return this.prisma.user.findMany({
      select: USER_PUBLIC_SELECT,
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: USER_PUBLIC_SELECT,
    });

    if (!user) {
      throw new NotFoundException('Kullanıcı bulunamadı.');
    }

    return user;
  }

  async create(dto: CreateUserInput, actorId?: string): Promise<SafeUser> {
    const username = normalizeUsername(dto.username);
    const role = this.resolveRole(dto.role);

    if (role === UserRole.SUPER_ADMIN) {
      const actor = actorId
        ? await this.prisma.user.findUnique({
            where: { id: actorId },
            select: { role: true },
          })
        : null;

      if (!actor || actor.role !== UserRole.SUPER_ADMIN) {
        throw new ForbiddenException(
          'SUPER_ADMIN rolü yalnızca süper yönetici tarafından atanabilir.',
        );
      }
    }

    const existing = await this.prisma.user.findUnique({
      where: { username },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('Bu kullanıcı adı zaten kullanımda.');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    return this.prisma.user.create({
      data: {
        username,
        fullName: dto.fullName.trim(),
        passwordHash,
        role,
        isActive: dto.isActive ?? true,
        createdById: actorId ?? null,
      },
      select: USER_PUBLIC_SELECT,
    });
  }

  async update(
    id: string,
    dto: UpdateUserInput,
    actor?: UserActor,
  ): Promise<SafeUser> {
    const target = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        username: true,
        role: true,
      },
    });

    if (!target) {
      throw new NotFoundException('Kullanıcı bulunamadı.');
    }

    const nextRole =
      dto.role !== undefined ? this.resolveRole(dto.role) : undefined;

    if (target.username === SUPER_ADMIN_USERNAME) {
      if (!actor || actor.id !== target.id) {
        throw new ForbiddenException(
          'super_admin hesabı başka kullanıcılar tarafından değiştirilemez.',
        );
      }

      if (dto.isActive === false) {
        throw new ForbiddenException(
          'super_admin hesabı pasif duruma getirilemez.',
        );
      }

      if (nextRole !== undefined && nextRole !== target.role) {
        throw new ForbiddenException(
          'super_admin hesabının rolü değiştirilemez.',
        );
      }
    } else if (
      nextRole === UserRole.SUPER_ADMIN &&
      target.role !== UserRole.SUPER_ADMIN &&
      actor?.role !== UserRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException(
        'SUPER_ADMIN rolü yalnızca süper yönetici tarafından atanabilir.',
      );
    }

    const data: Prisma.UserUpdateInput = {};

    if (dto.fullName !== undefined) {
      data.fullName = dto.fullName.trim();
    }

    if (dto.password !== undefined) {
      data.passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    }

    if (nextRole !== undefined) {
      data.role = nextRole;
    }

    if (dto.isActive !== undefined) {
      data.isActive = dto.isActive;
    }

    return this.prisma.user.update({
      where: { id },
      data,
      select: USER_PUBLIC_SELECT,
    });
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    const target = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        username: true,
      },
    });

    if (!target) {
      throw new NotFoundException('Kullanıcı bulunamadı.');
    }

    if (target.username === SUPER_ADMIN_USERNAME) {
      throw new ForbiddenException('super_admin hesabı silinemez.');
    }

    await this.prisma.user.delete({
      where: { id },
    });

    return { deleted: true, id };
  }

  private resolveRole(role?: UserRole | SharedUserRole): UserRole {
    if (role === undefined) {
      return UserRole.USER;
    }

    if (
      role === UserRole.SUPER_ADMIN ||
      role === UserRole.ADMIN ||
      role === UserRole.USER
    ) {
      return role;
    }

    throw new BadRequestException('Geçersiz kullanıcı rolü.');
  }
}
