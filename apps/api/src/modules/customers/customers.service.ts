import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CustomerPaymentDirection,
  CustomerPaymentMethod,
  CustomerType,
  ExpenseType,
  Prisma,
  TripStatus,
} from '@aar/database';
import {
  calculateCustomerBalance,
  calculateCustomerBalanceBreakdown,
  calculateFreightAndVat,
  norm,
  WithholdMode,
  type CreateCustomerDto,
  type CreateCustomerPaymentDto,
  type CustomerQueryDto,
  type UpdateCustomerDto,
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

export type StatementEntryType =
  | 'INVOICE'
  | 'TRIP'
  | 'PAYMENT'
  | 'FUEL_OFFSET'
  | 'SUPPLIER_EXPENSE'
  | 'OUTGOING_PAYMENT';

export interface CustomerStatementRow {
  id: string;
  type: StatementEntryType;
  entryType: StatementEntryType;
  date: Date;
  referenceNo: string | null;
  documentNo: string | null;
  description: string;
  vehiclePlate: string | null;
  paymentMethod: CustomerPaymentMethod | null;
  debit: number;
  credit: number;
  runningBalance: number;
  balance: number;
  baseAmount?: number;
  vatAmount?: number;
  withholdAmount?: number;
}

export interface CustomerStatementResult {
  customer: {
    id: string;
    name: string;
    cariType: CustomerType;
    phone: string | null;
    taxInfo: string | null;
    note: string | null;
  };
  customerId: string;
  customerName: string;
  cariType: CustomerType;
  taxNumber: string | null;
  periodStart: string | null;
  periodEnd: string | null;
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
  closingBalance: number;
  remainingReceivable: number;
  remainingPayable: number;
  rows: CustomerStatementRow[];
  entries: CustomerStatementRow[];
}

export interface CustomerWithBalance {
  id: string;
  name: string;
  normalizedName: string;
  cariType: CustomerType;
  phone: string | null;
  taxInfo: string | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
  invoicesNet: number;
  completedUninvoicedTripsNet: number;
  outgoingPaymentsTotal: number;
  supplierExpensesTotal: number;
  fuelOffsetsTotal: number;
  totalDebit: number;
  totalCredit: number;
  balance: number;
  remainingReceivable: number;
  remainingPayable: number;
}

interface InternalStatementEntry {
  id: string;
  type: StatementEntryType;
  date: Date;
  createdAt: Date;
  referenceNo: string | null;
  description: string;
  vehiclePlate: string | null;
  paymentMethod: CustomerPaymentMethod | null;
  debitKurus: number;
  creditKurus: number;
  baseAmount?: number;
  vatAmount?: number;
  withholdAmount?: number;
}

const ENTRY_TYPE_SORT_ORDER: Record<StatementEntryType, number> = {
  INVOICE: 0,
  TRIP: 1,
  SUPPLIER_EXPENSE: 2,
  FUEL_OFFSET: 3,
  PAYMENT: 4,
  OUTGOING_PAYMENT: 5,
};

const ISO_DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TR_DATE_ONLY_PATTERN = /^(\d{2})\.(\d{2})\.(\d{4})$/;

const SUPPLIER_EXPENSE_AUTO_SOURCE_FILTER: Prisma.ExpenseWhereInput = {
  OR: [{ autoSource: null }, { autoSource: { not: 'TRIP_FUEL' } }],
};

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

function toCustomerType(raw: string): CustomerType {
  if (raw === CustomerType.MUSTERI) {
    return CustomerType.MUSTERI;
  }
  if (raw === CustomerType.TEDARIKCI) {
    return CustomerType.TEDARIKCI;
  }
  if (raw === CustomerType.MUSTERI_TEDARIKCI) {
    return CustomerType.MUSTERI_TEDARIKCI;
  }
  throw new BadRequestException('Geçersiz cari tipi.');
}

function toPaymentDirection(
  raw: string | null | undefined,
): CustomerPaymentDirection {
  if (!raw || raw === CustomerPaymentDirection.INCOMING) {
    return CustomerPaymentDirection.INCOMING;
  }
  if (raw === CustomerPaymentDirection.OUTGOING) {
    return CustomerPaymentDirection.OUTGOING;
  }
  throw new BadRequestException('Geçersiz ödeme yönü.');
}

function toPaymentMethod(
  raw: string | null | undefined,
): CustomerPaymentMethod | null {
  if (!raw) {
    return null;
  }
  switch (raw) {
    case CustomerPaymentMethod.NAKIT:
    case 'CASH':
      return CustomerPaymentMethod.NAKIT;
    case CustomerPaymentMethod.KREDI_KARTI:
      return CustomerPaymentMethod.KREDI_KARTI;
    case CustomerPaymentMethod.HAVALE_EFT:
    case 'BANK_TRANSFER':
      return CustomerPaymentMethod.HAVALE_EFT;
    case CustomerPaymentMethod.CARI_MAHSUP:
      return CustomerPaymentMethod.CARI_MAHSUP;
    default:
      return null;
  }
}

function buildUtcDate(
  year: number,
  month: number,
  day: number,
  endOfDay: boolean,
  fieldLabel: string,
): Date {
  const date = endOfDay
    ? new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999))
    : new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));

  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new BadRequestException(`Geçersiz ${fieldLabel}.`);
  }

  return date;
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

  const isoMatch = ISO_DATE_ONLY_PATTERN.exec(trimmed);
  if (isoMatch) {
    return buildUtcDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3]),
      endOfDayIfDateOnly,
      fieldLabel,
    );
  }

  const trMatch = TR_DATE_ONLY_PATTERN.exec(trimmed);
  if (trMatch) {
    return buildUtcDate(
      Number(trMatch[3]),
      Number(trMatch[2]),
      Number(trMatch[1]),
      endOfDayIfDateOnly,
      fieldLabel,
    );
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Geçersiz ${fieldLabel}.`);
  }
  return parsed;
}

function normalizeOptionalDateInput(
  value: string | Date | undefined,
): string | Date | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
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

function resolveInvoicePlate(
  trips: ReadonlyArray<{
    plateSnapshot: string | null;
    vehicle: { plate: string } | null;
  }>,
): string | null {
  const plates = new Set<string>();
  for (const trip of trips) {
    const plate = trip.plateSnapshot?.trim() || trip.vehicle?.plate?.trim();
    if (plate) {
      plates.add(plate);
    }
  }
  return plates.size > 0 ? Array.from(plates).join(', ') : null;
}

export class CustomersService {
  private readonly prisma: PrismaService;

  constructor(prisma: PrismaService) {
    this.prisma = prisma;
  }

  async findAll(query?: Partial<CustomerQueryDto>) {
    const where = this.buildCustomerWhere(query);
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
        cariType: dto.cariType
          ? toCustomerType(dto.cariType)
          : CustomerType.MUSTERI,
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

    if (dto.cariType !== undefined) {
      data.cariType = toCustomerType(dto.cariType);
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

    if (
      typeof dto.amount !== 'number' ||
      !Number.isFinite(dto.amount) ||
      dto.amount <= 0
    ) {
      throw new BadRequestException('Ödeme tutarı sıfırdan büyük olmalıdır.');
    }

    const paymentDate = parseDateValue(dto.paymentDate, 'ödeme tarihi');
    const direction = toPaymentDirection(dto.direction);
    const paymentMethod = toPaymentMethod(dto.paymentMethod);
    const referenceNo = dto.referenceNo?.trim() || null;
    const note =
      dto.note !== undefined
        ? dto.note?.trim() || null
        : dto.notes?.trim() || null;

    return this.prisma.customerPayment.create({
      data: {
        customerId,
        paymentDate,
        amount: new Prisma.Decimal(dto.amount.toFixed(2)),
        direction,
        paymentMethod,
        referenceNo,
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

  async findAllWithBalances(
    query?: Partial<CustomerQueryDto>,
  ): Promise<CustomerWithBalance[]> {
    return this.listWithBalances(query);
  }

  async listWithBalances(
    query?: Partial<CustomerQueryDto>,
  ): Promise<CustomerWithBalance[]> {
    const where = this.buildCustomerWhere(query);

    const customers = await this.prisma.customer.findMany({
      where,
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        normalizedName: true,
        cariType: true,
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
            direction: true,
            sourceTripId: true,
          },
        },
        expenses: {
          where: {
            type: ExpenseType.EXPENSE,
            ...SUPPLIER_EXPENSE_AUTO_SOURCE_FILTER,
          },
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

      let incomingPaymentsKurus = 0;
      let outgoingPaymentsKurus = 0;
      let fuelOffsetsKurus = 0;
      for (const payment of customer.payments) {
        const amountKurus = toKurus(Number(payment.amount.toString()));
        if (payment.sourceTripId !== null) {
          fuelOffsetsKurus += amountKurus;
        } else if (payment.direction === CustomerPaymentDirection.OUTGOING) {
          outgoingPaymentsKurus += amountKurus;
        } else {
          incomingPaymentsKurus += amountKurus;
        }
      }

      let supplierExpensesKurus = 0;
      for (const expense of customer.expenses) {
        supplierExpensesKurus += toKurus(Number(expense.amount.toString()));
      }

      const breakdown = calculateCustomerBalanceBreakdown({
        invoicesNet: fromKurus(invoicesKurus),
        completedUninvoicedTripsNet: fromKurus(uninvoicedTripsKurus),
        payments: fromKurus(incomingPaymentsKurus),
        outgoingPayments: [fromKurus(outgoingPaymentsKurus)],
        fuelOffsets: [fromKurus(fuelOffsetsKurus)],
        supplierExpenses: [fromKurus(supplierExpensesKurus)],
      });

      const totalDebit = fromKurus(
        invoicesKurus + uninvoicedTripsKurus + outgoingPaymentsKurus,
      );
      const totalCredit = fromKurus(
        incomingPaymentsKurus + fuelOffsetsKurus + supplierExpensesKurus,
      );

      return {
        id: customer.id,
        name: customer.name,
        normalizedName: customer.normalizedName,
        cariType: customer.cariType,
        phone: customer.phone,
        taxInfo: customer.taxInfo,
        note: customer.note,
        createdAt: customer.createdAt,
        updatedAt: customer.updatedAt,
        invoicesNet: breakdown.invoicesNet,
        completedUninvoicedTripsNet: breakdown.completedUninvoicedTripsNet,
        outgoingPaymentsTotal: breakdown.outgoingPaymentsTotal,
        supplierExpensesTotal: breakdown.supplierExpensesTotal,
        fuelOffsetsTotal: breakdown.fuelOffsetsTotal,
        totalDebit,
        totalCredit,
        balance: breakdown.balance,
        remainingReceivable: breakdown.remainingReceivable,
        remainingPayable: breakdown.remainingPayable,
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
        cariType: true,
        phone: true,
        taxInfo: true,
        note: true,
      },
    });

    if (!customer) {
      throw new NotFoundException('Müşteri bulunamadı.');
    }

    const rawFrom = normalizeOptionalDateInput(
      dateRange?.dateFrom ?? dateRange?.startDate,
    );
    const rawTo = normalizeOptionalDateInput(
      dateRange?.dateTo ?? dateRange?.endDate,
    );
    const fromDate =
      rawFrom !== undefined
        ? parseDateValue(rawFrom, 'başlangıç tarihi', false)
        : null;
    const toDate =
      rawTo !== undefined ? parseDateValue(rawTo, 'bitiş tarihi', true) : null;

    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException(
        'Başlangıç tarihi bitiş tarihinden sonra olamaz.',
      );
    }

    const [invoices, uninvoicedCompletedTrips, payments, supplierExpenses] =
      await Promise.all([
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
                plateSnapshot: true,
                vehicle: { select: { plate: true } },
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
            plateSnapshot: true,
            vehicle: { select: { plate: true } },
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
            direction: true,
            paymentMethod: true,
            referenceNo: true,
            sourceTripId: true,
            note: true,
            createdAt: true,
            sourceTrip: {
              select: {
                tripNo: true,
                plateSnapshot: true,
                fuelReceiptNo: true,
                vehicle: { select: { plate: true } },
              },
            },
            sourceExpense: {
              select: {
                invoiceNo: true,
                plateRef: true,
                vehicle: { select: { plate: true } },
              },
            },
          },
        }),
        this.prisma.expense.findMany({
          where: {
            cariId: customerId,
            type: ExpenseType.EXPENSE,
            ...SUPPLIER_EXPENSE_AUTO_SOURCE_FILTER,
            ...(toDate ? { expenseDate: { lte: toDate } } : {}),
          },
          select: {
            id: true,
            expenseDate: true,
            category: true,
            plateRef: true,
            vehicle: { select: { plate: true } },
            invoiceNo: true,
            amount: true,
            description: true,
            paymentMethod: true,
            createdAt: true,
          },
        }),
      ]);

    let openingInvoicesKurus = 0;
    let openingTripsKurus = 0;
    let openingOutgoingPaymentsKurus = 0;
    let openingPaymentsKurus = 0;
    let openingFuelOffsetsKurus = 0;
    let openingSupplierExpensesKurus = 0;

    let periodInvoicesKurus = 0;
    let periodTripsKurus = 0;
    let periodOutgoingPaymentsKurus = 0;
    let periodPaymentsKurus = 0;
    let periodFuelOffsetsKurus = 0;
    let periodSupplierExpensesKurus = 0;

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
        vehiclePlate: resolveInvoicePlate(invoice.trips),
        paymentMethod: null,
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
        vehiclePlate:
          trip.plateSnapshot?.trim() || trip.vehicle?.plate?.trim() || null,
        paymentMethod: null,
        debitKurus,
        creditKurus: 0,
        baseAmount: calc.baseAmount,
        vatAmount: calc.vatAmount,
        withholdAmount: calc.withholdAmount,
      });
    }

    for (const payment of payments) {
      const amountKurus = toKurus(Number(payment.amount.toString()));
      const isBeforeRange =
        fromDate !== null && payment.paymentDate.getTime() < fromDate.getTime();

      if (payment.sourceTripId !== null) {
        if (isBeforeRange) {
          openingFuelOffsetsKurus += amountKurus;
          continue;
        }
        periodFuelOffsetsKurus += amountKurus;
        const tripNo = payment.sourceTrip?.tripNo;
        entries.push({
          id: payment.id,
          type: 'FUEL_OFFSET',
          date: payment.paymentDate,
          createdAt: payment.createdAt,
          referenceNo:
            payment.referenceNo?.trim() ||
            payment.sourceTrip?.fuelReceiptNo?.trim() ||
            tripNo ||
            null,
          description:
            payment.note?.trim() ||
            (tripNo ? `Yakıt Mahsubu (${tripNo})` : 'Yakıt Mahsubu'),
          vehiclePlate:
            payment.sourceTrip?.plateSnapshot?.trim() ||
            payment.sourceTrip?.vehicle?.plate?.trim() ||
            null,
          paymentMethod: payment.paymentMethod,
          debitKurus: 0,
          creditKurus: amountKurus,
        });
        continue;
      }

      if (payment.direction === CustomerPaymentDirection.OUTGOING) {
        if (isBeforeRange) {
          openingOutgoingPaymentsKurus += amountKurus;
          continue;
        }
        periodOutgoingPaymentsKurus += amountKurus;
        entries.push({
          id: payment.id,
          type: 'OUTGOING_PAYMENT',
          date: payment.paymentDate,
          createdAt: payment.createdAt,
          referenceNo:
            payment.referenceNo?.trim() ||
            payment.sourceExpense?.invoiceNo?.trim() ||
            null,
          description: payment.note?.trim() || 'Tedarikçi Ödemesi',
          vehiclePlate:
            payment.sourceExpense?.plateRef?.trim() ||
            payment.sourceExpense?.vehicle?.plate?.trim() ||
            null,
          paymentMethod: payment.paymentMethod,
          debitKurus: amountKurus,
          creditKurus: 0,
        });
        continue;
      }

      if (isBeforeRange) {
        openingPaymentsKurus += amountKurus;
        continue;
      }
      periodPaymentsKurus += amountKurus;
      entries.push({
        id: payment.id,
        type: 'PAYMENT',
        date: payment.paymentDate,
        createdAt: payment.createdAt,
        referenceNo: payment.referenceNo?.trim() || null,
        description: payment.note?.trim() || 'Tahsilat',
        vehiclePlate: null,
        paymentMethod: payment.paymentMethod,
        debitKurus: 0,
        creditKurus: amountKurus,
      });
    }

    for (const expense of supplierExpenses) {
      const creditKurus = toKurus(Number(expense.amount.toString()));

      if (fromDate && expense.expenseDate.getTime() < fromDate.getTime()) {
        openingSupplierExpensesKurus += creditKurus;
        continue;
      }

      periodSupplierExpensesKurus += creditKurus;
      entries.push({
        id: expense.id,
        type: 'SUPPLIER_EXPENSE',
        date: expense.expenseDate,
        createdAt: expense.createdAt,
        referenceNo: expense.invoiceNo?.trim() || null,
        description:
          expense.description?.trim() || `Tedarikçi Gideri (${expense.category})`,
        vehiclePlate:
          expense.plateRef?.trim() || expense.vehicle?.plate?.trim() || null,
        paymentMethod: expense.paymentMethod,
        debitKurus: 0,
        creditKurus,
      });
    }

    entries.sort((a, b) => {
      const dateDiff = a.date.getTime() - b.date.getTime();
      if (dateDiff !== 0) {
        return dateDiff;
      }
      const typeDiff =
        ENTRY_TYPE_SORT_ORDER[a.type] - ENTRY_TYPE_SORT_ORDER[b.type];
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
      outgoingPayments: [fromKurus(openingOutgoingPaymentsKurus)],
      fuelOffsets: [fromKurus(openingFuelOffsetsKurus)],
      supplierExpenses: [fromKurus(openingSupplierExpensesKurus)],
    });

    let runningKurus = toKurus(openingBalance);
    const rows: CustomerStatementRow[] = entries.map((entry) => {
      runningKurus += entry.debitKurus - entry.creditKurus;
      const runningBalance = fromKurus(runningKurus);
      return {
        id: entry.id,
        type: entry.type,
        entryType: entry.type,
        date: entry.date,
        referenceNo: entry.referenceNo,
        documentNo: entry.referenceNo,
        description: entry.description,
        vehiclePlate: entry.vehiclePlate,
        paymentMethod: entry.paymentMethod,
        debit: fromKurus(entry.debitKurus),
        credit: fromKurus(entry.creditKurus),
        runningBalance,
        balance: runningBalance,
        ...(entry.baseAmount !== undefined ? { baseAmount: entry.baseAmount } : {}),
        ...(entry.vatAmount !== undefined ? { vatAmount: entry.vatAmount } : {}),
        ...(entry.withholdAmount !== undefined
          ? { withholdAmount: entry.withholdAmount }
          : {}),
      };
    });

    const invoicesNet = fromKurus(periodInvoicesKurus);
    const completedUninvoicedTripsNet = fromKurus(periodTripsKurus);
    const totalDebit = fromKurus(
      periodInvoicesKurus + periodTripsKurus + periodOutgoingPaymentsKurus,
    );
    const totalCredit = fromKurus(
      periodPaymentsKurus + periodFuelOffsetsKurus + periodSupplierExpensesKurus,
    );
    const closingBreakdown = calculateCustomerBalanceBreakdown({
      invoicesNet: fromKurus(openingInvoicesKurus + periodInvoicesKurus),
      completedUninvoicedTripsNet: fromKurus(
        openingTripsKurus + periodTripsKurus,
      ),
      payments: fromKurus(openingPaymentsKurus + periodPaymentsKurus),
      outgoingPayments: [
        fromKurus(openingOutgoingPaymentsKurus + periodOutgoingPaymentsKurus),
      ],
      fuelOffsets: [
        fromKurus(openingFuelOffsetsKurus + periodFuelOffsetsKurus),
      ],
      supplierExpenses: [
        fromKurus(openingSupplierExpensesKurus + periodSupplierExpensesKurus),
      ],
    });

    return {
      customer,
      customerId: customer.id,
      customerName: customer.name,
      cariType: customer.cariType,
      taxNumber: customer.taxInfo,
      periodStart: fromDate ? fromDate.toISOString() : null,
      periodEnd: toDate ? toDate.toISOString() : null,
      dateRange: {
        from: fromDate,
        to: toDate,
      },
      openingBalance,
      invoicesNet,
      completedUninvoicedTripsNet,
      totalDebit,
      totalCredit,
      balance: closingBreakdown.balance,
      closingBalance: closingBreakdown.balance,
      remainingReceivable: closingBreakdown.remainingReceivable,
      remainingPayable: closingBreakdown.remainingPayable,
      rows,
      entries: rows,
    };
  }

  private buildCustomerWhere(
    query?: Partial<CustomerQueryDto>,
  ): Prisma.CustomerWhereInput {
    const conditions: Prisma.CustomerWhereInput[] = [];
    const trimmed = query?.search?.trim();
    if (trimmed) {
      const normalizedSearch = norm(trimmed);
      conditions.push({
        OR: [
          { normalizedName: { contains: normalizedSearch } },
          { name: { contains: trimmed, mode: 'insensitive' } },
          { phone: { contains: trimmed, mode: 'insensitive' } },
          { taxInfo: { contains: trimmed, mode: 'insensitive' } },
        ],
      });
    }

    if (query?.cariType === CustomerType.MUSTERI) {
      conditions.push({
        cariType: { in: [CustomerType.MUSTERI, CustomerType.MUSTERI_TEDARIKCI] },
      });
    } else if (query?.cariType === CustomerType.TEDARIKCI) {
      conditions.push({
        cariType: {
          in: [CustomerType.TEDARIKCI, CustomerType.MUSTERI_TEDARIKCI],
        },
      });
    } else if (query?.cariType === CustomerType.MUSTERI_TEDARIKCI) {
      conditions.push({
        cariType: CustomerType.MUSTERI_TEDARIKCI,
      });
    }

    if (conditions.length === 0) {
      return {};
    }
    if (conditions.length === 1) {
      return conditions[0]!;
    }
    return { AND: conditions };
  }
}

Injectable()(CustomersService);
if (typeof require === 'function') {
  const prismaModule = require('../../prisma/prisma.service') as {
    PrismaService: typeof import('../../prisma/prisma.service').PrismaService;
  };
  Inject(prismaModule.PrismaService)(CustomersService, undefined, 0);
}
