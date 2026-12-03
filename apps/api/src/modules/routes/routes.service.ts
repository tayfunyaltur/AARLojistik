import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@aar/database';
import {
  CreateRouteDto,
  RouteQueryDto,
  UpdateRouteDto,
} from '@aar/shared-domain';
import { PrismaService } from '../../prisma/prisma.service';

export type CreateRouteInput = Partial<CreateRouteDto> & {
  customerId: string;
  fromLocation?: string;
  toLocation?: string;
  ratePerKg?: number;
};

export type UpdateRouteInput = Partial<UpdateRouteDto> & {
  customerId?: string;
  fromLocation?: string;
  toLocation?: string;
  ratePerKg?: number;
};

export type RouteListQuery = Partial<RouteQueryDto> & {
  customerId?: string;
  fromLocation?: string;
  toLocation?: string;
};

const ROUTE_INCLUDE = {
  customer: {
    select: {
      id: true,
      name: true,
    },
  },
} satisfies Prisma.RouteInclude;

type RouteWithCustomer = Prisma.RouteGetPayload<{
  include: typeof ROUTE_INCLUDE;
}>;

export interface FormattedRoute {
  id: string;
  customerId: string;
  fromLocation: string;
  toLocation: string;
  ratePerKg: number;
  origin: string;
  destination: string;
  defaultRatePerKg: number;
  customerName: string | null;
  isActive: boolean;
  customer: {
    id: string;
    name: string;
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

function formatRoute(route: RouteWithCustomer): FormattedRoute {
  const ratePerKg = Number(route.ratePerKg);
  return {
    ...route,
    ratePerKg,
    origin: route.fromLocation,
    destination: route.toLocation,
    defaultRatePerKg: ratePerKg,
    customerName: route.customer?.name ?? null,
    isActive: true,
  };
}

@Injectable()
export class RoutesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query?: RouteListQuery) {
    const where: Prisma.RouteWhereInput = {};

    if (query?.customerId) {
      where.customerId = query.customerId;
    }

    if (query?.fromLocation?.trim()) {
      where.fromLocation = {
        contains: query.fromLocation.trim(),
        mode: 'insensitive',
      };
    }

    if (query?.toLocation?.trim()) {
      where.toLocation = {
        contains: query.toLocation.trim(),
        mode: 'insensitive',
      };
    }

    const search = query?.search?.trim();
    if (search) {
      where.OR = [
        { fromLocation: { contains: search, mode: 'insensitive' } },
        { toLocation: { contains: search, mode: 'insensitive' } },
        { customer: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const routes = await this.prisma.route.findMany({
      where,
      include: ROUTE_INCLUDE,
      orderBy: [
        { customer: { name: 'asc' } },
        { fromLocation: 'asc' },
        { toLocation: 'asc' },
      ],
    });

    return routes.map(formatRoute);
  }

  async findByCustomer(customerId: string) {
    await this.ensureCustomerExists(customerId);

    const routes = await this.prisma.route.findMany({
      where: { customerId },
      include: ROUTE_INCLUDE,
      orderBy: [{ fromLocation: 'asc' }, { toLocation: 'asc' }],
    });

    return routes.map(formatRoute);
  }

  async findOne(id: string) {
    const route = await this.prisma.route.findUnique({
      where: { id },
      include: ROUTE_INCLUDE,
    });

    if (!route) {
      throw new NotFoundException('Güzergah tarifesi bulunamadı.');
    }

    return formatRoute(route);
  }

  async create(dto: CreateRouteInput) {
    if (!dto.customerId) {
      throw new BadRequestException('Müşteri seçimi zorunludur.');
    }
    await this.ensureCustomerExists(dto.customerId);

    const fromLocation = (dto.fromLocation ?? dto.origin ?? '').trim();
    const toLocation = (dto.toLocation ?? dto.destination ?? '').trim();
    const ratePerKg = dto.ratePerKg ?? dto.defaultRatePerKg;

    if (!fromLocation) {
      throw new BadRequestException('Çıkış noktası zorunludur.');
    }
    if (!toLocation) {
      throw new BadRequestException('Varış noktası zorunludur.');
    }
    if (
      typeof ratePerKg !== 'number' ||
      !Number.isFinite(ratePerKg) ||
      ratePerKg < 0
    ) {
      throw new BadRequestException('Geçerli bir kg birim fiyatı giriniz.');
    }

    const route = await this.prisma.route.create({
      data: {
        customerId: dto.customerId,
        fromLocation,
        toLocation,
        ratePerKg: new Prisma.Decimal(ratePerKg.toFixed(4)),
      },
      include: ROUTE_INCLUDE,
    });

    return formatRoute(route);
  }

  async update(id: string, dto: UpdateRouteInput) {
    const existing = await this.prisma.route.findUnique({
      where: { id },
      select: { id: true, customerId: true },
    });

    if (!existing) {
      throw new NotFoundException('Güzergah tarifesi bulunamadı.');
    }

    const data: Prisma.RouteUpdateInput = {};

    if (dto.customerId !== undefined && dto.customerId !== existing.customerId) {
      await this.ensureCustomerExists(dto.customerId);
      data.customer = { connect: { id: dto.customerId } };
    }

    const rawFrom = dto.fromLocation ?? dto.origin;
    if (rawFrom !== undefined) {
      const fromLocation = rawFrom.trim();
      if (!fromLocation) {
        throw new BadRequestException('Çıkış noktası boş olamaz.');
      }
      data.fromLocation = fromLocation;
    }

    const rawTo = dto.toLocation ?? dto.destination;
    if (rawTo !== undefined) {
      const toLocation = rawTo.trim();
      if (!toLocation) {
        throw new BadRequestException('Varış noktası boş olamaz.');
      }
      data.toLocation = toLocation;
    }

    const rawRate = dto.ratePerKg ?? dto.defaultRatePerKg;
    if (rawRate !== undefined && rawRate !== null) {
      if (typeof rawRate !== 'number' || !Number.isFinite(rawRate) || rawRate < 0) {
        throw new BadRequestException('Geçerli bir kg birim fiyatı giriniz.');
      }
      data.ratePerKg = new Prisma.Decimal(rawRate.toFixed(4));
    }

    const route = await this.prisma.route.update({
      where: { id },
      data,
      include: ROUTE_INCLUDE,
    });

    return formatRoute(route);
  }

  async remove(id: string) {
    const existing = await this.prisma.route.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Güzergah tarifesi bulunamadı.');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.trip.updateMany({
        where: { routeId: id },
        data: { routeId: null },
      });
      return tx.route.delete({ where: { id } });
    });
  }

  private async ensureCustomerExists(customerId: string): Promise<void> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });

    if (!customer) {
      throw new NotFoundException('Müşteri bulunamadı.');
    }
  }
}
