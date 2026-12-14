import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ExpenseAutoSourceType as PrismaExpenseAutoSourceType,
  ExpenseCategory as PrismaExpenseCategory,
  ExpenseDocType as PrismaExpenseDocType,
  ExpenseType as PrismaExpenseType,
  Prisma,
} from '@aar/database';
import {
  calculateExpenseNet,
  type CreateExpenseDto,
  type ExpenseQueryDto,
  type UpdateExpenseDto,
} from '@aar/shared-domain';
import type { PrismaService } from '../../prisma/prisma.service';

export type CreateExpenseInput = Omit<CreateExpenseDto, 'type' | 'category'> & {
  type: CreateExpenseDto['type'] | PrismaExpenseType;
  category: CreateExpenseDto['category'] | PrismaExpenseCategory;
  firmName?: string | null;
  invoiceNo?: string | null;
  plateRef?: string | null;
};

export type UpdateExpenseInput = Partial<CreateExpenseInput> &
  Omit<UpdateExpenseDto, 'type' | 'category'>;

export type ExpenseQueryInput = Omit<
  Partial<ExpenseQueryDto>,
  'type' | 'category'
> & {
  type?: ExpenseQueryDto['type'] | PrismaExpenseType;
  category?: ExpenseQueryDto['category'] | PrismaExpenseCategory;
};

const EXPENSE_INCLUDE = {
  vehicle: {
    select: {
      id: true,
      plate: true,
    },
  },
  trip: {
    select: {
      id: true,
      tripNo: true,
      fromLocation: true,
      toLocation: true,
      vehicleId: true,
      plateSnapshot: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      username: true,
      fullName: true,
    },
  },
} satisfies Prisma.ExpenseInclude;

type ExpenseWithRelations = Prisma.ExpenseGetPayload<{
  include: typeof EXPENSE_INCLUDE;
}>;

export interface ExpenseResponse
  extends Omit<
    ExpenseWithRelations,
    'amount' | 'vatAmount' | 'autoSourceType'
  > {
  autoSourceType: PrismaExpenseAutoSourceType | null;
  amount: number;
  vatAmount: number;
  netExpense: number;
}

export interface PaginatedExpensesResponse {
  items: ExpenseResponse[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const ISO_DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

const SHARED_TO_PRISMA_CATEGORY: Record<
  CreateExpenseDto['category'],
  PrismaExpenseCategory
> = {
  FUEL: PrismaExpenseCategory.YAKIT,
  TOLL: PrismaExpenseCategory.OGS_HGS,
  MAINTENANCE: PrismaExpenseCategory.BAKIM_ONARIM,
  TIRE: PrismaExpenseCategory.LASTIK,
  INSURANCE: PrismaExpenseCategory.SIGORTA,
  MTV_TAX: PrismaExpenseCategory.VERGI_MTV,
  INSPECTION: PrismaExpenseCategory.MUAYENE,
  FINE: PrismaExpenseCategory.TRAFIK_CEZASI,
  PARKING: PrismaExpenseCategory.DIGER_GIDER,
  DRIVER_EXPENSE: PrismaExpenseCategory.SOFOR_GIDERI,
  LOADING_UNLOADING: PrismaExpenseCategory.DIGER_GIDER,
  OFFICE: PrismaExpenseCategory.OFIS_GIDERI,
  OTHER: PrismaExpenseCategory.DIGER_GIDER,
};

function isPrismaExpenseCategory(
  value: string,
): value is PrismaExpenseCategory {
  return Object.values(PrismaExpenseCategory).includes(
    value as PrismaExpenseCategory,
  );
}

function normalizeExpenseType(
  type: CreateExpenseInput['type'],
): PrismaExpenseType {
  if (type === PrismaExpenseType.INCOME) {
    return PrismaExpenseType.INCOME;
  }
  return PrismaExpenseType.EXPENSE;
}

function normalizeExpenseCategory(
  category: CreateExpenseInput['category'],
): PrismaExpenseCategory {
  if (isPrismaExpenseCategory(category)) {
    return category;
  }
  return SHARED_TO_PRISMA_CATEGORY[category];
}

function parseDateOnly(value: string): Date {
  const trimmed = value.trim();
  const match = ISO_DATE_ONLY_REGEX.exec(trimmed);
  if (match && match[1] && match[2] && match[3]) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() + 1 !== month ||
      date.getUTCDate() !== day
    ) {
      throw new BadRequestException('Geçerli bir tarih giriniz.');
    }
    return date;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException('Geçerli bir tarih giriniz.');
  }

  return new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()),
  );
}

