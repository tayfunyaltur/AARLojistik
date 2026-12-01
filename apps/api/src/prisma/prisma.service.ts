import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient, UserRole } from '@aar/database';
import * as bcrypt from 'bcryptjs';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();
    await this.ensureSuperAdmin();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  private async ensureSuperAdmin(): Promise<void> {
    const existing = await this.user.findUnique({
      where: { username: 'super_admin' },
      select: { id: true },
    });

    if (existing) {
      return;
    }

    const passwordHash = await bcrypt.hash('admin123', 12);

    await this.user.upsert({
      where: { username: 'super_admin' },
      update: {},
      create: {
        username: 'super_admin',
        fullName: 'Sistem Yöneticisi',
        passwordHash,
        role: UserRole.SUPER_ADMIN,
        isActive: true,
      },
    });

    this.logger.log('Default super_admin account ensured');
  }
}
