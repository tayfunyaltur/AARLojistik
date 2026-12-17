import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CustomerPaymentDirection,
  CustomerPaymentMethod,
  ExpenseAutoSourceType,
  ExpenseCategory as PrismaExpenseCategory,
  ExpenseDocType as PrismaExpenseDocType,
  ExpensePaymentMethod,
  ExpensePaymentStatus,
  ExpenseType as PrismaExpenseType,
  Prisma,
  TripStatus as PrismaTripStatus,
  type PaymentStatusLabel,
} from '@aar/database';
import {
  VAT_RATES,
  WithholdMode,
  calculateFreightAndVat,
  type CreateTripDto,
  type TripQueryDto,
  type TripStatus as DomainTripStatus,
  type UpdateTripDto,
  type UpdateTripStatusDto,
} from '@aar/shared-domain';
import type { PrismaService } from '../../prisma/prisma.service';

export type TripStatusInput = PrismaTripStatus | DomainTripStatus;
export type WithholdModeInput = WithholdMode | Uppercase<WithholdMode>;

export type CreateTripInput = Omit<
  CreateTripDto,
  | 'vehicleId'
  | 'driverId'
  | 'origin'
  | 'destination'
  | 'vatRate'
  | 'withholdMode'
  | 'status'
  | 'driverBonus'
  | 'fuelAmount'
  | 'fuelCustomerId'
  | 'fuelInvoiced'
  | 'fuelDocNo'
> & {
  vehicleId?: string | null;
  driverId?: string | null;
  origin?: string;
  destination?: string;
  fromLocation?: string;
  toLocation?: string;
  loadDesc?: string | null;
  vatRate?: CreateTripDto['vatRate'];
  withholdMode?: WithholdModeInput;
  status?: TripStatusInput;
  driverBonus?: number | null;
  fuelAmount?: number | null;
  fuelCustomerId?: string | null;
  fuelInvoiced?: boolean;
  fuelDocNo?: string | null;
};

export type UpdateTripInput = Omit<
  UpdateTripDto,
  | 'withholdMode'
  | 'status'
  | 'driverBonus'
  | 'fuelAmount'
  | 'fuelCustomerId'
  | 'fuelInvoiced'
  | 'fuelDocNo'
> & {
  fromLocation?: string;
  toLocation?: string;
  loadDesc?: string | null;
  withholdMode?: WithholdModeInput;
  status?: TripStatusInput;
  driverBonus?: number | null;
  fuelAmount?: number | null;
  fuelCustomerId?: string | null;
  fuelInvoiced?: boolean;
  fuelDocNo?: string | null;
};

export type UpdateTripStatusInput = Omit<UpdateTripStatusDto, 'status'> & {
  status: TripStatusInput;
};

export type TripQueryInput = Omit<
  TripQueryDto,
  'status' | 'page' | 'limit'
> & {
  status?: TripStatusInput;
  isInvoiced?: boolean;
  page?: number;
  limit?: number;
};

const TRIP_INCLUDE = {
  customer: {
    select: { id: true, name: true },
  },
  fuelCustomer: {
    select: { id: true, name: true },
  },
  route: {
    select: { id: true, fromLocation: true, toLocation: true, ratePerKg: true },
  },
  vehicle: {
    select: { id: true, plate: true },
  },
  driver: {
    select: { id: true, name: true },
  },
  invoice: {
    select: {
      id: true,
      invoiceNo: true,
      invoiceDate: true,
      paymentStatusLabel: true,
    },
  },
} satisfies Prisma.TripInclude;

type TripWithRelations = Prisma.TripGetPayload<{
  include: typeof TRIP_INCLUDE;
}>;

export interface TripResponse {
  id: string;
  tripNo: string;
  tripDate: Date;
  fromLocation: string;
  toLocation: string;
  origin: string;
  destination: string;
  customerId: string;
  customerName: string;
  routeId: string | null;
  vehicleId: string | null;
  plateSnapshot: string | null;
  driverId: string | null;
  driverNameSnapshot: string | null;
  loadDesc: string | null;
  cargoDescription: string | null;
  weightKg: number | null;
  ratePerKg: number | null;
  freightAmount: number;
  vatRate: number;
  withholdMode: WithholdMode;
  status: PrismaTripStatus;
  driverBonus: number | null;
  fuelAmount: number | null;
  fuelCustomerId: string | null;
  fuelCustomer: { id: string; name: string } | null;
  fuelInvoiced: boolean;
  fuelDocNo: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  customer: { id: string; name: string };
  route: {
    id: string;
    fromLocation: string;
    toLocation: string;
    ratePerKg: number;
  } | null;
  vehicle: { id: string; plate: string } | null;
  driver: { id: string; name: string } | null;
  invoiceId: string | null;
  invoice: {
    id: string;
    invoiceNo: string;
    invoiceDate: Date;
    paymentStatusLabel: PaymentStatusLabel;
  } | null;
  baseAmount: number;
  vatAmount: number;
  grossTotal: number;
  withholdRate: number;
  withholdAmount: number;
  netCollectible: number;
  isInvoiced: boolean;
}