export class ExpensesService {
  private readonly prisma: PrismaService;

  constructor(prisma: PrismaService) {
    this.prisma = prisma;
  }

  async findAll(
    query: ExpenseQueryInput = {},
  ): Promise<PaginatedExpensesResponse> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;

    const where: Prisma.ExpenseWhereInput = {};

    if (query.type) {
      if (
        query.type === PrismaExpenseType.EXPENSE ||
        query.type === PrismaExpenseType.INCOME
      ) {
        where.type = query.type;
      } else {
        where.type = PrismaExpenseType.EXPENSE;
        if (query.type === 'TRIP') {
          where.tripId = { not: null };
        } else if (query.type === 'VEHICLE') {
          where.vehicleId = { not: null };
        } else if (query.type === 'GENERAL') {
          where.vehicleId = null;
          where.tripId = null;
        }
      }
    }

    if (query.category) {
      where.category = normalizeExpenseCategory(query.category);
    }

    if (query.docType) {
      where.docType = query.docType;
    }

    if (query.vehicleId) {
      where.vehicleId = query.vehicleId;
    }

    if (query.tripId) {
      where.tripId = query.tripId;
    }

    if (query.dateFrom || query.dateTo) {
      where.expenseDate = {
        ...(query.dateFrom ? { gte: parseDateOnly(query.dateFrom) } : {}),
        ...(query.dateTo ? { lte: parseDateOnly(query.dateTo) } : {}),
      };
    }

