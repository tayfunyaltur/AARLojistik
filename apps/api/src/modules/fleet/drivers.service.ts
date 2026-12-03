import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@aar/database';
import type { Driver, DriverSalaryHistory } from '@aar/database';
import {
  norm,
  type CreateDriverDto,
  type DriverQueryDto,
  type UpdateDriverDto,
} from '@aar/shared-domain';
import { PrismaService } from '../../prisma/prisma.service';

const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface CreateDriverInput extends Partial<CreateDriverDto> {
  name?: string;
  startDate?: Date | string;
  currentSalary?: number;
  payDay?: number;
  firstAutoPeriod?: string | null;
  endDate?: Date | string | null;
  effectiveFrom?: Date | string;
}

export interface UpdateDriverInput extends Partial<UpdateDriverDto> {
  name?: string;
  startDate?: Date | string;
  currentSalary?: number;
  payDay?: number;
  firstAutoPeriod?: string | null;
  endDate?: Date | string | null;
  effectiveFrom?: Date | string;
}

export interface DriverListQuery extends Partial<DriverQueryDto> {
  activeOnly?: boolean;
}

export interface AddSalaryHistoryDto {
  effectiveFrom: Date | string;
  salary: number;
}

type RawDriverWithRelations = Prisma.DriverGetPayload<{
  include: {
    currentVehicle: {
      select: {
        id: true;
        plate: true;
        plateKey: true;
      };
    };
  };
}>;

export type DriverWithRelations = Omit<
  RawDriverWithRelations,
  'currentSalary'
> & {
  currentSalary: number | Prisma.Decimal;
  fullName?: string;
  monthlySalary?: number;
};

type RawDriverDetail = Prisma.DriverGetPayload<{
  include: {
    currentVehicle: {
      select: {
        id: true;
        plate: true;
        plateKey: true;
      };
    };
    salaryHistory: true;
  };
}>;

export type DriverDetail = Omit<RawDriverDetail, 'currentSalary'> & {
  currentSalary: number | Prisma.Decimal;
  fullName?: string;
  monthlySalary?: number;
};

function serializeDriver<
  T extends { name: string; currentSalary: Prisma.Decimal | number },
>(
  driver: T,
): Omit<T, 'currentSalary'> & {
  currentSalary: number;
  fullName: string;
  monthlySalary: number;
} {
  const salary = Number(driver.currentSalary);
  return {
    ...driver,
    currentSalary: salary,
    fullName: driver.name,
    monthlySalary: salary,
  };
}

function toUtcDateOnly(value: Date | string, fieldLabel: string): Date {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`${fieldLabel} geçerli bir tarih olmalıdır.`);
  }
  return new Date(
    Date.UTC(
      parsed.getUTCFullYear(),
      parsed.getUTCMonth(),
      parsed.getUTCDate(),
    ),
  );
}

function todayUtcDateOnly(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

function assertValidPayDay(payDay: number): void {
  if (!Number.isInteger(payDay) || payDay < 1 || payDay > 31) {
    throw new BadRequestException(
      'Ödeme günü 1 ile 31 arasında bir tam sayı olmalıdır.',
    );
  }
}

function assertValidSalary(salary: number): void {
  if (typeof salary !== 'number' || !Number.isFinite(salary) || salary < 0) {
    throw new BadRequestException(
      'Maaş tutarı 0 veya daha büyük geçerli bir sayı olmalıdır.',
    );
  }
}

function assertValidDateRange(startDate: Date, endDate: Date | null): void {
  if (endDate !== null && endDate.getTime() < startDate.getTime()) {
    throw new BadRequestException(
      'İşten çıkış tarihi, işe giriş tarihinden önce olamaz.',
    );
  }
}

function assertValidAutoPeriod(period: string | null | undefined): void {
  if (period !== undefined && period !== null && !PERIOD_PATTERN.test(period)) {
    throw new BadRequestException(
      'İlk otomatik dönem YYYY-AA formatında olmalıdır.',
    );
  }
}

@Injectable()
export class DriversService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: DriverListQuery = {}): Promise<DriverWithRelations[]> {
    const where: Prisma.DriverWhereInput = {};
    const search = query.search?.trim();