export interface PaginatedTripsResponse {
  items: TripResponse[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const FUEL_VAT_RATE = 20;

function roundMoney(value: Prisma.Decimal.Value): number {
  return new Prisma.Decimal(value)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
    .toNumber();
}

function parseOptionalNonNegativeAmount(
  value: number | null | undefined,
  errorMessage: string,
): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (!Number.isFinite(value) || value < 0) {
    throw new BadRequestException(errorMessage);
  }
  return roundMoney(value);
}

function normalizeOptionalText(value?: string | null): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function calculateInclusiveVat(
  grossAmount: Prisma.Decimal.Value,
  vatRate: number = FUEL_VAT_RATE,
): { baseAmount: number; vatAmount: number; grossAmount: number } {
  const gross = new Prisma.Decimal(grossAmount).toDecimalPlaces(
    2,
    Prisma.Decimal.ROUND_HALF_UP,
  );
  if (vatRate <= 0 || gross.lte(0)) {
    return {
      baseAmount: gross.toNumber(),
      vatAmount: 0,
      grossAmount: gross.toNumber(),
    };
  }

  const divisor = new Prisma.Decimal(100).plus(vatRate);
  const base = gross
    .mul(100)
    .div(divisor)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const vat = gross
    .minus(base)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  return {
    baseAmount: base.toNumber(),
    vatAmount: vat.toNumber(),
    grossAmount: gross.toNumber(),
  };
}

function toIstanbulDateOnly(date: Date): Date {
  // Preserve the Europe/Istanbul calendar day because tripDate at 00:00+03:00 falls on the previous UTC day.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  return new Date(Date.UTC(year, month - 1, day));
}

function parseTripDate(value: string): Date {
  const trimmed = value.trim();
  const parsed = DATE_ONLY_PATTERN.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000+03:00`)
    : new Date(trimmed);

  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException('Geçerli bir sefer tarihi giriniz.');
  }
  return parsed;
}

function parseFilterBoundary(value: string, boundary: 'start' | 'end'): Date {
  const trimmed = value.trim();
  const parsed = DATE_ONLY_PATTERN.test(trimmed)
    ? new Date(
        boundary === 'start'
          ? `${trimmed}T00:00:00.000+03:00`
          : `${trimmed}T23:59:59.999+03:00`,
      )
    : new Date(trimmed);

  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException('Geçerli bir tarih filtresi giriniz.');
  }
  return parsed;
}

function getIstanbulYear(date: Date): number {
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
  }).format(date);
  return Number.parseInt(formatted, 10);
}

function normalizeWithholdMode(value?: string | null): WithholdMode {
  const normalized = (value ?? WithholdMode.AUTO).trim().toLowerCase();
  if (
    normalized === WithholdMode.AUTO ||
    normalized === WithholdMode.APPLY ||
    normalized === WithholdMode.NONE
  ) {
    return normalized;
  }
  throw new BadRequestException('Geçersiz tevkifat modu.');
}

function assertValidVatRate(vatRate: number): void {
  if (!(VAT_RATES as readonly number[]).includes(vatRate)) {
    throw new BadRequestException('KDV oranı 0, 1, 10 veya 20 olmalıdır.');
  }
}

function mapTripStatusToPrisma(status?: TripStatusInput): PrismaTripStatus {
  if (!status) {
    return PrismaTripStatus.WAITING;
  }

  switch (status) {
    case 'WAITING':
    case 'PLANNED':
      return PrismaTripStatus.WAITING;
    case 'ON_ROAD':
    case 'IN_TRANSIT':
      return PrismaTripStatus.ON_ROAD;
    case 'COMPLETED':
      return PrismaTripStatus.COMPLETED;
    case 'CANCELLED':
      return PrismaTripStatus.CANCELLED;
    default:
      throw new BadRequestException('Geçersiz sefer durumu.');
  }
}

function enrichTrip(trip: TripWithRelations): TripResponse {
  const withholdMode = normalizeWithholdMode(trip.withholdMode);
  const calc = calculateFreightAndVat({
    freightAmount: trip.freightAmount.toString(),
    vatRate: trip.vatRate,
    withholdMode,
  });

  return {
    id: trip.id,
    tripNo: trip.tripNo,
    tripDate: trip.tripDate,
    fromLocation: trip.fromLocation,
    toLocation: trip.toLocation,
    origin: trip.fromLocation,
    destination: trip.toLocation,
    customerId: trip.customerId,
    customerName: trip.customer.name,
    routeId: trip.routeId,
    vehicleId: trip.vehicleId,
    plateSnapshot: trip.plateSnapshot,
    driverId: trip.driverId,
    driverNameSnapshot: trip.driverNameSnapshot,
    loadDesc: trip.loadDesc,
    cargoDescription: trip.loadDesc,
    weightKg: trip.weightKg !== null ? Number(trip.weightKg) : null,
    ratePerKg: trip.ratePerKg !== null ? Number(trip.ratePerKg) : null,
    freightAmount: Number(trip.freightAmount),
    vatRate: trip.vatRate,
    withholdMode,
    status: trip.status,
    driverBonus: trip.driverBonus != null ? Number(trip.driverBonus) : null,
    fuelAmount: trip.fuelAmount != null ? Number(trip.fuelAmount) : null,
    fuelCustomerId: trip.fuelCustomerId ?? null,
    fuelCustomer: trip.fuelCustomer ?? null,
    fuelInvoiced: trip.fuelInvoiced ?? true,
    fuelDocNo: trip.fuelDocNo ?? null,
    createdById: trip.createdById,
    createdAt: trip.createdAt,
    updatedAt: trip.updatedAt,
    customer: trip.customer,
    route: trip.route
      ? {
          id: trip.route.id,
          fromLocation: trip.route.fromLocation,
          toLocation: trip.route.toLocation,
          ratePerKg: Number(trip.route.ratePerKg),
        }
      : null,
    vehicle: trip.vehicle,
    driver: trip.driver,
    invoiceId: trip.invoice?.id ?? null,
    invoice: trip.invoice,
    baseAmount: calc.baseAmount,
    vatAmount: calc.vatAmount,
    grossTotal: calc.grossTotal,
    withholdRate: calc.withholdRate,
    withholdAmount: calc.withholdAmount,
    netCollectible: calc.netCollectible,
    isInvoiced: trip.invoice !== null,
  };
}

export class TripsService {
  private readonly prisma: PrismaService;

  constructor(prisma: PrismaService) {
    this.prisma = prisma;
  }

  async create(
    dto: CreateTripInput,
    createdById?: string,
  ): Promise<TripResponse> {
    const tripDate = parseTripDate(dto.tripDate);
    const vatRate = dto.vatRate ?? 20;
    assertValidVatRate(vatRate);

    const withholdMode = normalizeWithholdMode(dto.withholdMode);
    const status = mapTripStatusToPrisma(dto.status);
    const year = getIstanbulYear(tripDate);
    const driverBonus = parseOptionalNonNegativeAmount(
      dto.driverBonus,
      'Şoför primi negatif olamaz.',
    );
    const fuelAmount = parseOptionalNonNegativeAmount(
      dto.fuelAmount,
      'Yakıt tutarı negatif olamaz.',
    );
    const fuelCustomerId = normalizeOptionalText(dto.fuelCustomerId);
    const fuelInvoiced = dto.fuelInvoiced ?? true;
    const fuelDocNo = normalizeOptionalText(dto.fuelDocNo);

    const created = await this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({
        where: { id: dto.customerId },
        select: { id: true },
      });
      if (!customer) {
        throw new NotFoundException('Müşteri bulunamadı.');
      }

      if (fuelCustomerId && fuelCustomerId !== dto.customerId) {
        const fuelCustomer = await tx.customer.findUnique({
          where: { id: fuelCustomerId },
          select: { id: true },
        });
        if (!fuelCustomer) {
          throw new BadRequestException('Yakıt cari müşterisi bulunamadı.');
        }
      }

      let route: {
        id: string;
        customerId: string;
        fromLocation: string;
        toLocation: string;
        ratePerKg: Prisma.Decimal;
      } | null = null;

      if (dto.routeId) {
        route = await tx.route.findUnique({
          where: { id: dto.routeId },
          select: {
            id: true,
            customerId: true,
            fromLocation: true,
            toLocation: true,
            ratePerKg: true,
          },
        });
        if (!route) {
          throw new NotFoundException('Güzergah bulunamadı.');
        }
        if (route.customerId !== dto.customerId) {
          throw new BadRequestException(
            'Seçilen güzergah bu müşteriye ait değil.',
          );
        }
      }

      let plateSnapshot: string | null = null;
      if (dto.vehicleId) {
        const vehicle = await tx.vehicle.findUnique({
          where: { id: dto.vehicleId },
          select: { id: true, plate: true },
        });
        if (!vehicle) {
          throw new NotFoundException('Araç bulunamadı.');
        }
        plateSnapshot = vehicle.plate;
      }

      let driverNameSnapshot: string | null = null;
      if (dto.driverId) {
        const driver = await tx.driver.findUnique({
          where: { id: dto.driverId },
          select: { id: true, name: true },
        });
        if (!driver) {
          throw new NotFoundException('Sürücü bulunamadı.');
        }
        driverNameSnapshot = driver.name;
      }

      const fromLocation = (
        dto.fromLocation ??
        dto.origin ??
        route?.fromLocation ??
        ''
      ).trim();
      const toLocation = (
        dto.toLocation ??
        dto.destination ??
        route?.toLocation ??
        ''
      ).trim();

      if (!fromLocation || !toLocation) {
        throw new BadRequestException('Çıkış ve varış noktaları zorunludur.');
      }

      const effectiveRatePerKg =
        dto.ratePerKg !== undefined
          ? dto.ratePerKg
          : route !== null
            ? Number(route.ratePerKg)
            : null;

      const calc = calculateFreightAndVat({
        weightKg: dto.weightKg ?? null,
        ratePerKg: effectiveRatePerKg,
        freightAmount: dto.freightAmount ?? null,
        vatRate,
        withholdMode,
      });

      const tripNo = await this.allocateTripNo(tx, year);

      const trip = await tx.trip.create({
        data: {
          tripNo,
          tripDate,
          fromLocation,
          toLocation,
          customerId: dto.customerId,
          routeId: dto.routeId ?? null,
          vehicleId: dto.vehicleId ?? null,
          plateSnapshot,
          driverId: dto.driverId ?? null,
          driverNameSnapshot,
          loadDesc:
            dto.loadDesc !== undefined
              ? dto.loadDesc
              : dto.cargoDescription !== undefined
                ? dto.cargoDescription
                : (dto.notes ?? null),
          weightKg: dto.weightKg ?? null,
          ratePerKg: effectiveRatePerKg,
          freightAmount: calc.baseAmount,
          vatRate,
          withholdMode,
          status,
          driverBonus,
          fuelAmount,
          fuelCustomerId,
          fuelInvoiced,
          fuelDocNo,
          createdById: createdById ?? null,
        },
        include: TRIP_INCLUDE,
      });

      await this.syncTripAutoRecords(tx, trip, createdById ?? null);
      return trip;
    });

    return enrichTrip(created);
  }

  async findAll(query: TripQueryInput = {}): Promise<PaginatedTripsResponse> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const where: Prisma.TripWhereInput = {};

    if (query.customerId) {
      where.customerId = query.customerId;
    }

    if (query.vehicleId) {
      where.vehicleId = query.vehicleId;
    }

    if (query.driverId) {
      where.driverId = query.driverId;
    }

    if (query.status) {
      where.status = mapTripStatusToPrisma(query.status);
    }

    const invoicedFilter =
      query.isInvoiced !== undefined ? query.isInvoiced : query.invoiced;
    if (invoicedFilter === true) {
      where.invoice = { isNot: null };
    } else if (invoicedFilter === false) {
      where.invoice = { is: null };
    }

    if (query.dateFrom || query.dateTo) {
      where.tripDate = {
        ...(query.dateFrom
          ? { gte: parseFilterBoundary(query.dateFrom, 'start') }
          : {}),
        ...(query.dateTo
          ? { lte: parseFilterBoundary(query.dateTo, 'end') }
          : {}),
      };
    }

    const search = query.search?.trim();
    if (search) {
      where.OR = [
        { tripNo: { contains: search, mode: 'insensitive' } },
        { fromLocation: { contains: search, mode: 'insensitive' } },
        { toLocation: { contains: search, mode: 'insensitive' } },
        { plateSnapshot: { contains: search, mode: 'insensitive' } },
        { driverNameSnapshot: { contains: search, mode: 'insensitive' } },
        { loadDesc: { contains: search, mode: 'insensitive' } },
        { customer: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [rows, total] = await Promise.all([
      this.prisma.trip.findMany({
        where,
        include: TRIP_INCLUDE,
        orderBy: [{ tripDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.trip.count({ where }),
    ]);

    return {
      items: rows.map(enrichTrip),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: string): Promise<TripResponse> {
    const trip = await this.prisma.trip.findUnique({
      where: { id },
      include: TRIP_INCLUDE,
    });

    if (!trip) {
      throw new NotFoundException('Sefer bulunamadı.');
    }

    return enrichTrip(trip);
  }

  async update(
    id: string,
    dto: UpdateTripInput,
    actorId?: string,
  ): Promise<TripResponse> {
    const nextDriverBonus =
      dto.driverBonus !== undefined
        ? parseOptionalNonNegativeAmount(
            dto.driverBonus,
            'Şoför primi negatif olamaz.',
          )
        : undefined;
    const nextFuelAmount =
      dto.fuelAmount !== undefined
        ? parseOptionalNonNegativeAmount(
            dto.fuelAmount,
            'Yakıt tutarı negatif olamaz.',
          )
        : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.trip.findUnique({
        where: { id },
        include: {
          invoice: { select: { id: true } },
        },
      });

      if (!existing) {
        throw new NotFoundException('Sefer bulunamadı.');
      }

      const nextCustomerId = dto.customerId ?? existing.customerId;
      const nextVatRate = dto.vatRate ?? existing.vatRate;
      assertValidVatRate(nextVatRate);

      const existingWithholdMode = normalizeWithholdMode(existing.withholdMode);
      const nextWithholdMode =
        dto.withholdMode !== undefined
          ? normalizeWithholdMode(dto.withholdMode)
          : existingWithholdMode;

      const nextStatus =
        dto.status !== undefined
          ? mapTripStatusToPrisma(dto.status)
          : existing.status;

      const nextWeightKg =
        dto.weightKg !== undefined
          ? dto.weightKg
          : existing.weightKg !== null
            ? Number(existing.weightKg)
            : null;
      const nextRatePerKg =
        dto.ratePerKg !== undefined
          ? dto.ratePerKg
          : existing.ratePerKg !== null
            ? Number(existing.ratePerKg)
            : null;

      let nextFreightAmount = Number(existing.freightAmount);
      if (dto.freightAmount !== undefined && dto.freightAmount !== null) {
        nextFreightAmount = calculateFreightAndVat({
          freightAmount: dto.freightAmount,
          vatRate: nextVatRate,
          withholdMode: nextWithholdMode,
        }).baseAmount;
      } else if (
        dto.freightAmount === null ||
        dto.weightKg !== undefined ||
        dto.ratePerKg !== undefined
      ) {
        if (nextWeightKg !== null && nextRatePerKg !== null) {
          nextFreightAmount = calculateFreightAndVat({
            weightKg: nextWeightKg,
            ratePerKg: nextRatePerKg,
            vatRate: nextVatRate,
            withholdMode: nextWithholdMode,
          }).baseAmount;
        }
      }

      const nextTripDate =
        dto.tripDate !== undefined ? parseTripDate(dto.tripDate) : undefined;
      const tripDateChanged =
        nextTripDate !== undefined &&
        toIstanbulDateOnly(nextTripDate).getTime() !==
          toIstanbulDateOnly(existing.tripDate).getTime();

      const requestedFromLocation = dto.fromLocation ?? dto.origin;
      const trimmedFromLocation =
        requestedFromLocation !== undefined
          ? requestedFromLocation.trim()
          : undefined;

      const requestedToLocation = dto.toLocation ?? dto.destination;
      const trimmedToLocation =
        requestedToLocation !== undefined
          ? requestedToLocation.trim()
          : undefined;

      const isInvoiced = existing.invoiceId != null || existing.invoice !== null;
      if (isInvoiced) {
        const existingWeightKg =
          existing.weightKg !== null ? Number(existing.weightKg) : null;
        const existingRatePerKg =
          existing.ratePerKg !== null ? Number(existing.ratePerKg) : null;

        const modifiesLockedField =
          (dto.customerId !== undefined &&
            dto.customerId !== existing.customerId) ||
          nextFreightAmount !== Number(existing.freightAmount) ||
          (dto.weightKg !== undefined && nextWeightKg !== existingWeightKg) ||
          (dto.ratePerKg !== undefined && nextRatePerKg !== existingRatePerKg) ||
          (dto.vatRate !== undefined && dto.vatRate !== existing.vatRate) ||
          (dto.withholdMode !== undefined &&
            nextWithholdMode !== existingWithholdMode) ||
          (trimmedFromLocation !== undefined &&
            trimmedFromLocation !== existing.fromLocation) ||
          (trimmedToLocation !== undefined &&
            trimmedToLocation !== existing.toLocation) ||
          (dto.routeId !== undefined && dto.routeId !== existing.routeId) ||
          tripDateChanged ||
          (dto.status !== undefined && nextStatus !== existing.status);

        if (modifiesLockedField) {
          throw new BadRequestException(
            'Faturalanmış seferde müşteri, tarih, güzergah, ağırlık, birim fiyat, navlun tutarı, KDV oranı, tevkifat modu veya durum değiştirilemez.',
          );
        }
      }

      const data: Prisma.TripUncheckedUpdateInput = {};

      if (nextTripDate !== undefined && !isInvoiced) {
        data.tripDate = nextTripDate;
      }

      if (dto.customerId !== undefined && dto.customerId !== existing.customerId) {
        const customer = await tx.customer.findUnique({
          where: { id: dto.customerId },
          select: { id: true },
        });
        if (!customer) {
          throw new NotFoundException('Müşteri bulunamadı.');
        }
        data.customerId = dto.customerId;
      }

      if (dto.routeId !== undefined && dto.routeId !== existing.routeId) {
        if (dto.routeId === null) {
          data.routeId = null;
        } else {
          const route = await tx.route.findUnique({
            where: { id: dto.routeId },
            select: { id: true, customerId: true },
          });
          if (!route) {
            throw new NotFoundException('Güzergah bulunamadı.');
          }
          if (route.customerId !== nextCustomerId) {
            throw new BadRequestException(
              'Seçilen güzergah bu müşteriye ait değil.',
            );
          }
          data.routeId = dto.routeId;
        }
      } else if (
        dto.customerId !== undefined &&
        dto.customerId !== existing.customerId &&
        existing.routeId !== null
      ) {
        // Clear stale route reference when switching to a different customer.
        data.routeId = null;
      }

      if (dto.vehicleId !== undefined) {
        if (dto.vehicleId === null) {
          data.vehicleId = null;
          data.plateSnapshot = null;
        } else if (dto.vehicleId !== existing.vehicleId) {
          const vehicle = await tx.vehicle.findUnique({
            where: { id: dto.vehicleId },
            select: { id: true, plate: true },
          });
          if (!vehicle) {
            throw new NotFoundException('Araç bulunamadı.');
          }
          data.vehicleId = dto.vehicleId;
          data.plateSnapshot = vehicle.plate;
        }
      }

      if (dto.driverId !== undefined) {
        if (dto.driverId === null) {
          data.driverId = null;
          data.driverNameSnapshot = null;
        } else if (dto.driverId !== existing.driverId) {
          const driver = await tx.driver.findUnique({
            where: { id: dto.driverId },
            select: { id: true, name: true },
          });
          if (!driver) {
            throw new NotFoundException('Sürücü bulunamadı.');
          }
          data.driverId = dto.driverId;
          data.driverNameSnapshot = driver.name;
        }
      }

      if (trimmedFromLocation !== undefined && !isInvoiced) {
        if (!trimmedFromLocation) {
          throw new BadRequestException('Çıkış noktası boş olamaz.');
        }
        data.fromLocation = trimmedFromLocation;
      }

      if (trimmedToLocation !== undefined && !isInvoiced) {
        if (!trimmedToLocation) {
          throw new BadRequestException('Varış noktası boş olamaz.');
        }
        data.toLocation = trimmedToLocation;
      }

      if (dto.loadDesc !== undefined) {
        data.loadDesc = dto.loadDesc;
      } else if (dto.cargoDescription !== undefined) {
        data.loadDesc = dto.cargoDescription;
      } else if (dto.notes !== undefined) {
        data.loadDesc = dto.notes;
      }

      if (dto.weightKg !== undefined) {
        data.weightKg = dto.weightKg;
      }

      if (dto.ratePerKg !== undefined) {
        data.ratePerKg = dto.ratePerKg;
      }

      if (nextFreightAmount !== Number(existing.freightAmount)) {
        data.freightAmount = nextFreightAmount;
      }

      if (dto.vatRate !== undefined) {
        data.vatRate = nextVatRate;
      }

      if (dto.withholdMode !== undefined) {
        data.withholdMode = nextWithholdMode;
      }

      if (dto.status !== undefined) {
        data.status = nextStatus;
      }

      if (nextDriverBonus !== undefined) {
        data.driverBonus = nextDriverBonus;
      }

      if (nextFuelAmount !== undefined) {
        data.fuelAmount = nextFuelAmount;
      }

      if (dto.fuelCustomerId !== undefined) {
        const normalizedFuelCustomerId = normalizeOptionalText(
          dto.fuelCustomerId,
        );
        if (normalizedFuelCustomerId === null) {
          data.fuelCustomerId = null;
        } else {
          const fuelCustomer = await tx.customer.findUnique({
            where: { id: normalizedFuelCustomerId },
            select: { id: true },
          });
          if (!fuelCustomer) {
            throw new BadRequestException('Yakıt cari müşterisi bulunamadı.');
          }
          data.fuelCustomerId = normalizedFuelCustomerId;
        }
      }

      if (dto.fuelInvoiced !== undefined) {
        data.fuelInvoiced = dto.fuelInvoiced;
      }

      if (dto.fuelDocNo !== undefined) {
        data.fuelDocNo = normalizeOptionalText(dto.fuelDocNo);
      }

      const trip = await tx.trip.update({
        where: { id },
        data,
        include: TRIP_INCLUDE,
      });

      await this.syncTripAutoRecords(tx, trip, actorId ?? trip.createdById ?? null);
      return trip;
    });

    return enrichTrip(updated);
  }

  async updateStatus(
    id: string,
    dto: UpdateTripStatusInput,
    actorId?: string,
  ): Promise<TripResponse> {
    return this.update(id, { status: dto.status }, actorId);
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.trip.findUnique({
        where: { id },
        select: { id: true },
      });

      if (!existing) {
        throw new NotFoundException('Sefer bulunamadı.');
      }

      await tx.customerPayment?.deleteMany({ where: { tripId: id } });
      await tx.expense.deleteMany({ where: { tripId: id } });
      await tx.trip.delete({ where: { id } });

      return { deleted: true, id };
    });
  }

  private async syncTripAutoRecords(
    tx: Prisma.TransactionClient,
    trip: TripWithRelations,
    actorId: string | null,
  ): Promise<void> {
    if (trip.status === PrismaTripStatus.CANCELLED) {
      await tx.customerPayment?.deleteMany({
        where: { tripId: trip.id },
      });
      await tx.expense.deleteMany({
        where: {
          tripId: trip.id,
          autoSourceType: {
            in: [
              ExpenseAutoSourceType.TRIP_DRIVER_BONUS,
              ExpenseAutoSourceType.TRIP_FUEL,
            ],
          },
        },
      });
      return;
    }

    const recordDate = toIstanbulDateOnly(trip.tripDate);
    const effectiveActorId = actorId ?? trip.createdById ?? null;

    const driverBonusDecimal =
      trip.driverBonus != null
        ? new Prisma.Decimal(trip.driverBonus).toDecimalPlaces(
            2,
            Prisma.Decimal.ROUND_HALF_UP,
          )
        : null;

    if (driverBonusDecimal !== null && driverBonusDecimal.gt(0)) {
      const driverBonusAmount = driverBonusDecimal.toNumber();
      const description = `${trip.tripNo} nolu sefer şoför primi / yol ücreti`;

      await tx.expense.upsert({
        where: {
          tripId_autoSourceType: {
            tripId: trip.id,
            autoSourceType: ExpenseAutoSourceType.TRIP_DRIVER_BONUS,
          },
        },
        update: {
          expenseDate: recordDate,
          type: PrismaExpenseType.EXPENSE,
          category: PrismaExpenseCategory.SOFOR_GIDERI,
          docType: PrismaExpenseDocType.UNINVOICED,
          vatAmount: 0,
          amount: driverBonusAmount,
          paymentStatus: ExpensePaymentStatus.ODENDI,
          paidAt: recordDate,
          cariId: null,
          vehicleId: trip.vehicleId,
          plateRef: trip.plateSnapshot,
          description,
        },
        create: {
          expenseDate: recordDate,
          type: PrismaExpenseType.EXPENSE,
          category: PrismaExpenseCategory.SOFOR_GIDERI,
          docType: PrismaExpenseDocType.UNINVOICED,
          vatAmount: 0,
          amount: driverBonusAmount,
          paymentStatus: ExpensePaymentStatus.ODENDI,
          paidAt: recordDate,
          cariId: null,
          vehicleId: trip.vehicleId,
          plateRef: trip.plateSnapshot,
          tripId: trip.id,
          autoSourceType: ExpenseAutoSourceType.TRIP_DRIVER_BONUS,
          description,
          createdById: effectiveActorId,
        },
      });
    } else {
      await tx.expense.deleteMany({
        where: {
          tripId: trip.id,
          autoSourceType: ExpenseAutoSourceType.TRIP_DRIVER_BONUS,
        },
      });
    }

    const fuelAmountDecimal =
      trip.fuelAmount != null
        ? new Prisma.Decimal(trip.fuelAmount).toDecimalPlaces(
            2,
            Prisma.Decimal.ROUND_HALF_UP,
          )
        : null;

    if (fuelAmountDecimal !== null && fuelAmountDecimal.gt(0)) {
      const fuelTotalAmount = fuelAmountDecimal.toNumber();
      const isFuelInvoiced = trip.fuelInvoiced ?? true;
      const fuelDocType = isFuelInvoiced
        ? PrismaExpenseDocType.INVOICED
        : PrismaExpenseDocType.UNINVOICED;
      const fuelVatAmount = isFuelInvoiced
        ? calculateInclusiveVat(fuelAmountDecimal, FUEL_VAT_RATE).vatAmount
        : 0;
      const fuelDocNo = normalizeOptionalText(trip.fuelDocNo);
      const fuelDescription = `${trip.tripNo} nolu sefer yakıt gideri`;
      const fuelPaymentMethod = trip.fuelCustomerId
        ? ExpensePaymentMethod.CARI_MAHSUP
        : null;

      // Keep cariId null so the supplier expense ledger does not double-deduct alongside FUEL_OFFSET CustomerPayment.
      const fuelExpense = await tx.expense.upsert({
        where: {
          tripId_autoSourceType: {
            tripId: trip.id,
            autoSourceType: ExpenseAutoSourceType.TRIP_FUEL,
          },
        },
        update: {
          expenseDate: recordDate,
          type: PrismaExpenseType.EXPENSE,
          category: PrismaExpenseCategory.YAKIT,
          docType: fuelDocType,
          vatAmount: fuelVatAmount,
          amount: fuelTotalAmount,
          paymentStatus: ExpensePaymentStatus.ODENDI,
          paymentMethod: fuelPaymentMethod,
          paidAt: recordDate,
          cariId: null,
          vehicleId: trip.vehicleId,
          plateRef: trip.plateSnapshot,
          firmName: trip.fuelCustomer?.name ?? null,
          invoiceNo: fuelDocNo,
          description: fuelDescription,
        },
        create: {
          expenseDate: recordDate,
          type: PrismaExpenseType.EXPENSE,
          category: PrismaExpenseCategory.YAKIT,
          docType: fuelDocType,
          vatAmount: fuelVatAmount,
          amount: fuelTotalAmount,
          paymentStatus: ExpensePaymentStatus.ODENDI,
          paymentMethod: fuelPaymentMethod,
          paidAt: recordDate,
          cariId: null,
          vehicleId: trip.vehicleId,
          plateRef: trip.plateSnapshot,
          tripId: trip.id,
          autoSourceType: ExpenseAutoSourceType.TRIP_FUEL,
          firmName: trip.fuelCustomer?.name ?? null,
          invoiceNo: fuelDocNo,
          description: fuelDescription,
          createdById: effectiveActorId,
        },
      });

      if (trip.fuelCustomerId) {
        const paymentNote = `${trip.tripNo} nolu sefer yakıt mahsubu${fuelDocNo ? ` (${fuelDocNo})` : ''}`;

        await tx.customerPayment.upsert({
          where: { tripId: trip.id },
          update: {
            customerId: trip.fuelCustomerId,
            paymentDate: recordDate,
            amount: fuelTotalAmount,
            direction: CustomerPaymentDirection.INCOMING,
            paymentMethod: CustomerPaymentMethod.FUEL_OFFSET,
            linkedExpenseId: fuelExpense.id,
            note: paymentNote,
          },
          create: {
            customerId: trip.fuelCustomerId,
            paymentDate: recordDate,
            amount: fuelTotalAmount,
            direction: CustomerPaymentDirection.INCOMING,
            paymentMethod: CustomerPaymentMethod.FUEL_OFFSET,
            tripId: trip.id,
            linkedExpenseId: fuelExpense.id,
            note: paymentNote,
            createdById: effectiveActorId,
          },
        });
      } else {
        await tx.customerPayment?.deleteMany({
          where: { tripId: trip.id },
        });
      }
    } else {
      await tx.customerPayment?.deleteMany({
        where: { tripId: trip.id },
      });
      await tx.expense.deleteMany({
        where: {
          tripId: trip.id,
          autoSourceType: ExpenseAutoSourceType.TRIP_FUEL,
        },
      });
    }
  }

  private async allocateTripNo(
    tx: Prisma.TransactionClient,
    year: number,
  ): Promise<string> {
    // Seed the year row safely before locking so concurrent first-of-year creates serialize cleanly.
    await tx.$executeRaw`
      INSERT INTO "trip_sequences" ("year", "last_seq")
      VALUES (${year}, 0)
      ON CONFLICT ("year") DO NOTHING
    `;

    const lockedRows = await tx.$queryRaw<
      Array<{ year: number; last_seq: number }>
    >`
      SELECT "year", "last_seq"
      FROM "trip_sequences"
      WHERE "year" = ${year}
      FOR UPDATE
    `;

    const currentSeq = lockedRows[0]?.last_seq ?? 0;
    const nextSeq = currentSeq + 1;

    await tx.tripSequence.update({
      where: { year },
      data: { lastSeq: nextSeq },
    });

    return `NK-${year}-${String(nextSeq).padStart(6, '0')}`;
  }
}

Injectable()(TripsService);
if (typeof require === 'function') {
  const prismaModule: { PrismaService?: unknown } = require('../../prisma/prisma.service');
  if (prismaModule.PrismaService) {
    Inject(prismaModule.PrismaService)(TripsService, undefined, 0);
  }
}
