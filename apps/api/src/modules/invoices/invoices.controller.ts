import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PaymentStatusLabel } from '@aar/database';
import { VAT_RATES, WithholdMode } from '@aar/shared-domain';
import { z } from 'zod';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  InvoicesService,
  type CreateInvoiceInput,
  type InvoiceQueryInput,
  type InvoiceResponse,
  type PaginatedInvoicesResponse,
  type UpdateInvoiceInput,
} from './invoices.service';

const paymentStatusSchema = z.union([
  z.nativeEnum(PaymentStatusLabel),
  z.enum(['UNPAID', 'PARTIAL', 'PAID', 'OVERDUE']),
]);

const withholdModeSchema = z.enum([
  WithholdMode.AUTO,
  WithholdMode.APPLY,
  WithholdMode.NONE,
  'AUTO',
  'APPLY',
  'NONE',
]);

const emptyToNull = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? null : val;

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const vatRateSchema = z.coerce
  .number()
  .refine((val): val is (typeof VAT_RATES)[number] =>
    (VAT_RATES as readonly number[]).includes(val),
  { message: 'KDV oranı 0, 1, 10 veya 20 olmalıdır' });

const dateStringSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Geçerli bir tarih giriniz',
  });

const invoiceListQuerySchema = z.object({
  search: z.string().trim().optional(),
  customerId: z.string().min(1).optional(),
  tripId: z.string().min(1).optional(),
  paymentStatus: paymentStatusSchema.optional(),
  paymentStatusLabel: paymentStatusSchema.optional(),
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const createInvoiceBodySchema = z.object({
  invoiceNo: z.string().trim().min(1, 'Fatura numarası zorunludur').max(80),
  invoiceDate: dateStringSchema,
  dueDate: z.preprocess(emptyToNull, dateStringSchema.nullable().optional()),
  customerId: z.string().min(1, 'Müşteri seçimi zorunludur'),
  tripId: z.preprocess(emptyToNull, z.string().trim().nullable().optional()),
  tripQuery: z.preprocess(emptyToNull, z.string().trim().nullable().optional()),
  tripIds: z.array(z.string().trim()).nullable().optional(),
  baseAmount: z.coerce.number().nonnegative('Matrah tutarı negatif olamaz'),
  vatRate: z.preprocess(emptyToUndefined, vatRateSchema.optional()),
  withholdMode: withholdModeSchema.optional(),
  paymentStatus: paymentStatusSchema.optional(),
  paymentStatusLabel: paymentStatusSchema.optional(),
  notes: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
});

const updateInvoiceBodySchema = createInvoiceBodySchema.partial();

@ApiTags('Invoices')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Get()
  findAll(
    @Query(new ZodValidationPipe(invoiceListQuerySchema))
    query: InvoiceQueryInput,
  ): Promise<PaginatedInvoicesResponse> {
    return this.invoicesService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<InvoiceResponse> {
    return this.invoicesService.findOne(id);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createInvoiceBodySchema))
    dto: CreateInvoiceInput,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<InvoiceResponse> {
    return this.invoicesService.create(dto, user?.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateInvoiceBodySchema))
    dto: UpdateInvoiceInput,
  ): Promise<InvoiceResponse> {
    return this.invoicesService.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string): Promise<{ deleted: true; id: string }> {
    return this.invoicesService.remove(id);
  }
}