    if (search) {
      const normalizedSearch = norm(search);
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { normalizedName: { contains: normalizedSearch } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }

    const activeFilter =
      query.activeOnly !== undefined ? query.activeOnly : query.isActive;
    if (activeFilter === true) {
      where.endDate = null;
    } else if (activeFilter === false) {
      where.endDate = { not: null };
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 200;

    const drivers = await this.prisma.driver.findMany({
      where,
      include: {
        currentVehicle: {
          select: {
            id: true,
            plate: true,
            plateKey: true,
          },
        },
      },
      orderBy: { name: 'asc' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return drivers.map(serializeDriver);
  }

  async findOne(id: string): Promise<DriverDetail> {
    const driver = await this.prisma.driver.findUnique({
      where: { id },
      include: {
        currentVehicle: {
          select: {
            id: true,
            plate: true,
            plateKey: true,
          },
        },
        salaryHistory: {
          orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
        },
      },
    });

    if (!driver) {
      throw new NotFoundException('Sürücü bulunamadı.');
    }

    return serializeDriver(driver);
  }

  async create(dto: CreateDriverInput): Promise<DriverDetail> {
    const rawName = (dto.name ?? dto.fullName ?? '').trim();
    if (rawName.length === 0) {
      throw new BadRequestException('Sürücü adı zorunludur.');
    }

    const normalizedName = norm(rawName);
    const startDate =
      dto.startDate !== undefined
        ? toUtcDateOnly(dto.startDate, 'İşe giriş tarihi')
        : todayUtcDateOnly();
    const endDate =
      dto.endDate !== undefined && dto.endDate !== null
        ? toUtcDateOnly(dto.endDate, 'İşten çıkış tarihi')
        : null;
    const currentSalary = dto.currentSalary ?? dto.monthlySalary ?? 0;
    const payDay = dto.payDay ?? 1;

    assertValidPayDay(payDay);
    assertValidSalary(currentSalary);
    assertValidDateRange(startDate, endDate);
    assertValidAutoPeriod(dto.firstAutoPeriod);

    const existing = await this.prisma.driver.findUnique({
      where: { normalizedName },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('Bu isimde bir sürücü zaten kayıtlı.');
    }

    const salaryDecimal = new Prisma.Decimal(currentSalary);
    const effectiveFrom =
      dto.effectiveFrom !== undefined
        ? toUtcDateOnly(dto.effectiveFrom, 'Geçerlilik tarihi')
        : startDate;

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.driver.create({
        data: {
          name: rawName,
          normalizedName,
          phone: dto.phone?.trim() || null,
          licenseClass: dto.licenseClass?.trim() || null,
          startDate,
          currentSalary: salaryDecimal,
          payDay,
          firstAutoPeriod: dto.firstAutoPeriod ?? null,
          endDate,
        },
      });

      if (currentSalary > 0) {
        await tx.driverSalaryHistory.create({
          data: {
            driverId: created.id,
            effectiveFrom,
            salary: salaryDecimal,
          },
        });
      }

      const driver = await tx.driver.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          currentVehicle: {
            select: {
              id: true,
              plate: true,
              plateKey: true,
            },
          },
          salaryHistory: {
            orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
          },
        },
      });

      return serializeDriver(driver);
    });
  }

  async update(id: string, dto: UpdateDriverInput): Promise<DriverDetail> {
    const existing = await this.prisma.driver.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException('Sürücü bulunamadı.');
    }

    const updateData: Prisma.DriverUpdateInput = {};

    const incomingName = dto.name ?? dto.fullName;
    if (incomingName !== undefined) {
      const trimmedName = incomingName.trim();
      if (trimmedName.length === 0) {
        throw new BadRequestException('Sürücü adı boş olamaz.');
      }
      const normalizedName = norm(trimmedName);
      if (normalizedName !== existing.normalizedName) {
        const duplicate = await this.prisma.driver.findUnique({
          where: { normalizedName },
          select: { id: true },
        });
        if (duplicate && duplicate.id !== id) {
          throw new ConflictException('Bu isimde bir sürücü zaten kayıtlı.');
        }
      }
      updateData.name = trimmedName;
      updateData.normalizedName = normalizedName;
    }

    if (dto.phone !== undefined) {
      updateData.phone = dto.phone?.trim() || null;
    }

    if (dto.licenseClass !== undefined) {
      updateData.licenseClass = dto.licenseClass?.trim() || null;
    }

    if (dto.payDay !== undefined) {
      assertValidPayDay(dto.payDay);
      updateData.payDay = dto.payDay;
    }

    if (dto.firstAutoPeriod !== undefined) {
      assertValidAutoPeriod(dto.firstAutoPeriod);
      updateData.firstAutoPeriod = dto.firstAutoPeriod;
    }

