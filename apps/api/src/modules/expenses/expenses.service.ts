import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CustomerPaymentDirection as PrismaCustomerPaymentDirection,
  CustomerPaymentMethod as PrismaCustomerPaymentMethod,
  CustomerType as PrismaCustomerType,
  ExpenseAutoSourceType as PrismaExpenseAutoSourceType,
  ExpenseCategory as PrismaExpenseCategory,
  ExpenseDocType as PrismaExpenseDocType,
  ExpensePaymentMethod as PrismaExpensePaymentMethod,
  ExpensePaymentStatus as PrismaExpensePaymentStatus,
  ExpenseType as PrismaExpenseType,
  Prisma,
} from '@aar/database';
import {
  calculateExpenseNet,
  norm,
  type CreateExpenseDto,
  type ExpenseQueryDto,
  type MarkExpensePaidDto,
  type UpdateExpenseDto,
} from '@aar/shared-domain';
import type { PrismaService } from '../../prisma/prisma.service';

export type CreateExpenseInput = Omit<
  CreateExpenseDto,
  'type' | 'category' | 'paymentStatus' | 'paymentMethod'
> & {
  type: CreateExpenseDto['type'] | PrismaExpenseType;
  category: CreateExpenseDto['category'] | PrismaExpenseCategory;
  paymentStatus?: CreateExpenseDto['paymentStatus'] | PrismaExpensePaymentStatus;
  paymentMethod?:
    | CreateExpenseDto['paymentMethod']
    | PrismaExpensePaymentMethod
    | null;
  firmName?: string | null;
  invoiceNo?: string | null;
  plateRef?: string | null;
};

export type UpdateExpenseInput = Partial<CreateExpenseInput> &
  Omit<
    UpdateExpenseDto,
    'type' | 'category' | 'paymentStatus' | 'paymentMethod'
  >;

export type MarkExpensePaidInput = Omit<MarkExpensePaidDto, 'paymentMethod'> & {
  paymentMethod: MarkExpensePaidDto['paymentMethod'] | PrismaExpensePaymentMethod;
};

export type ExpenseQueryInput = Omit<
  Partial<ExpenseQueryDto>,
  'type' | 'category' | 'paymentStatus'
