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
  ExpenseCategory,
  Prisma,
  TripStatus,
} from '@aar/database';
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
    cariType?: CustomerType;
    taxInfo?: string | null;
    note?: string | null;
  };

export type UpdateCustomerInput = Partial<UpdateCustomerDto> & {
  cariType?: CustomerType;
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
  | 'EXPENSE'
  | 'OUTGOING_PAYMENT';

export interface CustomerStatementRow {
  id: string;
  type: StatementEntryType;
  date: Date;
  referenceNo: string | null;
  description: string;
  vehiclePlate: string | null;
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
    cariType: CustomerType;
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
  supplierExpensesTotal: number;
  outgoingPaymentsTotal: number;
  totalDebit: number;
  totalCredit: number;
  balance: number;
  remainingReceivable: number;
  remainingPayable: number;
  rows: CustomerStatementRow[];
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
  supplierExpensesTotal: number;
  outgoingPaymentsTotal: number;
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
  EXPENSE: 2,
  PAYMENT: 3,
  OUTGOING_PAYMENT: 4,
};

const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  [ExpenseCategory.YAKIT]: 'Yakıt',
  [ExpenseCategory.BAKIM_ONARIM]: 'Bakım / Onarım',
  [ExpenseCategory.LASTIK]: 'Lastik',
  [ExpenseCategory.SIGORTA]: 'Sigorta',
  [ExpenseCategory.VERGI_MTV]: 'Vergi / MTV',
  [ExpenseCategory.OGS_HGS]: 'OGS / HGS',
  [ExpenseCategory.MUAYENE]: 'Muayene',
  [ExpenseCategory.TRAFIK_CEZASI]: 'Trafik Cezası',
  [ExpenseCategory.SOFOR_GIDERI]: 'Şoför Gideri',
  [ExpenseCategory.OFIS_GIDERI]: 'Ofis Gideri',
  [ExpenseCategory.KIRA_LEASING]: 'Kira / Leasing',
  [ExpenseCategory.DIGER_GIDER]: 'Diğer Gider',
  [ExpenseCategory.DIGER_GELIR]: 'Diğer Gelir',
};

const ALLOWED_MANUAL_PAYMENT_METHODS: ReadonlySet<CustomerPaymentMethod> =
  new Set<CustomerPaymentMethod>([
    CustomerPaymentMethod.STANDARD,
    CustomerPaymentMethod.NAKIT,
    CustomerPaymentMethod.KREDI_KARTI,
    CustomerPaymentMethod.HAVALE_EFT,
    CustomerPaymentMethod.CARI_MAHSUP,
  ]);

const ALLOWED_PAYMENT_DIRECTIONS: ReadonlySet<CustomerPaymentDirection> =
  new Set<CustomerPaymentDirection>([
    CustomerPaymentDirection.INCOMING,
    CustomerPaymentDirection.OUTGOING,
  ]);

const ISO_DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TR_DATE_ONLY_PATTERN = /^(\d{2})\.(\d{2})\.(\d{4})$/;

function toKurus(amount: number): number {
  return Math.round(amount * 100);
}