    if (query.search) {
      where.OR = [
        { description: { contains: query.search, mode: 'insensitive' } },
        { firmName: { contains: query.search, mode: 'insensitive' } },
        { invoiceNo: { contains: query.search, mode: 'insensitive' } },
        { plateRef: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const [records, total] = await this.prisma.$transaction([
      this.prisma.expense.findMany({
        where,
        include: EXPENSE_INCLUDE,
        orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.expense.count({ where }),
    ]);

    return {
      items: records.map((record) => this.toExpenseResponse(record)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: string): Promise<ExpenseResponse> {
    const record = await this.prisma.expense.findUnique({
      where: { id },
      include: EXPENSE_INCLUDE,
    });

    if (!record) {
      throw new NotFoundException('Gider kaydı bulunamadı.');
    }

    return this.toExpenseResponse(record);
  }

  async create(
    dto: CreateExpenseInput,
    createdById?: string,
  ): Promise<ExpenseResponse> {
    const amount = dto.amount;
    const vatAmount = dto.vatAmount ?? 0;
    this.validateAmounts(amount, vatAmount);

    const { tripId, vehicleId, plateRef } = await this.resolveTripAndVehicle({
      tripId: dto.tripId ?? null,
      vehicleId: dto.vehicleId ?? null,
      plateRef: dto.plateRef ?? null,
    });

    const firmName =
      dto.firmName !== undefined ? dto.firmName : (dto.vendorName ?? null);
    const invoiceNo =
      dto.invoiceNo !== undefined ? dto.invoiceNo : (dto.documentNo ?? null);

    const created = await this.prisma.expense.create({
      data: {
        expenseDate: parseDateOnly(dto.expenseDate),
        type: normalizeExpenseType(dto.type),
        category: normalizeExpenseCategory(dto.category),
        docType: dto.docType ?? PrismaExpenseDocType.UNSPECIFIED,
        tripId,
        vehicleId,
        plateRef,
        firmName,
        invoiceNo,
        vatAmount,
        amount,
        description: dto.description ?? null,
        createdById: createdById ?? null,
      },
      include: EXPENSE_INCLUDE,
    });

    return this.toExpenseResponse(created);
  }

  async update(id: string, dto: UpdateExpenseInput): Promise<ExpenseResponse> {
    const existing = await this.prisma.expense.findUnique({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException('Gider kaydı bulunamadı.');
    }

    const nextAmount = dto.amount ?? Number(existing.amount);
    const nextVatAmount = dto.vatAmount ?? Number(existing.vatAmount);
    this.validateAmounts(nextAmount, nextVatAmount);

    const data: Prisma.ExpenseUncheckedUpdateInput = {};

    if (dto.expenseDate !== undefined) {
      data.expenseDate = parseDateOnly(dto.expenseDate);
    }

    if (dto.type !== undefined) {
      data.type = normalizeExpenseType(dto.type);
    }

    if (dto.category !== undefined) {
      data.category = normalizeExpenseCategory(dto.category);
    }

    if (dto.docType !== undefined) {
      data.docType = dto.docType;
    }

    if (dto.amount !== undefined) {
      data.amount = dto.amount;
    }

    if (dto.vatAmount !== undefined) {
      data.vatAmount = dto.vatAmount;
    }

    if (dto.firmName !== undefined || dto.vendorName !== undefined) {
      data.firmName =
        dto.firmName !== undefined ? dto.firmName : (dto.vendorName ?? null);
    }

    if (dto.invoiceNo !== undefined || dto.documentNo !== undefined) {
      data.invoiceNo =
        dto.invoiceNo !== undefined ? dto.invoiceNo : (dto.documentNo ?? null);
    }

    if (dto.description !== undefined) {
      data.description = dto.description;
    }

    if (dto.tripId !== undefined) {
      const resolved = await this.resolveTripAndVehicle({
        tripId: dto.tripId,
        vehicleId:
          dto.tripId === null
            ? dto.vehicleId !== undefined
              ? dto.vehicleId
              : existing.vehicleId
            : null,
        plateRef:
          dto.tripId === null
            ? dto.plateRef !== undefined
              ? dto.plateRef
              : existing.plateRef
            : null,
      });
      data.tripId = resolved.tripId;
      data.vehicleId = resolved.vehicleId;
      data.plateRef = resolved.plateRef;
    } else if (dto.vehicleId !== undefined) {
      const resolved = await this.resolveTripAndVehicle({
        tripId: null,
        vehicleId: dto.vehicleId,
        plateRef: dto.plateRef ?? null,
      });
      data.vehicleId = resolved.vehicleId;
      data.plateRef = resolved.plateRef;
    } else if (dto.plateRef !== undefined) {
      data.plateRef = dto.plateRef;
    }

    const updated = await this.prisma.expense.update({
      where: { id },
      data,
      include: EXPENSE_INCLUDE,
    });

    return this.toExpenseResponse(updated);
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    const existing = await this.prisma.expense.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Gider kaydı bulunamadı.');
    }

    await this.prisma.expense.delete({
      where: { id },
    });

    return { deleted: true, id };
  }

  private validateAmounts(amount: number, vatAmount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Gider tutarı sıfırdan büyük olmalıdır.');
    }

    if (!Number.isFinite(vatAmount) || vatAmount < 0) {
      throw new BadRequestException('KDV tutarı negatif olamaz.');
    }

    if (vatAmount > amount) {
      throw new BadRequestException(
        'KDV tutarı toplam gider tutarından büyük olamaz.',
      );
    }
  }

  private async resolveTripAndVehicle(input: {
    tripId: string | null;
    vehicleId: string | null;
    plateRef: string | null;
  }): Promise<{
    tripId: string | null;
    vehicleId: string | null;
    plateRef: string | null;
  }> {
    if (input.tripId) {
      const trip = await this.prisma.trip.findUnique({
        where: { id: input.tripId },
        select: {
          id: true,
          vehicleId: true,
          plateSnapshot: true,
          vehicle: {
            select: {
              plate: true,
            },
          },
        },
      });

      if (!trip) {
        throw new NotFoundException('Bağlantılı sefer kaydı bulunamadı.');
      }

      return {
        tripId: trip.id,
        vehicleId: trip.vehicleId ?? null,
        plateRef: trip.plateSnapshot ?? trip.vehicle?.plate ?? null,
      };
    }

    if (input.vehicleId) {
      const vehicle = await this.prisma.vehicle.findUnique({
        where: { id: input.vehicleId },
        select: {
          id: true,
          plate: true,
        },
      });

      if (!vehicle) {
        throw new NotFoundException('Araç kaydı bulunamadı.');
      }

      return {
        tripId: null,
        vehicleId: vehicle.id,
        plateRef: input.plateRef ?? vehicle.plate,
      };
    }

    return {
      tripId: null,
      vehicleId: null,
      plateRef: input.plateRef ?? null,
    };
  }

  private toExpenseResponse(record: ExpenseWithRelations): ExpenseResponse {
    const netExpense = calculateExpenseNet({
      docType: record.docType,
      amount: record.amount.toString(),
      vatAmount: record.vatAmount.toString(),
    });

    return {
      ...record,
      autoSourceType: record.autoSourceType ?? null,
      amount: Number(record.amount),
      vatAmount: Number(record.vatAmount),
      netExpense,
    };
  }
}

Injectable()(ExpensesService);
if (typeof require === 'function') {
  const { PrismaService: PrismaServiceToken } =
    require('../../prisma/prisma.service') as typeof import('../../prisma/prisma.service');
  Inject(PrismaServiceToken)(ExpensesService, undefined, 0);
}
