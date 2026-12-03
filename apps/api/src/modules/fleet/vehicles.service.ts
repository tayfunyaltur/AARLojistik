import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@aar/database';
import type { Vehicle } from '@aar/database';
import {
  plateKey,
  type CreateVehicleDto,
  type UpdateVehicleDto,
  type VehicleQueryDto,
} from '@aar/shared-domain';
import { PrismaService } from '../../prisma/prisma.service';

export interface CreateVehicleInput extends Partial<CreateVehicleDto> {
  plate: string;
  currentDriverId?: string | null;
  description?: string | null;
  effectiveFrom?: Date | string;
  note?: string | null;
}

export interface UpdateVehicleInput extends Partial<UpdateVehicleDto> {
  plate?: string;
  plateKey?: string;
  plate_key?: string;
  currentDriverId?: string | null;
  description?: string | null;
  effectiveFrom?: Date | string;
  note?: string | null;
}

export interface AssignDriverInput {
  driverId: string | null;
  effectiveFrom?: Date | string;
  note?: string | null;
}

export interface VehicleListQuery extends Partial<VehicleQueryDto> {
  unassignedOnly?: boolean;
}

export type VehicleWithDriver = Prisma.VehicleGetPayload<{
  include: {
    currentDriver: {
      select: {
        id: true;
        name: true;
        phone: true;
      };
    };
  };
}>;

export type VehicleDetail = Prisma.VehicleGetPayload<{
  include: {
    currentDriver: {
      select: {
        id: true;
        name: true;
        phone: true;
      };
    };
    assignmentHistory: {
      include: {
        driver: {
          select: {
            id: true;
            name: true;
            phone: true;
          };
        };
      };
    };
  };
}>;

export type VehicleAssignmentHistoryEntry =
  Prisma.VehicleAssignmentHistoryGetPayload<{
    include: {
      driver: {
        select: {
          id: true;
          name: true;
          phone: true;
        };
      };
    };
  }>;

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

@Injectable()
export class VehiclesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: VehicleListQuery = {}): Promise<VehicleWithDriver[]> {
    const where: Prisma.VehicleWhereInput = {};
    const search = query.search?.trim();