    const nextStartDate =
      dto.startDate !== undefined
        ? toUtcDateOnly(dto.startDate, 'İşe giriş tarihi')
        : existing.startDate;
    const nextEndDate =
      dto.endDate !== undefined
        ? dto.endDate === null
          ? null
          : toUtcDateOnly(dto.endDate, 'İşten çıkış tarihi')
        : existing.endDate;

    assertValidDateRange(nextStartDate, nextEndDate);

    if (dto.startDate !== undefined) {
      updateData.startDate = nextStartDate;
    }
    if (dto.endDate !== undefined) {
      updateData.endDate = nextEndDate;
    }

    const incomingSalary = dto.currentSalary ?? dto.monthlySalary;
    let nextSalaryDecimal: Prisma.Decimal | null = null;
    let salaryChanged = false;

    if (incomingSalary !== undefined) {
      assertValidSalary(incomingSalary);
      nextSalaryDecimal = new Prisma.Decimal(incomingSalary);
      salaryChanged = !nextSalaryDecimal.equals(existing.currentSalary);
      updateData.currentSalary = nextSalaryDecimal;
    }

    const effectiveFrom =
      dto.effectiveFrom !== undefined
        ? toUtcDateOnly(dto.effectiveFrom, 'Geçerlilik tarihi')
        : todayUtcDateOnly();

    return this.prisma.$transaction(async (tx) => {
      await tx.driver.update({
        where: { id },
        data: updateData,
      });

      if (salaryChanged && nextSalaryDecimal !== null) {
        await tx.driverSalaryHistory.upsert({
          where: {
            driverId_effectiveFrom: {
              driverId: id,
              effectiveFrom,
            },
          },
          update: {
            salary: nextSalaryDecimal,
          },
          create: {
            driverId: id,
            effectiveFrom,
            salary: nextSalaryDecimal,
          },
        });
      }

      const driver = await tx.driver.findUniqueOrThrow({
        where: { id },
        include: {
          currentVehicle: {
            select: {
              id: true,
              plate: true,
              plateKey: true,
            },
          },
          salaryHistory: {
            orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
          },
        },
      });

      return serializeDriver(driver);
    });
  }

  async remove(id: string): Promise<Driver> {
    const existing = await this.prisma.driver.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Sürücü bulunamadı.');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.vehicle.updateMany({
        where: { currentDriverId: id },
        data: { currentDriverId: null },
      });
      await tx.expense.deleteMany({
        where: { trip: { is: { driverId: id } } },
      });
      await tx.invoice.deleteMany({
        where: { trip: { is: { driverId: id } } },
      });
      await tx.trip.deleteMany({
        where: { driverId: id },
      });
      await tx.driverLedger.deleteMany({
        where: { driverId: id },
      });
      await tx.vehicleAssignmentHistory.deleteMany({
        where: { driverId: id },
      });
      await tx.driverSalaryHistory.deleteMany({
        where: { driverId: id },
      });

      return tx.driver.delete({
        where: { id },
      });
    });
  }

  async getSalaryHistory(driverId: string): Promise<DriverSalaryHistory[]> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { id: true },
    });
    if (!driver) {
      throw new NotFoundException('Sürücü bulunamadı.');
    }

    return this.prisma.driverSalaryHistory.findMany({
      where: { driverId },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async addSalaryHistory(
    driverId: string,
    dto: AddSalaryHistoryDto,
  ): Promise<DriverSalaryHistory> {
    const driver = await this.prisma.driver.findUnique({
      where: { id: driverId },
      select: { id: true },
    });
    if (!driver) {
      throw new NotFoundException('Sürücü bulunamadı.');
    }

    assertValidSalary(dto.salary);
    const effectiveFrom = toUtcDateOnly(dto.effectiveFrom, 'Geçerlilik tarihi');
    const salaryDecimal = new Prisma.Decimal(dto.salary);

    return this.prisma.$transaction(async (tx) => {
      const record = await tx.driverSalaryHistory.upsert({
        where: {
          driverId_effectiveFrom: {
            driverId,
            effectiveFrom,
          },
        },
        update: {
          salary: salaryDecimal,
        },
        create: {
          driverId,
          effectiveFrom,
          salary: salaryDecimal,
        },
      });

      const latest = await tx.driverSalaryHistory.findFirst({
        where: { driverId },
        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      });

      if (latest) {
        await tx.driver.update({
          where: { id: driverId },
          data: { currentSalary: latest.salary },
        });
      }

      return record;
    });
  }
}
