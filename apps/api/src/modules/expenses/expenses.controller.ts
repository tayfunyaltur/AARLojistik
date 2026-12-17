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
import {
  ExpenseCategory as PrismaExpenseCategory,
  ExpenseDocType as PrismaExpenseDocType,
  ExpensePaymentMethod as PrismaExpensePaymentMethod,
  ExpensePaymentStatus as PrismaExpensePaymentStatus,
  ExpenseType as PrismaExpenseType,
} from '@aar/database';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_DOC_TYPES,
  EXPENSE_PAYMENT_METHODS,
  EXPENSE_PAYMENT_STATUSES,
  EXPENSE_TYPES,
} from '@aar/shared-domain';
import { z } from 'zod';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  ExpensesService,
  type CreateExpenseInput,
  type ExpenseQueryInput,
  type ExpenseResponse,
  type MarkExpensePaidInput,
  type PaginatedExpensesResponse,
  type UpdateExpenseInput,
} from './expenses.service';

const expenseTypeSchema = z.union([
  z.enum(EXPENSE_TYPES),
  z.nativeEnum(PrismaExpenseType),
]);

const expenseCategorySchema = z.union([
  z.enum(EXPENSE_CATEGORIES),
  z.nativeEnum(PrismaExpenseCategory),
]);

const expenseDocTypeSchema = z.union([
  z.enum(EXPENSE_DOC_TYPES),
  z.nativeEnum(PrismaExpenseDocType),
]);

const expensePaymentStatusSchema = z.union([
  z.enum(EXPENSE_PAYMENT_STATUSES),
  z.nativeEnum(PrismaExpensePaymentStatus),
]);

const expensePaymentMethodSchema = z.union([
  z.enum(EXPENSE_PAYMENT_METHODS),
  z.nativeEnum(PrismaExpensePaymentMethod),
]);

const emptyToNull = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? null : val;

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const dateStringSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Geçerli bir tarih giriniz',
  });

const expenseListQuerySchema = z.object({
  search: z.string().trim().optional(),
  type: expenseTypeSchema.optional(),
  category: expenseCategorySchema.optional(),
  docType: expenseDocTypeSchema.optional(),
  paymentStatus: z.preprocess(
    emptyToUndefined,
    expensePaymentStatusSchema.optional(),
  ),
  cariId: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  vehicleId: z.string().min(1).optional(),
  tripId: z.string().min(1).optional(),
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const createExpenseBodySchema = z.object({
  expenseDate: dateStringSchema,
  type: expenseTypeSchema,
  category: expenseCategorySchema,
  docType: expenseDocTypeSchema.default(PrismaExpenseDocType.UNSPECIFIED),
  vehicleId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  tripId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  plateRef: z.preprocess(emptyToNull, z.string().trim().max(40).nullable().optional()),
  amount: z.coerce.number().positive('Gider tutarı sıfırdan büyük olmalıdır'),
  vatAmount: z.preprocess(
    emptyToUndefined,
    z.coerce.number().min(0, 'KDV tutarı negatif olamaz').default(0),
  ),
  firmName: z.preprocess(emptyToNull, z.string().trim().max(160).nullable().optional()),
  vendorName: z.preprocess(emptyToNull, z.string().trim().max(160).nullable().optional()),
  invoiceNo: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
  documentNo: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
  description: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  paymentStatus: z.preprocess(
    emptyToUndefined,
    expensePaymentStatusSchema.optional(),
  ),
  paymentMethod: z.preprocess(
    emptyToNull,
    expensePaymentMethodSchema.nullable().optional(),
  ),
  paidAt: z.preprocess(emptyToNull, dateStringSchema.nullable().optional()),
  cariId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  autoCreateSupplier: z.boolean().optional(),
});

const updateExpenseBodySchema = createExpenseBodySchema.partial();

const markExpensePaidBodySchema = z.object({
  paymentMethod: expensePaymentMethodSchema,
  paidAt: z.preprocess(emptyToNull, dateStringSchema.nullable().optional()),
  note: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
});

@ApiTags('Expenses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get()
  findAll(
    @Query(new ZodValidationPipe(expenseListQuerySchema))
    query: ExpenseQueryInput,
  ): Promise<PaginatedExpensesResponse> {
    return this.expensesService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<ExpenseResponse> {
    return this.expensesService.findOne(id);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createExpenseBodySchema))
    dto: CreateExpenseInput,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<ExpenseResponse> {
    return this.expensesService.create(dto, user?.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateExpenseBodySchema))
    dto: UpdateExpenseInput,
  ): Promise<ExpenseResponse> {
    return this.expensesService.update(id, dto);
  }

  @Patch(':id/mark-paid')
  markAsPaid(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(markExpensePaidBodySchema))
    dto: MarkExpensePaidInput,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<ExpenseResponse> {
    return this.expensesService.markAsPaid(id, dto, user?.id);
  }

  @Delete(':id')
  remove(@Param('id') id: string): Promise<{ deleted: true; id: string }> {
    return this.expensesService.remove(id);
  }
}