> & {
  type?: ExpenseQueryDto['type'] | PrismaExpenseType;
  category?: ExpenseQueryDto['category'] | PrismaExpenseCategory;
  paymentStatus?:
    | ExpenseQueryDto['paymentStatus']
    | PrismaExpensePaymentStatus;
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
  cari: {
    select: {
      id: true,
      name: true,
      cariType: true,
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

const DIRECT_PAYMENT_METHOD_MAP: Record<
  Exclude<PrismaExpensePaymentMethod, 'CARI_MAHSUP'>,
  PrismaCustomerPaymentMethod
> = {
  NAKIT: PrismaCustomerPaymentMethod.NAKIT,
  KREDI_KARTI: PrismaCustomerPaymentMethod.KREDI_KARTI,
  HAVALE_EFT: PrismaCustomerPaymentMethod.HAVALE_EFT,
};

function isDirectExpensePaymentMethod(
  method: PrismaExpensePaymentMethod | null | undefined,
): method is Exclude<PrismaExpensePaymentMethod, 'CARI_MAHSUP'> {
  return (
    method === PrismaExpensePaymentMethod.NAKIT ||
    method === PrismaExpensePaymentMethod.KREDI_KARTI ||
    method === PrismaExpensePaymentMethod.HAVALE_EFT
  );
}

function getTodayDateOnly(): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

interface SupplierLedgerSyncExpense {
  id: string;
  autoSourceType: PrismaExpenseAutoSourceType | null;
  cariId: string | null;
  paymentStatus: PrismaExpensePaymentStatus;
  paymentMethod: PrismaExpensePaymentMethod | null;
  paidAt: Date | null;
  expenseDate: Date;
  amount: Prisma.Decimal;
  invoiceNo: string | null;
  description: string | null;
  createdById: string | null;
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

    if (query.paymentStatus) {
      where.paymentStatus = query.paymentStatus;
    }

    if (query.cariId) {
      where.cariId = query.cariId;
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
        { cari: { name: { contains: query.search, mode: 'insensitive' } } },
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

    const expenseDate = parseDateOnly(dto.expenseDate);
    const paymentStatus =
      dto.paymentStatus ?? PrismaExpensePaymentStatus.ODENDI;
    const isUnpaid = paymentStatus === PrismaExpensePaymentStatus.ODENMEDI;
    const paymentMethod = isUnpaid ? null : (dto.paymentMethod ?? null);
    const paidAt = isUnpaid
      ? null
      : dto.paidAt
        ? parseDateOnly(dto.paidAt)
        : null;

    const rawFirmName =
      dto.firmName !== undefined ? dto.firmName : (dto.vendorName ?? null);
    const invoiceNo =
      dto.invoiceNo !== undefined ? dto.invoiceNo : (dto.documentNo ?? null);

    const created = await this.prisma.$transaction(async (tx) => {
      const { tripId, vehicleId, plateRef } = await this.resolveTripAndVehicle(
        tx,
        {
          tripId: dto.tripId ?? null,
          vehicleId: dto.vehicleId ?? null,
          plateRef: dto.plateRef ?? null,
        },
      );

      const { cariId, firmName } = await this.resolveSupplierCari(tx, {
        cariId: dto.cariId ?? null,
        firmName: rawFirmName,
        autoCreateSupplier: dto.autoCreateSupplier === true,
        actorId: createdById ?? null,
      });

      const expense = await tx.expense.create({
        data: {
          expenseDate,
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
          paymentStatus,
          paymentMethod,
          paidAt,
          cariId,
          description: dto.description ?? null,
          createdById: createdById ?? null,
        },
        include: EXPENSE_INCLUDE,
      });

      await this.syncSupplierLedgerPayment(tx, expense, createdById ?? null);

      return expense;
    });

    return this.toExpenseResponse(created);
  }

  async update(
    id: string,
    dto: UpdateExpenseInput,
    actorId?: string,
  ): Promise<ExpenseResponse> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.expense.findUnique({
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

      if (dto.invoiceNo !== undefined || dto.documentNo !== undefined) {
        data.invoiceNo =
          dto.invoiceNo !== undefined
            ? dto.invoiceNo
            : (dto.documentNo ?? null);
      }

      if (dto.description !== undefined) {
        data.description = dto.description;
      }

      const nextPaymentStatus = dto.paymentStatus ?? existing.paymentStatus;
      if (nextPaymentStatus === PrismaExpensePaymentStatus.ODENMEDI) {
        data.paymentStatus = PrismaExpensePaymentStatus.ODENMEDI;
        data.paymentMethod = null;
        data.paidAt = null;
      } else {
        if (dto.paymentStatus !== undefined) {
          data.paymentStatus = PrismaExpensePaymentStatus.ODENDI;
        }
        if (dto.paymentMethod !== undefined) {
          data.paymentMethod = dto.paymentMethod ?? null;
        }
        if (dto.paidAt !== undefined) {
          data.paidAt = dto.paidAt ? parseDateOnly(dto.paidAt) : null;
        }
      }

      const hasFirmNameUpdate =
        dto.firmName !== undefined || dto.vendorName !== undefined;
      const shouldResolveCari =
        dto.cariId !== undefined ||
        hasFirmNameUpdate ||
        dto.autoCreateSupplier === true;

      if (shouldResolveCari) {
        const rawFirmName = hasFirmNameUpdate
          ? dto.firmName !== undefined
            ? dto.firmName
            : (dto.vendorName ?? null)
          : existing.firmName;
        const requestedCariId =
          dto.cariId !== undefined ? dto.cariId : existing.cariId;

        const resolvedCari = await this.resolveSupplierCari(tx, {
          cariId: requestedCariId,
          firmName: rawFirmName,
          autoCreateSupplier: dto.autoCreateSupplier === true,
          actorId: actorId ?? existing.createdById ?? null,
        });

        data.cariId = resolvedCari.cariId;
        data.firmName = resolvedCari.firmName;
      }

      if (dto.tripId !== undefined) {
        const resolved = await this.resolveTripAndVehicle(tx, {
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
        const resolved = await this.resolveTripAndVehicle(tx, {
          tripId: null,
          vehicleId: dto.vehicleId,
          plateRef: dto.plateRef ?? null,
        });
        data.vehicleId = resolved.vehicleId;
        data.plateRef = resolved.plateRef;
      } else if (dto.plateRef !== undefined) {
        data.plateRef = dto.plateRef;
      }

      const expense = await tx.expense.update({
        where: { id },
        data,
        include: EXPENSE_INCLUDE,
      });

      await this.syncSupplierLedgerPayment(
        tx,
        expense,
        actorId ?? existing.createdById ?? null,
      );

      return expense;
    });

    return this.toExpenseResponse(updated);
  }

  async markAsPaid(
    id: string,
    dto: MarkExpensePaidInput,
    actorId?: string,
  ): Promise<ExpenseResponse> {
    const paidAt = dto.paidAt ? parseDateOnly(dto.paidAt) : getTodayDateOnly();

    const updated = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.expense.findUnique({
        where: { id },
        select: { id: true, createdById: true },
      });

      if (!existing) {
        throw new NotFoundException('Gider kaydı bulunamadı.');
      }

      const expense = await tx.expense.update({
        where: { id },
        data: {
          paymentStatus: PrismaExpensePaymentStatus.ODENDI,
          paymentMethod: dto.paymentMethod,
          paidAt,
        },
        include: EXPENSE_INCLUDE,
      });

      await this.syncSupplierLedgerPayment(
        tx,
        expense,
        actorId ?? existing.createdById ?? null,
        dto.note ?? null,
      );

      return expense;
    });

    return this.toExpenseResponse(updated);
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.expense.findUnique({
        where: { id },
        select: { id: true },
      });

      if (!existing) {
        throw new NotFoundException('Gider kaydı bulunamadı.');
      }

      await tx.customerPayment.deleteMany({
        where: { linkedExpenseId: id },
      });

      await tx.expense.delete({
        where: { id },
      });
    });

    return { deleted: true, id };
  }

  async syncSupplierLedgerPayment(
    tx: Prisma.TransactionClient,
    expense: SupplierLedgerSyncExpense,
    actorId?: string | null,
    customNote?: string | null,
  ): Promise<void> {
    // Auto-generated trip expenses are reconciled by TripsService.
    if (expense.autoSourceType != null) {
      return;
    }

    if (
      !expense.cariId ||
      expense.paymentStatus === PrismaExpensePaymentStatus.ODENMEDI ||
      expense.paymentMethod === PrismaExpensePaymentMethod.CARI_MAHSUP ||
      !isDirectExpensePaymentMethod(expense.paymentMethod)
    ) {
      await tx.customerPayment.deleteMany({
        where: { linkedExpenseId: expense.id },
      });
      return;
    }

    const paymentMethod = DIRECT_PAYMENT_METHOD_MAP[expense.paymentMethod];
    const paymentDate = expense.paidAt ?? expense.expenseDate;
    const note = this.buildPaymentNote(expense, customNote);

    await tx.customerPayment.upsert({
      where: { linkedExpenseId: expense.id },
      create: {
        linkedExpenseId: expense.id,
        customerId: expense.cariId,
        direction: PrismaCustomerPaymentDirection.OUTGOING,
        paymentMethod,
        paymentDate,
        amount: expense.amount,
        note,
        createdById: actorId ?? expense.createdById ?? null,
      },
      update: {
        customerId: expense.cariId,
        direction: PrismaCustomerPaymentDirection.OUTGOING,
        paymentMethod,
        paymentDate,
        amount: expense.amount,
        note,
      },
    });
  }

  private buildPaymentNote(
    expense: Pick<SupplierLedgerSyncExpense, 'invoiceNo' | 'description'>,
    customNote?: string | null,
  ): string {
    const trimmedCustom = customNote?.trim();
    if (trimmedCustom) {
      return trimmedCustom;
    }

    const parts = ['Gider ödemesi'];
    const trimmedInvoice = expense.invoiceNo?.trim();
    if (trimmedInvoice) {
      parts.push(`Belge: ${trimmedInvoice}`);
    }
    const trimmedDesc = expense.description?.trim();
    if (trimmedDesc) {
      parts.push(trimmedDesc);
    }

    return parts.join(' - ');
  }

  private async resolveSupplierCari(
    tx: Prisma.TransactionClient,
    input: {
      cariId: string | null;
      firmName: string | null;
      autoCreateSupplier: boolean;
      actorId: string | null;
    },
  ): Promise<{ cariId: string | null; firmName: string | null }> {
    const trimmedCariId = input.cariId?.trim() || null;
    const trimmedFirmName = input.firmName?.trim() || null;

    if (trimmedCariId) {
      const cari = await tx.customer.findUnique({
        where: { id: trimmedCariId },
        select: { id: true, name: true },
      });

      if (!cari) {
        throw new NotFoundException('Bağlantılı cari kaydı bulunamadı.');
      }

      return {
        cariId: cari.id,
        firmName: trimmedFirmName ?? cari.name,
      };
    }

    if (input.autoCreateSupplier && trimmedFirmName) {
      const normalizedName = norm(trimmedFirmName);
      const existingCari = await tx.customer.findUnique({
        where: { normalizedName },
        select: { id: true },
      });

      if (existingCari) {
        return {
          cariId: existingCari.id,
          firmName: trimmedFirmName,
        };
      }

      const createdCari = await tx.customer.create({
        data: {
          name: trimmedFirmName,
          normalizedName,
          cariType: PrismaCustomerType.TEDARIKCI,
          createdById: input.actorId,
        },
        select: { id: true },
      });

      return {
        cariId: createdCari.id,
        firmName: trimmedFirmName,
      };
    }

    return {
      cariId: null,
      firmName: trimmedFirmName,
    };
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

  private async resolveTripAndVehicle(
    tx: Prisma.TransactionClient,
    input: {
      tripId: string | null;
      vehicleId: string | null;
      plateRef: string | null;
    },
  ): Promise<{
    tripId: string | null;
    vehicleId: string | null;
    plateRef: string | null;
  }> {
    if (input.tripId) {
      const trip = await tx.trip.findUnique({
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
      const vehicle = await tx.vehicle.findUnique({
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
