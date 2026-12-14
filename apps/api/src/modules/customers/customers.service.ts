import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CustomerPaymentMethod, Prisma, TripStatus } from '@aar/database';
import {
  calculateCustomerBalance,
  calculateFreightAndVat,
  type CreateCustomerDto,
  type CreateCustomerPaymentDto,
  type CustomerQueryDto,
  norm,
  type UpdateCustomerDto,
  WithholdMode,
} from '@aar/shared-domain';
import type { PrismaService } from '../../prisma/prisma.service';

export type CreateCustomerInput = Pick<CreateCustomerDto, 'name'> &
  Partial<Omit<CreateCustomerDto, 'name'>> & {
    taxInfo?: string | null;
    note?: string | null;
  };

export type UpdateCustomerInput = Partial<UpdateCustomerDto> & {
  taxInfo?: string | null;
  note?: string | null;
};

export type RecordCustomerPaymentInput = Omit<
  Partial<CreateCustomerPaymentDto>,
  'paymentDate' | 'amount'
> & {
  paymentDate: string | Date;
  amount: number;
  note?: string | null;
};

export interface StatementDateRange {
  dateFrom?: string | Date;
  dateTo?: string | Date;
  startDate?: string | Date;
  endDate?: string | Date;
}

export type StatementEntryType = 'INVOICE' | 'TRIP' | 'PAYMENT';

export interface CustomerStatementRow {
  id: string;
  type: StatementEntryType;
  date: Date;
  referenceNo: string | null;
  description: string;
  debit: number;
  credit: number;
  runningBalance: number;
  baseAmount?: number;
  vatAmount?: number;
  withholdAmount?: number;
  paymentMethod?: CustomerPaymentMethod;
  tripId?: string | null;
  linkedExpenseId?: string | null;
}

export interface CustomerStatementResult {
  customer: {
    id: string;
    name: string;
    phone: string | null;
    taxInfo: string | null;
    note: string | null;
  };
  dateRange: {
    from: Date | null;
    to: Date | null;
  };
  openingBalance: number;
  invoicesNet: number;
  completedUninvoicedTripsNet: number;
  totalDebit: number;
  totalCredit: number;
  balance: number;
  remainingReceivable: number;
  rows: CustomerStatementRow[];
}

export interface CustomerWithBalance {
  id: string;
  name: string;
  normalizedName: string;
  phone: string | null;
  taxInfo: string | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
  invoicesNet: number;
  completedUninvoicedTripsNet: number;
  totalDebit: number;
  totalCredit: number;
  balance: number;
  remainingReceivable: number;
}

interface InternalStatementEntry {
  id: string;
  type: StatementEntryType;
  date: Date;
  createdAt: Date;
  referenceNo: string | null;
  description: string;
  debitKurus: number;
  creditKurus: number;
  baseAmount?: number;
  vatAmount?: number;
  withholdAmount?: number;
  paymentMethod?: CustomerPaymentMethod;
  tripId?: string | null;
  linkedExpenseId?: string | null;
}

const ENTRY_TYPE_SORT_ORDER: Record<StatementEntryType, number> = {
  INVOICE: 0,
  TRIP: 1,
  PAYMENT: 2,
};

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function toKurus(amount: number): number {
  return Math.round(amount * 100);
}

function fromKurus(kurus: number): number {
  return Math.round(kurus) / 100;
}

function toWithholdMode(raw: string | null | undefined): WithholdMode {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === WithholdMode.AUTO) {
    return WithholdMode.AUTO;
  }
  if (normalized === WithholdMode.APPLY) {
    return WithholdMode.APPLY;
  }
  return WithholdMode.NONE;
}