    if (search) {
      const normalizedPlate = plateKey(search);
      where.OR = [
        { plate: { contains: search, mode: 'insensitive' } },
        { plateKey: { contains: normalizedPlate } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (query.unassignedOnly === true) {
      where.currentDriverId = null;
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 200;

    return this.prisma.vehicle.findMany({
      where,
      include: {
        currentDriver: {
          select: {
            id: true,
            name: true,
            phone: true,
          },
        },
      },
      orderBy: { plate: 'asc' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async findOne(id: string): Promise<VehicleDetail> {
    const vehicle = await this.prisma.vehicle.findUnique({
      where: { id },
      include: {
        currentDriver: {
          select: {
            id: true,
            name: true,
            phone: true,
          },
        },
        assignmentHistory: {
          include: {
            driver: {
              select: {
                id: true,
                name: true,
                phone: true,
              },
            },
          },
          orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
        },
      },
    });

    if (!vehicle) {
      throw new NotFoundException('Araç bulunamadı.');
    }

    return vehicle;
  }

  async create(dto: CreateVehicleInput): Promise<VehicleDetail> {
    const trimmedPlate = dto.plate.trim();
    const normalizedKey = plateKey(trimmedPlate);

    if (normalizedKey.length < 5 || normalizedKey.length > 20) {
      throw new BadRequestException(
        'Plaka 5 ile 20 karakter arasında olmalıdır.',
      );
    }

    const existing = await this.prisma.vehicle.findUnique({
      where: { plateKey: normalizedKey },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('Bu plaka ile kayıtlı bir araç zaten mevcut.');
    }

    const description =
      dto.description !== undefined
        ? dto.description?.trim() || null
        : dto.notes?.trim() || null;
    const effectiveFrom =
      dto.effectiveFrom !== undefined
        ? toUtcDateOnly(dto.effectiveFrom, 'Geçerlilik tarihi')
        : todayUtcDateOnly();
    const driverId = dto.currentDriverId ?? null;

    return this.prisma.$transaction(async (tx) => {
      if (driverId !== null) {
        const driver = await tx.driver.findUnique({
          where: { id: driverId },
          select: { id: true },
        });
        if (!driver) {
          throw new NotFoundException('Atanacak sürücü bulunamadı.');
        }

        const previousVehicle = await tx.vehicle.findUnique({
          where: { currentDriverId: driverId },
          select: { id: true },
        });

        if (previousVehicle) {
          // Clear unique currentDriverId on the vacated vehicle before assigning it to the new vehicle.
          await tx.vehicle.update({
            where: { id: previousVehicle.id },
            data: { currentDriverId: null },
          });

          await tx.vehicleAssignmentHistory.create({
            data: {
              vehicleId: previousVehicle.id,
              driverId: null,
              effectiveFrom,
              note: dto.note?.trim() || `${trimmedPlate} plakalı araca devredildi`,
            },
          });
        }
      }

      const created = await tx.vehicle.create({
        data: {
          plate: trimmedPlate,
          plateKey: normalizedKey,
          currentDriverId: driverId,
          description,
        },
      });

      if (driverId !== null) {
        await tx.vehicleAssignmentHistory.create({
          data: {
            vehicleId: created.id,
            driverId,
            effectiveFrom,
            note: dto.note?.trim() || null,
          },
        });
      }

      return tx.vehicle.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          currentDriver: {
            select: {
              id: true,
              name: true,
              phone: true,
            },
          },
          assignmentHistory: {
            include: {
              driver: {
                select: {
                  id: true,
                  name: true,
                  phone: true,
                },
              },
            },
            orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
          },
        },
      });
    });
  }

  async update(id: string, dto: UpdateVehicleInput): Promise<VehicleDetail> {
    const existing = await this.prisma.vehicle.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException('Araç bulunamadı.');
    }

    const plateChanged =
      (dto.plate !== undefined &&
        plateKey(dto.plate.trim()) !== existing.plateKey) ||
      (dto.plateKey !== undefined &&
        plateKey(dto.plateKey.trim()) !== existing.plateKey) ||
      (dto.plate_key !== undefined &&
        plateKey(dto.plate_key.trim()) !== existing.plateKey);

    if (plateChanged) {
      throw new BadRequestException(
        'Araç plakası oluşturulduktan sonra değiştirilemez.',
      );
    }

    const effectiveFrom =
      dto.effectiveFrom !== undefined
        ? toUtcDateOnly(dto.effectiveFrom, 'Geçerlilik tarihi')
        : todayUtcDateOnly();
    const note = dto.note?.trim() || null;

    const descriptionInput =
      dto.description !== undefined ? dto.description : dto.notes;
    const hasDriverChange =
      dto.currentDriverId !== undefined &&
      dto.currentDriverId !== existing.currentDriverId;

    return this.prisma.$transaction(async (tx) => {
      if (hasDriverChange) {
        await this.applyDriverAssignment(
          tx,
          existing,
          dto.currentDriverId ?? null,
          effectiveFrom,
          note,
        );
      }

      if (descriptionInput !== undefined) {
        await tx.vehicle.update({
          where: { id },
          data: {
            description: descriptionInput?.trim() || null,
          },
        });
      }

      return tx.vehicle.findUniqueOrThrow({
        where: { id },
        include: {
          currentDriver: {
            select: {
              id: true,
              name: true,
              phone: true,
            },
          },
          assignmentHistory: {
            include: {
              driver: {
                select: {
                  id: true,
                  name: true,
                  phone: true,
                },
              },
            },
            orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
          },
        },
      });
    });
  }

  async assignDriver(
    vehicleId: string,
    dto: AssignDriverInput,
  ): Promise<VehicleDetail> {
    const existing = await this.prisma.vehicle.findUnique({
      where: { id: vehicleId },
    });
    if (!existing) {
      throw new NotFoundException('Araç bulunamadı.');
    }

    const effectiveFrom =
      dto.effectiveFrom !== undefined
        ? toUtcDateOnly(dto.effectiveFrom, 'Geçerlilik tarihi')
        : todayUtcDateOnly();
    const note = dto.note?.trim() || null;

    return this.prisma.$transaction(async (tx) => {
      if (dto.driverId !== existing.currentDriverId) {
        await this.applyDriverAssignment(
          tx,
          existing,
          dto.driverId,
          effectiveFrom,
          note,
        );
      }

      return tx.vehicle.findUniqueOrThrow({
        where: { id: vehicleId },
        include: {
          currentDriver: {
            select: {
              id: true,
              name: true,
              phone: true,
            },
          },
          assignmentHistory: {
            include: {
              driver: {
                select: {
                  id: true,
                  name: true,
                  phone: true,
                },
              },
            },
            orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
          },
        },
      });
    });
  }

  async remove(id: string): Promise<Vehicle> {
    const existing = await this.prisma.vehicle.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Araç bulunamadı.');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.expense.deleteMany({
        where: {
          OR: [{ vehicleId: id }, { trip: { is: { vehicleId: id } } }],
        },
      });
      await tx.invoice.deleteMany({
        where: { trip: { is: { vehicleId: id } } },
      });
      await tx.trip.deleteMany({
        where: { vehicleId: id },
      });
      await tx.driverLedger.deleteMany({
        where: { vehicleId: id },
      });
      await tx.vehicleAssignmentHistory.deleteMany({
        where: { vehicleId: id },
      });

      return tx.vehicle.delete({
        where: { id },
      });
    });
  }

