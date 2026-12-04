import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PaymentStatusLabel,
  Prisma,
  TripStatus as PrismaTripStatus,
} from '@aar/database';
import {
  VAT_RATES,
  WithholdMode,
  calculateFreightAndVat,
  norm,
  type CreateInvoiceDto,
  type InvoicePaymentStatus,
  type InvoiceQueryDto,
  type UpdateInvoiceDto,
} from '@aar/shared-domain';
import { PrismaService } from '../../prisma/prisma.service';

export type WithholdModeInput = WithholdMode | Uppercase<WithholdMode>;
export type InvoicePaymentStatusInput =
  | PaymentStatusLabel
  | InvoicePaymentStatus;

export type CreateInvoiceInput = Omit<
  CreateInvoiceDto,
  'tripIds' | 'vatRate' | 'withholdMode' | 'paymentStatus'
> & {
  tripId?: string | null;
  tripQuery?: string | null;
  tripIds?: string[];
  vatRate?: CreateInvoiceDto['vatRate'];
  withholdMode?: WithholdModeInput;
  paymentStatus?: InvoicePaymentStatusInput;
  paymentStatusLabel?: InvoicePaymentStatusInput;
};

export type UpdateInvoiceInput = Omit<
  UpdateInvoiceDto,
  'tripIds' | 'withholdMode' | 'paymentStatus'
> & {
  tripId?: string | null;
  tripQuery?: string | null;
  tripIds?: Array<string | null> | null;
  withholdMode?: WithholdModeInput;
  paymentStatus?: InvoicePaymentStatusInput;
  paymentStatusLabel?: InvoicePaymentStatusInput;
};

export type InvoiceQueryInput = Omit<
  InvoiceQueryDto,
  'paymentStatus' | 'page' | 'limit'
> & {
  tripId?: string;
  paymentStatus?: InvoicePaymentStatusInput;
  paymentStatusLabel?: InvoicePaymentStatusInput;
  page?: number;
  limit?: number;
};

const INVOICE_INCLUDE = {
  customer: {
    select: { id: true, name: true },
  },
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
} satisfies Prisma.InvoiceInclude;

type InvoiceWithRelations = Prisma.InvoiceGetPayload<{
  include: typeof INVOICE_INCLUDE;
}>;

export interface InvoiceTripSummary {
  id: string;
  tripNo: string;
  tripDate: Date;
  fromLocation: string;
  toLocation: string;
  status: PrismaTripStatus;
}

export interface InvoiceResponse {
  id: string;
  invoiceDate: Date;
  invoiceNo: string;
  normalizedNo: string;
  customerId: string;
  customerName: string;
  tripId: string | null;
  tripIds: string[];
  baseAmount: number;
  vatRate: number;
  withholdMode: WithholdMode;
  paymentStatusLabel: PaymentStatusLabel;
  paymentStatus: PaymentStatusLabel;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  customer: { id: string; name: string };
  trip: InvoiceTripSummary | null;
  trips: InvoiceTripSummary[];
  vatAmount: number;
  grossTotal: number;
  withholdRate: number;
  withholdAmount: number;
  netCollectible: number;
  paidAmount: number;
  remainingAmount: number;
}