function parseDateValue(
  value: string | Date,
  fieldLabel: string,
  endOfDayIfDateOnly = false,
): Date {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new BadRequestException(`Geçersiz ${fieldLabel}.`);
    }
    return value;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException(`Geçersiz ${fieldLabel}.`);
  }

  const parsed = new Date(
    endOfDayIfDateOnly && DATE_ONLY_PATTERN.test(trimmed)
      ? `${trimmed}T23:59:59.999Z`
      : trimmed,
  );
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Geçersiz ${fieldLabel}.`);
  }
  return parsed;
}

function resolveTaxInfo(dto: Partial<CreateCustomerInput>): string | null | undefined {
  if (dto.taxInfo !== undefined) {
    return dto.taxInfo?.trim() || null;
  }
  if (dto.taxOffice !== undefined || dto.taxNumber !== undefined) {
    const parts = [dto.taxOffice?.trim(), dto.taxNumber?.trim()].filter(
      (part): part is string => Boolean(part),
    );
    return parts.length > 0 ? parts.join(' / ') : null;
  }
  return undefined;
}

function resolveNote(dto: Partial<CreateCustomerInput>): string | null | undefined {
  if (dto.note !== undefined) {
    return dto.note?.trim() || null;
  }
  if (dto.notes !== undefined) {
    return dto.notes?.trim() || null;
  }
  return undefined;
}

export class CustomersService {
  private readonly prisma: PrismaService;

  constructor(prisma: PrismaService) {
    this.prisma = prisma;
  }

  async findAll(query?: Partial<CustomerQueryDto>) {
    const where = this.buildSearchWhere(query?.search);
    return this.prisma.customer.findMany({
      where,
      orderBy: { name: 'asc' },
    });
  }

  async findOne(id: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      include: {
        routes: {
          orderBy: [{ fromLocation: 'asc' }, { toLocation: 'asc' }],
        },
      },
    });

    if (!customer) {
      throw new NotFoundException('Müşteri bulunamadı.');
    }

    return customer;
  }

  async create(dto: CreateCustomerInput, actorId?: string) {
    const trimmedName = dto.name.trim();
    if (!trimmedName) {
      throw new BadRequestException('Müşteri adı zorunludur.');
    }

    const normalizedName = norm(trimmedName);
    const existing = await this.prisma.customer.findUnique({
      where: { normalizedName },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('Bu isimde bir müşteri zaten kayıtlı.');
    }

    return this.prisma.customer.create({
      data: {
        name: trimmedName,
        normalizedName,
        phone: dto.phone?.trim() || null,
        taxInfo: resolveTaxInfo(dto) ?? null,
        note: resolveNote(dto) ?? null,
        createdById: actorId ?? null,
      },
    });
  }

  async update(id: string, dto: UpdateCustomerInput) {
    const existing = await this.prisma.customer.findUnique({
      where: { id },
      select: { id: true, normalizedName: true },
    });

    if (!existing) {
      throw new NotFoundException('Müşteri bulunamadı.');
    }

    const data: Prisma.CustomerUpdateInput = {};

    if (dto.name !== undefined) {
      const trimmedName = dto.name.trim();
      if (!trimmedName) {
        throw new BadRequestException('Müşteri adı boş olamaz.');
      }

      const normalizedName = norm(trimmedName);
      if (normalizedName !== existing.normalizedName) {
        const conflict = await this.prisma.customer.findFirst({
          where: {
            normalizedName,
            id: { not: id },
          },
          select: { id: true },
        });

        if (conflict) {
          throw new ConflictException('Bu isimde bir müşteri zaten kayıtlı.');
        }
      }

      data.name = trimmedName;
      data.normalizedName = normalizedName;
    }

    if (dto.phone !== undefined) {
      data.phone = dto.phone?.trim() || null;
    }

    const taxInfo = resolveTaxInfo(dto);
    if (taxInfo !== undefined) {
      data.taxInfo = taxInfo;
    }

    const note = resolveNote(dto);
    if (note !== undefined) {
      data.note = note;
    }

    return this.prisma.customer.update({
      where: { id },
      data,
    });
  }

  async remove(id: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!customer) {
      throw new NotFoundException('Müşteri bulunamadı.');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.expense.deleteMany({
        where: { trip: { is: { customerId: id } } },
      });
      await tx.invoice.deleteMany({
        where: {
          OR: [{ customerId: id }, { trips: { some: { customerId: id } } }],
        },
      });
      await tx.trip.deleteMany({ where: { customerId: id } });
      await tx.route.deleteMany({ where: { customerId: id } });
      await tx.customerPayment.deleteMany({ where: { customerId: id } });
      return tx.customer.delete({ where: { id } });
    });
  }

  async recordPayment(
    customerId: string,
    dto: RecordCustomerPaymentInput,
    actorId?: string,
  ) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });

    if (!customer) {
      throw new NotFoundException('Müşteri bulunamadı.');
    }

    if (typeof dto.amount !== 'number' || !Number.isFinite(dto.amount) || dto.amount <= 0) {
      throw new BadRequestException('Ödeme tutarı sıfırdan büyük olmalıdır.');
    }

    const paymentDate = parseDateValue(dto.paymentDate, 'ödeme tarihi');
    const note =
      dto.note !== undefined
        ? dto.note?.trim() || null
        : dto.notes?.trim() || null;

    return this.prisma.customerPayment.create({
      data: {
        customerId,
        paymentDate,
        amount: new Prisma.Decimal(dto.amount.toFixed(2)),
        paymentMethod: CustomerPaymentMethod.STANDARD,
        note,
        createdById: actorId ?? null,
      },
    });
  }

  async deletePayment(customerId: string, paymentId: string) {
    const payment = await this.prisma.customerPayment.findFirst({
      where: {
        id: paymentId,
        customerId,
      },
      select: { id: true },
    });

    if (!payment) {
      throw new NotFoundException('Tahsilat kaydı bulunamadı.');
    }

    return this.prisma.customerPayment.delete({ where: { id: paymentId } });
  }

  async listWithBalances(
    query?: Partial<CustomerQueryDto>,
  ): Promise<CustomerWithBalance[]> {
    const where = this.buildSearchWhere(query?.search);

    const customers = await this.prisma.customer.findMany({
      where,
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        normalizedName: true,
        phone: true,
        taxInfo: true,
        note: true,
        createdAt: true,
        updatedAt: true,
        invoices: {
          select: {
            baseAmount: true,
            vatRate: true,
            withholdMode: true,
          },
        },
        trips: {
          where: {
            status: TripStatus.COMPLETED,
            invoice: { is: null },
          },
          select: {
            weightKg: true,
            ratePerKg: true,
            freightAmount: true,
            vatRate: true,
            withholdMode: true,
          },
        },
        payments: {
          select: {
            amount: true,
          },
        },
      },
    });

    return customers.map((customer) => {
      let invoicesKurus = 0;
      for (const invoice of customer.invoices) {
        const calc = calculateFreightAndVat({
          freightAmount: invoice.baseAmount.toString(),
          vatRate: invoice.vatRate,
          withholdMode: toWithholdMode(invoice.withholdMode),
        });
        invoicesKurus += toKurus(calc.netCollectible);
      }

      let uninvoicedTripsKurus = 0;
      for (const trip of customer.trips) {
        const calc = calculateFreightAndVat({
          weightKg: trip.weightKg?.toString() ?? null,
          ratePerKg: trip.ratePerKg?.toString() ?? null,
          freightAmount: trip.freightAmount.toString(),
          vatRate: trip.vatRate,
          withholdMode: toWithholdMode(trip.withholdMode),
        });
        uninvoicedTripsKurus += toKurus(calc.netCollectible);
      }

      let paymentsKurus = 0;
      for (const payment of customer.payments) {
        paymentsKurus += toKurus(Number(payment.amount.toString()));
      }

      const invoicesNet = fromKurus(invoicesKurus);
      const completedUninvoicedTripsNet = fromKurus(uninvoicedTripsKurus);
      const totalCredit = fromKurus(paymentsKurus);
      const totalDebit = fromKurus(invoicesKurus + uninvoicedTripsKurus);
      const balance = calculateCustomerBalance({
        invoicesNet,
        completedUninvoicedTripsNet,
        payments: totalCredit,
      });

      return {
        id: customer.id,
        name: customer.name,
        normalizedName: customer.normalizedName,
        phone: customer.phone,
        taxInfo: customer.taxInfo,
        note: customer.note,
        createdAt: customer.createdAt,
        updatedAt: customer.updatedAt,
        invoicesNet,
        completedUninvoicedTripsNet,
        totalDebit,
        totalCredit,
        balance,
        remainingReceivable: balance,
      };
    });
  }

  async getStatement(
    customerId: string,
    dateRange?: StatementDateRange,
  ): Promise<CustomerStatementResult> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: {
        id: true,
        name: true,
        phone: true,
        taxInfo: true,
        note: true,
      },
    });

    if (!customer) {
      throw new NotFoundException('Müşteri bulunamadı.');
    }

    const rawFrom = dateRange?.dateFrom ?? dateRange?.startDate;
    const rawTo = dateRange?.dateTo ?? dateRange?.endDate;
    const fromDate =
      rawFrom !== undefined ? parseDateValue(rawFrom, 'başlangıç tarihi') : null;
    const toDate =
      rawTo !== undefined ? parseDateValue(rawTo, 'bitiş tarihi', true) : null;

    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException('Başlangıç tarihi bitiş tarihinden sonra olamaz.');
    }

    const [invoices, uninvoicedCompletedTrips, payments] = await Promise.all([
      this.prisma.invoice.findMany({
        where: {
          customerId,
          ...(toDate ? { invoiceDate: { lte: toDate } } : {}),
        },
        select: {
          id: true,
          invoiceDate: true,
          invoiceNo: true,
          baseAmount: true,
          vatRate: true,
          withholdMode: true,
          createdAt: true,
          trips: {
            select: {
              id: true,
              tripNo: true,
              tripDate: true,
              fromLocation: true,
              toLocation: true,
              status: true,
            },
            orderBy: [{ tripDate: 'asc' }, { tripNo: 'asc' }],
          },
        },
      }),
      this.prisma.trip.findMany({
        where: {
          customerId,
          status: TripStatus.COMPLETED,
          invoice: { is: null },
          ...(toDate ? { tripDate: { lte: toDate } } : {}),
        },
        select: {
          id: true,
          tripNo: true,
          tripDate: true,
          fromLocation: true,
          toLocation: true,
          weightKg: true,
          ratePerKg: true,
          freightAmount: true,
          vatRate: true,
          withholdMode: true,
          createdAt: true,
        },
      }),
      this.prisma.customerPayment.findMany({
        where: {
          customerId,
          ...(toDate ? { paymentDate: { lte: toDate } } : {}),
        },
        select: {
          id: true,
          paymentDate: true,
          amount: true,
          paymentMethod: true,
          tripId: true,
          linkedExpenseId: true,
          note: true,
          createdAt: true,
        },
      }),
    ]);

    let openingInvoicesKurus = 0;
    let openingTripsKurus = 0;
    let openingPaymentsKurus = 0;

    let periodInvoicesKurus = 0;
    let periodTripsKurus = 0;
    let periodPaymentsKurus = 0;

    const entries: InternalStatementEntry[] = [];

    for (const invoice of invoices) {
      const calc = calculateFreightAndVat({
        freightAmount: invoice.baseAmount.toString(),
        vatRate: invoice.vatRate,
        withholdMode: toWithholdMode(invoice.withholdMode),
      });
      const debitKurus = toKurus(calc.netCollectible);

      if (fromDate && invoice.invoiceDate.getTime() < fromDate.getTime()) {
        openingInvoicesKurus += debitKurus;
        continue;
      }

      periodInvoicesKurus += debitKurus;
      const linkedTripNos = invoice.trips.map((trip) => trip.tripNo).join(', ');
      entries.push({
        id: invoice.id,
        type: 'INVOICE',
        date: invoice.invoiceDate,
        createdAt: invoice.createdAt,
        referenceNo: invoice.invoiceNo,
        description: linkedTripNos
          ? `Fatura ${invoice.invoiceNo} (${linkedTripNos})`
          : `Fatura ${invoice.invoiceNo}`,
        debitKurus,
        creditKurus: 0,
        baseAmount: calc.baseAmount,
        vatAmount: calc.vatAmount,
        withholdAmount: calc.withholdAmount,
      });
    }

    for (const trip of uninvoicedCompletedTrips) {
      const calc = calculateFreightAndVat({
        weightKg: trip.weightKg?.toString() ?? null,
        ratePerKg: trip.ratePerKg?.toString() ?? null,
        freightAmount: trip.freightAmount.toString(),
        vatRate: trip.vatRate,
        withholdMode: toWithholdMode(trip.withholdMode),
      });
      const debitKurus = toKurus(calc.netCollectible);

      if (fromDate && trip.tripDate.getTime() < fromDate.getTime()) {
        openingTripsKurus += debitKurus;
        continue;
      }

      periodTripsKurus += debitKurus;
      entries.push({
        id: trip.id,
        type: 'TRIP',
        date: trip.tripDate,
        createdAt: trip.createdAt,
        referenceNo: trip.tripNo,
        description: `Sefer ${trip.tripNo} (${trip.fromLocation} - ${trip.toLocation})`,
        debitKurus,
        creditKurus: 0,
        baseAmount: calc.baseAmount,
        vatAmount: calc.vatAmount,
        withholdAmount: calc.withholdAmount,
      });
    }

    for (const payment of payments) {
      const creditKurus = toKurus(Number(payment.amount.toString()));

      if (fromDate && payment.paymentDate.getTime() < fromDate.getTime()) {
        openingPaymentsKurus += creditKurus;
        continue;
      }

      periodPaymentsKurus += creditKurus;
      entries.push({
        id: payment.id,
        type: 'PAYMENT',
        date: payment.paymentDate,
        createdAt: payment.createdAt,
        referenceNo: null,
        description:
          payment.note?.trim() ||
          (payment.paymentMethod === CustomerPaymentMethod.FUEL_OFFSET
            ? 'Yakıt Mahsubu'
            : 'Tahsilat'),
        debitKurus: 0,
        creditKurus,
        paymentMethod: payment.paymentMethod,
        tripId: payment.tripId,
        linkedExpenseId: payment.linkedExpenseId,
      });
    }

    entries.sort((a, b) => {
      const dateDiff = a.date.getTime() - b.date.getTime();
      if (dateDiff !== 0) {
        return dateDiff;
      }
      const typeDiff = ENTRY_TYPE_SORT_ORDER[a.type] - ENTRY_TYPE_SORT_ORDER[b.type];
      if (typeDiff !== 0) {
        return typeDiff;
      }
      const createdDiff = a.createdAt.getTime() - b.createdAt.getTime();
      if (createdDiff !== 0) {
        return createdDiff;
      }
      return a.id.localeCompare(b.id);
    });

    const openingBalance = calculateCustomerBalance({
      invoicesNet: fromKurus(openingInvoicesKurus),
      completedUninvoicedTripsNet: fromKurus(openingTripsKurus),
      payments: fromKurus(openingPaymentsKurus),
    });

    let runningKurus = toKurus(openingBalance);
    const rows: CustomerStatementRow[] = entries.map((entry) => {
      runningKurus += entry.debitKurus - entry.creditKurus;
      return {
        id: entry.id,
        type: entry.type,
        date: entry.date,
        referenceNo: entry.referenceNo,
        description: entry.description,
        debit: fromKurus(entry.debitKurus),
        credit: fromKurus(entry.creditKurus),
        runningBalance: fromKurus(runningKurus),
        ...(entry.baseAmount !== undefined ? { baseAmount: entry.baseAmount } : {}),
        ...(entry.vatAmount !== undefined ? { vatAmount: entry.vatAmount } : {}),
        ...(entry.withholdAmount !== undefined
          ? { withholdAmount: entry.withholdAmount }
          : {}),
        ...(entry.paymentMethod !== undefined
          ? { paymentMethod: entry.paymentMethod }
          : {}),
        ...(entry.tripId !== undefined ? { tripId: entry.tripId } : {}),
        ...(entry.linkedExpenseId !== undefined
          ? { linkedExpenseId: entry.linkedExpenseId }
          : {}),
      };
    });

    const invoicesNet = fromKurus(periodInvoicesKurus);
    const completedUninvoicedTripsNet = fromKurus(periodTripsKurus);
    const totalDebit = fromKurus(periodInvoicesKurus + periodTripsKurus);
    const totalCredit = fromKurus(periodPaymentsKurus);
    const balance = calculateCustomerBalance({
      invoicesNet: fromKurus(openingInvoicesKurus + periodInvoicesKurus),
      completedUninvoicedTripsNet: fromKurus(openingTripsKurus + periodTripsKurus),
      payments: fromKurus(openingPaymentsKurus + periodPaymentsKurus),
    });

    return {
      customer,
      dateRange: {
        from: fromDate,
        to: toDate,
      },
      openingBalance,
      invoicesNet,
      completedUninvoicedTripsNet,
      totalDebit,
      totalCredit,
      balance,
      remainingReceivable: balance,
      rows,
    };
  }

  private buildSearchWhere(search?: string): Prisma.CustomerWhereInput {
    const trimmed = search?.trim();
    if (!trimmed) {
      return {};
    }

    const normalizedSearch = norm(trimmed);
    return {
      OR: [
        { normalizedName: { contains: normalizedSearch } },
        { name: { contains: trimmed, mode: 'insensitive' } },
        { phone: { contains: trimmed, mode: 'insensitive' } },
        { taxInfo: { contains: trimmed, mode: 'insensitive' } },
      ],
    };
  }
}

Injectable()(CustomersService);
if (typeof require === 'function') {
  const { PrismaService: PrismaServiceToken } =
    require('../../prisma/prisma.service') as typeof import('../../prisma/prisma.service');
  Inject(PrismaServiceToken)(CustomersService, undefined, 0);
}