  async getAssignmentHistory(
    vehicleId: string,
  ): Promise<VehicleAssignmentHistoryEntry[]> {
    const vehicle = await this.prisma.vehicle.findUnique({
      where: { id: vehicleId },
      select: { id: true },
    });
    if (!vehicle) {
      throw new NotFoundException('Araç bulunamadı.');
    }

    return this.prisma.vehicleAssignmentHistory.findMany({
      where: { vehicleId },
      include: {
        driver: {
          select: {
            id: true,
            name: true,
            phone: true,
          },
        },
      },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    });
  }

  private async applyDriverAssignment(
    tx: Prisma.TransactionClient,
    targetVehicle: Pick<Vehicle, 'id' | 'plate'>,
    nextDriverId: string | null,
    effectiveFrom: Date,
    note: string | null,
  ): Promise<void> {
    if (nextDriverId !== null) {
      const driver = await tx.driver.findUnique({
        where: { id: nextDriverId },
        select: { id: true },
      });
      if (!driver) {
        throw new NotFoundException('Atanacak sürücü bulunamadı.');
      }

      const previousVehicle = await tx.vehicle.findUnique({
        where: { currentDriverId: nextDriverId },
        select: { id: true },
      });

      if (previousVehicle && previousVehicle.id !== targetVehicle.id) {
        // Vacate the previous vehicle first to satisfy the unique constraint on current_driver_id.
        await tx.vehicle.update({
          where: { id: previousVehicle.id },
          data: { currentDriverId: null },
        });

        await tx.vehicleAssignmentHistory.create({
          data: {
            vehicleId: previousVehicle.id,
            driverId: null,
            effectiveFrom,
            note: note ?? `${targetVehicle.plate} plakalı araca devredildi`,
          },
        });
      }
    }

    await tx.vehicle.update({
      where: { id: targetVehicle.id },
      data: { currentDriverId: nextDriverId },
    });

    await tx.vehicleAssignmentHistory.create({
      data: {
        vehicleId: targetVehicle.id,
        driverId: nextDriverId,
        effectiveFrom,
        note,
      },
    });
  }
}