function fromKurus(kurus: number): number {
  const value = Math.round(kurus) / 100;
  return Object.is(value, -0) ? 0 : value;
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

function buildUtcDate(
  year: number,
  month: number,
  day: number,
  boundary: 'start' | 'end' | undefined,
  fieldLabel: string,
): Date {
  const hours = boundary === 'end' ? 23 : 0;
  const minutes = boundary === 'end' ? 59 : 0;
  const seconds = boundary === 'end' ? 59 : 0;
  const ms = boundary === 'end' ? 999 : 0;
  const date = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds, ms));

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
  boundary?: 'start' | 'end',
): Date {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new BadRequestException(`Geçersiz ${fieldLabel}.`);
    }
    if (boundary) {
      return buildUtcDate(
        value.getUTCFullYear(),
        value.getUTCMonth() + 1,
        value.getUTCDate(),
        boundary,
        fieldLabel,
      );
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
      boundary,
      fieldLabel,
    );
  }

  const trMatch = TR_DATE_ONLY_PATTERN.exec(trimmed);
  if (trMatch) {
    return buildUtcDate(
      Number(trMatch[3]),
      Number(trMatch[2]),
      Number(trMatch[1]),
      boundary,
      fieldLabel,
    );
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Geçersiz ${fieldLabel}.`);
  }

  if (boundary) {
    return buildUtcDate(
      parsed.getUTCFullYear(),
      parsed.getUTCMonth() + 1,
      parsed.getUTCDate(),
      boundary,
      fieldLabel,
    );
  }

  return parsed;
}

function parseOptionalBoundaryDate(
  value: string | Date | undefined,
  fieldLabel: string,
  boundary: 'start' | 'end',
): Date | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return null;
  }
  return parseDateValue(value, fieldLabel, boundary);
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

function resolveTripPlate(
  plateSnapshot?: string | null,
  vehiclePlate?: string | null,
): string | null {
  const snapshot = plateSnapshot?.trim();
  if (snapshot) {
    return snapshot;
  }
  const plate = vehiclePlate?.trim();
  return plate || null;
}

export class CustomersService {
  private readonly prisma: PrismaService;

  constructor(prisma: PrismaService) {
    this.prisma = prisma;
  }

  async findAll(query?: Partial<CustomerQueryDto>) {
    const where = this.buildFilterWhere(query);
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
        cariType: dto.cariType ?? CustomerType.MUSTERI,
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
      data.cariType = dto.cariType;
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

    const direction = dto.direction ?? CustomerPaymentDirection.INCOMING;
    if (!ALLOWED_PAYMENT_DIRECTIONS.has(direction)) {
      throw new BadRequestException('Geçersiz ödeme yönü.');
    }

    const paymentMethod = dto.paymentMethod ?? CustomerPaymentMethod.STANDARD;
    if (!ALLOWED_MANUAL_PAYMENT_METHODS.has(paymentMethod)) {
      throw new BadRequestException('Geçersiz ödeme yöntemi.');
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
        direction,
        paymentMethod,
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
    const where = this.buildFilterWhere(query);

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
          },
        },
        // Exclude auto-generated trip fuel expenses so FUEL_OFFSET payments are never double-counted.
        supplierExpenses: {
          where: {
            autoSourceType: null,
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
      for (const payment of customer.payments) {
        const amountKurus = toKurus(Number(payment.amount.toString()));
        if (payment.direction === CustomerPaymentDirection.OUTGOING) {
          outgoingPaymentsKurus += amountKurus;
        } else {
          incomingPaymentsKurus += amountKurus;
        }
      }

      let supplierExpensesKurus = 0;
      for (const expense of customer.supplierExpenses) {
        supplierExpensesKurus += toKurus(Number(expense.amount.toString()));
      }

      const invoicesNet = fromKurus(invoicesKurus);
      const completedUninvoicedTripsNet = fromKurus(uninvoicedTripsKurus);
      const supplierExpensesTotal = fromKurus(supplierExpensesKurus);
      const outgoingPaymentsTotal = fromKurus(outgoingPaymentsKurus);
      const totalDebit = fromKurus(
        invoicesKurus + uninvoicedTripsKurus + outgoingPaymentsKurus,
      );
      const totalCredit = fromKurus(incomingPaymentsKurus + supplierExpensesKurus);
      const balance = calculateCustomerBalance({
        invoicesNet,
        completedUninvoicedTripsNet,
        payments: fromKurus(incomingPaymentsKurus),
        supplierExpenses:
          supplierExpensesKurus > 0 ? [supplierExpensesTotal] : undefined,
        outgoingPayments:
          outgoingPaymentsKurus > 0 ? [outgoingPaymentsTotal] : undefined,
      });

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
        invoicesNet,
        completedUninvoicedTripsNet,
        supplierExpensesTotal,
        outgoingPaymentsTotal,
        totalDebit,
        totalCredit,
        balance,
        remainingReceivable: balance > 0 ? balance : 0,
        remainingPayable: balance < 0 ? Math.abs(balance) : 0,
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

    const rawFrom = dateRange?.dateFrom ?? dateRange?.startDate;
    const rawTo = dateRange?.dateTo ?? dateRange?.endDate;
    const fromDate = parseOptionalBoundaryDate(rawFrom, 'başlangıç tarihi', 'start');
    const toDate = parseOptionalBoundaryDate(rawTo, 'bitiş tarihi', 'end');

    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException('Başlangıç tarihi bitiş tarihinden sonra olamaz.');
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
                vehicle: {
                  select: {
                    plate: true,
                  },
                },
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
            weightKg: true,
            ratePerKg: true,
            freightAmount: true,
            vatRate: true,
            withholdMode: true,
            createdAt: true,
            vehicle: {
              select: {
                plate: true,
              },
            },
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
            tripId: true,
            linkedExpenseId: true,
            note: true,
            createdAt: true,
            trip: {
              select: {
                plateSnapshot: true,
                vehicle: {
                  select: {
                    plate: true,
                  },
                },
              },
            },
          },
        }),
        this.prisma.expense.findMany({
          where: {
            cariId: customerId,
            autoSourceType: null,
            ...(toDate ? { expenseDate: { lte: toDate } } : {}),
          },
          select: {
            id: true,
            expenseDate: true,
            category: true,
            invoiceNo: true,
            plateRef: true,
            amount: true,
            vatAmount: true,
            description: true,
            createdAt: true,
            vehicle: {
              select: {
                plate: true,
              },
            },
          },
        }),
      ]);

    let openingInvoicesKurus = 0;
    let openingTripsKurus = 0;
    let openingIncomingPaymentsKurus = 0;
    let openingOutgoingPaymentsKurus = 0;
    let openingSupplierExpensesKurus = 0;

    let periodInvoicesKurus = 0;
    let periodTripsKurus = 0;
    let periodIncomingPaymentsKurus = 0;
    let periodOutgoingPaymentsKurus = 0;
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
      const uniquePlates = Array.from(
        new Set(
          invoice.trips
            .map((trip) => resolveTripPlate(trip.plateSnapshot, trip.vehicle?.plate))
            .filter((plate): plate is string => plate !== null),
        ),
      );
      entries.push({
        id: invoice.id,
        type: 'INVOICE',
        date: invoice.invoiceDate,
        createdAt: invoice.createdAt,
        referenceNo: invoice.invoiceNo,
        description: linkedTripNos
          ? `Fatura ${invoice.invoiceNo} (${linkedTripNos})`
          : `Fatura ${invoice.invoiceNo}`,
        vehiclePlate: uniquePlates.length > 0 ? uniquePlates.join(', ') : null,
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
        vehiclePlate: resolveTripPlate(trip.plateSnapshot, trip.vehicle?.plate),
        debitKurus,
        creditKurus: 0,
        baseAmount: calc.baseAmount,
        vatAmount: calc.vatAmount,
        withholdAmount: calc.withholdAmount,
      });
    }

    for (const payment of payments) {
      const amountKurus = toKurus(Number(payment.amount.toString()));
      const isOutgoing = payment.direction === CustomerPaymentDirection.OUTGOING;

      if (fromDate && payment.paymentDate.getTime() < fromDate.getTime()) {
        if (isOutgoing) {
          openingOutgoingPaymentsKurus += amountKurus;
        } else {
          openingIncomingPaymentsKurus += amountKurus;
        }
        continue;
      }

      const vehiclePlate = resolveTripPlate(
        payment.trip?.plateSnapshot,
        payment.trip?.vehicle?.plate,
      );

      if (isOutgoing) {
        periodOutgoingPaymentsKurus += amountKurus;
        entries.push({
          id: payment.id,
          type: 'OUTGOING_PAYMENT',
          date: payment.paymentDate,
          createdAt: payment.createdAt,
          referenceNo: null,
          description: payment.note?.trim() || 'Ödeme',
          vehiclePlate,
          debitKurus: amountKurus,
          creditKurus: 0,
          paymentMethod: payment.paymentMethod,
          tripId: payment.tripId,
          linkedExpenseId: payment.linkedExpenseId,
        });
      } else {
        periodIncomingPaymentsKurus += amountKurus;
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
          vehiclePlate,
          debitKurus: 0,
          creditKurus: amountKurus,
          paymentMethod: payment.paymentMethod,
          tripId: payment.tripId,
          linkedExpenseId: payment.linkedExpenseId,
        });
      }
    }

    for (const expense of supplierExpenses) {
      const creditKurus = toKurus(Number(expense.amount.toString()));

      if (fromDate && expense.expenseDate.getTime() < fromDate.getTime()) {
        openingSupplierExpensesKurus += creditKurus;
        continue;
      }

      periodSupplierExpensesKurus += creditKurus;
      const categoryLabel = EXPENSE_CATEGORY_LABELS[expense.category] ?? expense.category;
      const trimmedInvoiceNo = expense.invoiceNo?.trim() || null;
      const trimmedNote = expense.description?.trim() || null;
      const description = trimmedInvoiceNo
        ? `Gider Faturası - ${categoryLabel} (${trimmedInvoiceNo})`
        : trimmedNote
          ? `Gider Faturası - ${categoryLabel} (${trimmedNote})`
          : `Gider Faturası - ${categoryLabel}`;

      entries.push({
        id: expense.id,
        type: 'EXPENSE',
        date: expense.expenseDate,
        createdAt: expense.createdAt,
        referenceNo: trimmedInvoiceNo,
        description,
        vehiclePlate: resolveTripPlate(expense.plateRef, expense.vehicle?.plate),
        debitKurus: 0,
        creditKurus,
        vatAmount: Number(expense.vatAmount.toString()),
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
      payments: fromKurus(openingIncomingPaymentsKurus),
      supplierExpenses:
        openingSupplierExpensesKurus > 0
          ? [fromKurus(openingSupplierExpensesKurus)]
          : undefined,
      outgoingPayments:
        openingOutgoingPaymentsKurus > 0
          ? [fromKurus(openingOutgoingPaymentsKurus)]
          : undefined,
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
        vehiclePlate: entry.vehiclePlate,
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
    const supplierExpensesTotal = fromKurus(periodSupplierExpensesKurus);
    const outgoingPaymentsTotal = fromKurus(periodOutgoingPaymentsKurus);
    const totalDebit = fromKurus(
      periodInvoicesKurus + periodTripsKurus + periodOutgoingPaymentsKurus,
    );
    const totalCredit = fromKurus(
      periodIncomingPaymentsKurus + periodSupplierExpensesKurus,
    );

    const totalSupplierExpensesKurus =
      openingSupplierExpensesKurus + periodSupplierExpensesKurus;
    const totalOutgoingPaymentsKurus =
      openingOutgoingPaymentsKurus + periodOutgoingPaymentsKurus;

    const balance = calculateCustomerBalance({
      invoicesNet: fromKurus(openingInvoicesKurus + periodInvoicesKurus),
      completedUninvoicedTripsNet: fromKurus(openingTripsKurus + periodTripsKurus),
      payments: fromKurus(openingIncomingPaymentsKurus + periodIncomingPaymentsKurus),
      supplierExpenses:
        totalSupplierExpensesKurus > 0
          ? [fromKurus(totalSupplierExpensesKurus)]
          : undefined,
      outgoingPayments:
        totalOutgoingPaymentsKurus > 0
          ? [fromKurus(totalOutgoingPaymentsKurus)]
          : undefined,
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
      supplierExpensesTotal,
      outgoingPaymentsTotal,
      totalDebit,
      totalCredit,
      balance,
      remainingReceivable: balance > 0 ? balance : 0,
      remainingPayable: balance < 0 ? Math.abs(balance) : 0,
      rows,
    };
  }

  private buildFilterWhere(
    query?: Partial<CustomerQueryDto>,
  ): Prisma.CustomerWhereInput {
    const conditions: Prisma.CustomerWhereInput[] = [];

    const trimmedSearch = query?.search?.trim();
    if (trimmedSearch) {
      const normalizedSearch = norm(trimmedSearch);
      conditions.push({
        OR: [
          { normalizedName: { contains: normalizedSearch } },
          { name: { contains: trimmedSearch, mode: 'insensitive' } },
          { phone: { contains: trimmedSearch, mode: 'insensitive' } },
          { taxInfo: { contains: trimmedSearch, mode: 'insensitive' } },
        ],
      });
    }

    if (query?.cariType === CustomerType.MUSTERI) {
      conditions.push({
        cariType: {
          in: [CustomerType.MUSTERI, CustomerType.MUSTERI_TEDARIKCI],
        },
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
      return conditions[0] ?? {};
    }
    return { AND: conditions };
  }
}

Injectable()(CustomersService);
if (typeof require === 'function') {
  const { PrismaService: PrismaServiceToken } =
    require('../../prisma/prisma.service') as typeof import('../../prisma/prisma.service');
  Inject(PrismaServiceToken)(CustomersService, undefined, 0);
}
