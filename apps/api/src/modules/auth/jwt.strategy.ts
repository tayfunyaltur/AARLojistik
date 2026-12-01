import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { UserRole } from '@aar/database';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export interface JwtStrategyPayload {
  sub?: string;
  id?: string;
  username?: string;
  role?: UserRole;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET ?? 'aar-logistics-dev-secret',
    });
  }

  async validate(payload: JwtStrategyPayload): Promise<AuthenticatedUser> {
    const userId = payload.sub ?? payload.id;
    if (!userId) {
      throw new UnauthorizedException('Geçersiz oturum belirteci.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        fullName: true,
        role: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Oturum geçersiz veya kullanıcı pasif durumda.');
    }

    return user;
  }
}