export interface PaginatedInvoicesResponse {
  items: InvoiceResponse[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FULL_TRIP_NO_PATTERN = /^NK-(\d{4})-(\d{1,6})$/i;
const PREFIXLESS_TRIP_NO_PATTERN = /^(\d{4})-(\d{1,6})$/;
const SIX_DIGIT_SUFFIX_PATTERN = /^\d{6}$/;

function parseInvoiceDate(value: string): Date {
  const trimmed = value.trim();
  const parsed = DATE_ONLY_PATTERN.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000Z`)
    : new Date(trimmed);

  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException('Geçerli bir fatura tarihi giriniz.');
  }
  return parsed;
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

function mapPaymentStatus(
  status?: InvoicePaymentStatusInput,
): PaymentStatusLabel {
  if (!status) {
    return PaymentStatusLabel.UNPAID;
  }

  switch (status) {
    case 'UNPAID':
    case 'OVERDUE':
      return PaymentStatusLabel.UNPAID;
    case 'PARTIAL':
      return PaymentStatusLabel.PARTIAL;
    case 'PAID':
      return PaymentStatusLabel.PAID;
    default:
      throw new BadRequestException('Geçersiz ödeme durumu.');
  }
}

function enrichInvoice(invoice: InvoiceWithRelations): InvoiceResponse {
  const withholdMode = normalizeWithholdMode(invoice.withholdMode);
  const calc = calculateFreightAndVat({
    freightAmount: invoice.baseAmount.toString(),
    vatRate: invoice.vatRate,
    withholdMode,
  });

  const isPaid = invoice.paymentStatusLabel === PaymentStatusLabel.PAID;
  const firstTrip = invoice.trips[0] ?? null;

  return {
    id: invoice.id,
    invoiceDate: invoice.invoiceDate,
    invoiceNo: invoice.invoiceNo,
    normalizedNo: invoice.normalizedNo,
    customerId: invoice.customerId,
    customerName: invoice.customer.name,
    tripId: firstTrip?.id ?? null,
    tripIds: invoice.trips.map((trip) => trip.id),
    baseAmount: calc.baseAmount,
    vatRate: invoice.vatRate,
    withholdMode,
    paymentStatusLabel: invoice.paymentStatusLabel,
    paymentStatus: invoice.paymentStatusLabel,
    createdById: invoice.createdById,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
    customer: invoice.customer,
    trip: firstTrip,
    trips: invoice.trips,
    vatAmount: calc.vatAmount,
    grossTotal: calc.grossTotal,
    withholdRate: calc.withholdRate,
    withholdAmount: calc.withholdAmount,
    netCollectible: calc.netCollectible,
    paidAmount: isPaid ? calc.netCollectible : 0,
    remainingAmount: isPaid ? 0 : calc.netCollectible,
  };
}

function extractTripReferences(dto: {
  tripId?: string | null;
  tripQuery?: string | null;
  tripIds?: Array<string | null> | null;
}): { provided: boolean; values: string[] } {
  const provided =
    dto.tripIds !== undefined ||
    dto.tripId !== undefined ||
    dto.tripQuery !== undefined;

  if (!provided) {
    return { provided: false, values: [] };
  }

  const rawValues: string[] = [];

  if (Array.isArray(dto.tripIds)) {
    for (const item of dto.tripIds) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed.length > 0) {
          rawValues.push(trimmed);
        }
      }
    }
  }

  if (typeof dto.tripId === 'string') {
    const trimmed = dto.tripId.trim();
    if (trimmed.length > 0) {
      rawValues.push(trimmed);
    }
  }

  if (typeof dto.tripQuery === 'string') {
    const trimmed = dto.tripQuery.trim();
    if (trimmed.length > 0) {
      rawValues.push(trimmed);
    }
  }

  const seen = new Set<string>();
  const values: string[] = [];
  for (const value of rawValues) {
    const key = value.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      values.push(value);
    }
  }

  return { provided: true, values };
}

function handleUniqueConstraintError(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    const target = error.meta?.['target'];
    const targetList = Array.isArray(target)
      ? target.map(String)
      : typeof target === 'string'
        ? [target]
        : [];

    if (
      targetList.some(
        (field) => field === 'trip_id' || field === 'tripId',
      )
    ) {
      throw new BadRequestException('Bu sefer zaten başka bir faturaya bağlı.');
    }

    if (
      targetList.some(
        (field) => field === 'normalized_no' || field === 'normalizedNo',
      )
    ) {
      throw new ConflictException('Bu fatura numarası zaten kayıtlı.');
    }
  }

  throw error;
}

@Injectable()
export class InvoicesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    dto: CreateInvoiceInput,
    createdById?: string,
  ): Promise<InvoiceResponse> {
    const invoiceNo = dto.invoiceNo.trim();
    if (!invoiceNo) {
      throw new BadRequestException('Fatura numarası zorunludur.');
    }
    const normalizedNo = norm(invoiceNo);
    const invoiceDate = parseInvoiceDate(dto.invoiceDate);

    const vatRate = dto.vatRate ?? 20;
    assertValidVatRate(vatRate);

    const withholdMode = normalizeWithholdMode(dto.withholdMode);
    const paymentStatusLabel = mapPaymentStatus(
      dto.paymentStatusLabel ?? dto.paymentStatus,
    );

    if (dto.baseAmount < 0) {
      throw new BadRequestException('Matrah tutarı negatif olamaz.');
    }

    const calc = calculateFreightAndVat({
      freightAmount: dto.baseAmount,
      vatRate,
      withholdMode,
    });

    const tripRefs = extractTripReferences(dto);

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const duplicate = await tx.invoice.findUnique({
          where: { normalizedNo },
          select: { id: true },
        });
        if (duplicate) {
          throw new ConflictException('Bu fatura numarası zaten kayıtlı.');
        }

        const customer = await tx.customer.findUnique({
          where: { id: dto.customerId },
          select: { id: true },
        });
        if (!customer) {
          throw new NotFoundException('Müşteri bulunamadı.');
        }

        const resolvedTripIds = await this.resolveAndValidateTrips(
          tx,
          tripRefs.values,
          dto.customerId,
        );

        return tx.invoice.create({
          data: {
            invoiceDate,
            invoiceNo,
            normalizedNo,
            customerId: dto.customerId,
            baseAmount: calc.baseAmount,
            vatRate,
            withholdMode,
            paymentStatusLabel,
            createdById: createdById ?? null,
            trips:
              resolvedTripIds.length > 0
                ? { connect: resolvedTripIds.map((tripId) => ({ id: tripId })) }
                : undefined,
          },
          include: INVOICE_INCLUDE,
        });
      });

      return enrichInvoice(created);
    } catch (error) {
      handleUniqueConstraintError(error);
    }
  }

  async findAll(
    query: InvoiceQueryInput = {},
  ): Promise<PaginatedInvoicesResponse> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const where: Prisma.InvoiceWhereInput = {};

    if (query.customerId) {
      where.customerId = query.customerId;
    }

    if (query.tripId) {
      where.trips = { some: { id: query.tripId } };
    }

    const statusFilter = query.paymentStatusLabel ?? query.paymentStatus;
    if (statusFilter) {
      where.paymentStatusLabel = mapPaymentStatus(statusFilter);
    }

    if (query.dateFrom || query.dateTo) {
      where.invoiceDate = {
        ...(query.dateFrom ? { gte: parseInvoiceDate(query.dateFrom) } : {}),
        ...(query.dateTo ? { lte: parseInvoiceDate(query.dateTo) } : {}),
      };
    }

    const search = query.search?.trim();
    if (search) {
      const normalizedSearch = norm(search);
      where.OR = [
        { invoiceNo: { contains: search, mode: 'insensitive' } },
        { normalizedNo: { contains: normalizedSearch } },
        { customer: { name: { contains: search, mode: 'insensitive' } } },
        {
          trips: {
            some: {
              tripNo: { contains: search, mode: 'insensitive' },
            },
          },
        },
      ];
    }

    const [rows, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        include: INVOICE_INCLUDE,
        orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.invoice.count({ where }),
    ]);

    return {
      items: rows.map(enrichInvoice),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: string): Promise<InvoiceResponse> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: INVOICE_INCLUDE,
    });

    if (!invoice) {
      throw new NotFoundException('Fatura bulunamadı.');
    }

    return enrichInvoice(invoice);
  }

  async update(id: string, dto: UpdateInvoiceInput): Promise<InvoiceResponse> {
    const tripRefs = extractTripReferences(dto);

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.invoice.findUnique({
          where: { id },
          include: {
            trips: {
              select: { id: true },
            },
          },
        });
        if (!existing) {
          throw new NotFoundException('Fatura bulunamadı.');
        }

        const data: Prisma.InvoiceUncheckedUpdateInput = {};

        if (dto.invoiceNo !== undefined) {
          const invoiceNo = dto.invoiceNo.trim();
          if (!invoiceNo) {
            throw new BadRequestException('Fatura numarası boş olamaz.');
          }
          const normalizedNo = norm(invoiceNo);
          if (normalizedNo !== existing.normalizedNo) {
            const duplicate = await tx.invoice.findUnique({
              where: { normalizedNo },
              select: { id: true },
            });
            if (duplicate && duplicate.id !== id) {
              throw new ConflictException('Bu fatura numarası zaten kayıtlı.');
            }
          }
          data.invoiceNo = invoiceNo;
          data.normalizedNo = normalizedNo;
        }

        if (dto.invoiceDate !== undefined) {
          data.invoiceDate = parseInvoiceDate(dto.invoiceDate);
        }

        const nextCustomerId = dto.customerId ?? existing.customerId;
        if (
          dto.customerId !== undefined &&
          dto.customerId !== existing.customerId
        ) {
          const customer = await tx.customer.findUnique({
            where: { id: dto.customerId },
            select: { id: true },
          });
          if (!customer) {
            throw new NotFoundException('Müşteri bulunamadı.');
          }
          data.customerId = dto.customerId;
        }

        if (tripRefs.provided) {
          const resolvedTripIds = await this.resolveAndValidateTrips(
            tx,
            tripRefs.values,
            nextCustomerId,
            id,
          );
          data.trips = {
            set: resolvedTripIds.map((tripId) => ({ id: tripId })),
          };
        } else if (
          dto.customerId !== undefined &&
          dto.customerId !== existing.customerId &&
          existing.trips.length > 0
        ) {
          await this.resolveAndValidateTrips(
            tx,
            existing.trips.map((trip) => trip.id),
            nextCustomerId,
            id,
          );
        }

        const nextVatRate = dto.vatRate ?? existing.vatRate;
        assertValidVatRate(nextVatRate);
        if (dto.vatRate !== undefined) {
          data.vatRate = nextVatRate;
        }

        const nextWithholdMode =
          dto.withholdMode !== undefined
            ? normalizeWithholdMode(dto.withholdMode)
            : normalizeWithholdMode(existing.withholdMode);
        if (dto.withholdMode !== undefined) {
          data.withholdMode = nextWithholdMode;
        }

        if (dto.baseAmount !== undefined) {
          if (dto.baseAmount < 0) {
            throw new BadRequestException('Matrah tutarı negatif olamaz.');
          }
          data.baseAmount = calculateFreightAndVat({
            freightAmount: dto.baseAmount,
            vatRate: nextVatRate,
            withholdMode: nextWithholdMode,
          }).baseAmount;
        }

        const nextStatus = dto.paymentStatusLabel ?? dto.paymentStatus;
        if (nextStatus !== undefined) {
          data.paymentStatusLabel = mapPaymentStatus(nextStatus);
        }

        return tx.invoice.update({
          where: { id },
          data,
          include: INVOICE_INCLUDE,
        });
      });

      return enrichInvoice(updated);
    } catch (error) {
      handleUniqueConstraintError(error);
    }
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.invoice.findUnique({
        where: { id },
        select: { id: true },
      });

      if (!existing) {
        throw new NotFoundException('Fatura bulunamadı.');
      }

      await tx.invoice.delete({ where: { id } });
      return { deleted: true, id };
    });
  }

  private async resolveAndValidateTrips(
    tx: Prisma.TransactionClient,
    references: string[],
    customerId: string,
    currentInvoiceId?: string,
  ): Promise<string[]> {
    const resolvedIds = new Set<string>();
    for (const reference of references) {
      const tripId = await this.resolveAndValidateTrip(
        tx,
        reference,
        customerId,
        currentInvoiceId,
      );
      resolvedIds.add(tripId);
    }
    return Array.from(resolvedIds);
  }

  private async resolveAndValidateTrip(
    tx: Prisma.TransactionClient,
    rawReference: string,
    customerId: string,
    currentInvoiceId?: string,
  ): Promise<string> {
    const reference = rawReference.trim();
    const where = this.buildTripLookupWhere(reference);

    const matches = await tx.trip.findMany({
      where,
      select: {
        id: true,
        tripNo: true,
        customerId: true,
        status: true,
        invoiceId: true,
      },
      take: 2,
    });

    if (matches.length === 0) {
      throw new BadRequestException(
        'Girilen referans ile eşleşen sefer bulunamadı.',
      );
    }

    const matchedTrip = matches[0];
    if (matches.length > 1 || !matchedTrip) {
      throw new BadRequestException(
        'Girilen referans birden fazla sefer ile eşleşti. Lütfen tam sefer numarası giriniz.',
      );
    }

    if (matchedTrip.customerId !== customerId) {
      throw new BadRequestException(
        'Seçilen sefer bu müşteriye ait değil.',
      );
    }

    if (matchedTrip.status !== PrismaTripStatus.COMPLETED) {
      throw new BadRequestException(
        'Yalnızca tamamlanmış seferler faturalandırılabilir.',
      );
    }

    if (
      matchedTrip.invoiceId !== null &&
      matchedTrip.invoiceId !== currentInvoiceId
    ) {
      throw new BadRequestException('Bu sefer zaten başka bir faturaya bağlı.');
    }

    return matchedTrip.id;
  }

  private buildTripLookupWhere(reference: string): Prisma.TripWhereInput {
    if (UUID_PATTERN.test(reference)) {
      return { id: reference.toLowerCase() };
    }

    const fullMatch = FULL_TRIP_NO_PATTERN.exec(reference);
    if (fullMatch) {
      const year = fullMatch[1];
      const seq = fullMatch[2];
      if (year && seq) {
        return { tripNo: `NK-${year}-${seq.padStart(6, '0')}` };
      }
    }

    const prefixlessMatch = PREFIXLESS_TRIP_NO_PATTERN.exec(reference);
    if (prefixlessMatch) {
      const year = prefixlessMatch[1];
      const seq = prefixlessMatch[2];
      if (year && seq) {
        return { tripNo: `NK-${year}-${seq.padStart(6, '0')}` };
      }
    }

    if (SIX_DIGIT_SUFFIX_PATTERN.test(reference)) {
      return { tripNo: { endsWith: `-${reference}` } };
    }

    return { tripNo: { equals: reference, mode: 'insensitive' } };
  }
}
