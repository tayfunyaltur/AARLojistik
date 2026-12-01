import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedUser } from '../decorators/current-user.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

interface JwtTokenPayload {
  sub?: string;
  id?: string;
}

interface RequestWithUser extends Request {
  user?: AuthenticatedUser;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly fallbackJwtService: JwtService;

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    @Optional() private readonly jwtService?: JwtService,
  ) {
    this.fallbackJwtService = new JwtService({
      secret: process.env.JWT_SECRET ?? 'aar-logistics-dev-secret',
    });
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const token = this.extractBearerToken(request);

    const payload = await this.verifyToken(token);
    const userId = payload.sub ?? payload.id;
    if (!userId) {
      throw new UnauthorizedException('Geçersiz oturum belirteci.');
    }

    // Re-check database status on every request so deactivated accounts are blocked immediately.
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

    request.user = user;
    return true;
  }

  private extractBearerToken(request: Request): string {
    const authHeader = request.headers.authorization;
    if (!authHeader) {
      throw new UnauthorizedException('Yetkilendirme bilgisi bulunamadı.');
    }

    const [scheme, token] = authHeader.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Geçersiz yetkilendirme biçimi.');
    }

    return token;
  }

  private async verifyToken(token: string): Promise<JwtTokenPayload> {
    const verifier = this.jwtService ?? this.fallbackJwtService;
    try {
      return await verifier.verifyAsync<JwtTokenPayload>(token);
    } catch {
      throw new UnauthorizedException('Oturum süresi dolmuş veya belirteç geçersiz.');
    }
  }
}
