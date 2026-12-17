import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  CARI_TYPES,
  CUSTOMER_PAYMENT_DIRECTIONS,
  EXPENSE_PAYMENT_METHODS,
  createCustomerPaymentSchema,
  createCustomerSchema,
  customerQuerySchema,
  type CustomerQueryDto,
  updateCustomerSchema,
} from '@aar/shared-domain';
import {
  type AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  type CreateCustomerInput,
  type CustomerStatementResult,
  type CustomerWithBalance,
  CustomersService,
  type RecordCustomerPaymentInput,
  type StatementDateRange,
  type UpdateCustomerInput,
} from './customers.service';

const optionalDateStringSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Geçerli bir tarih giriniz',
  })
  .optional();

const emptyToNull = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? null : val;

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const optionalCariType = z.preprocess(
  emptyToUndefined,
  z.enum(CARI_TYPES).optional(),
);

const customerListQuerySchema = customerQuerySchema.extend({
  cariType: optionalCariType,
});

const optionalNullableString = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());

const optionalNullableEmail = z.preprocess(
  emptyToNull,
  z.string().trim().email('Geçerli bir e-posta giriniz').nullable().optional(),
);

const createCustomerBodySchema = createCustomerSchema.extend({
  cariType: optionalCariType,
  email: optionalNullableEmail,
  phone: optionalNullableString(30),
  taxOffice: optionalNullableString(120),
  taxNumber: optionalNullableString(30),
  taxInfo: optionalNullableString(200),
  note: optionalNullableString(1000),
  notes: optionalNullableString(1000),
});

const updateCustomerBodySchema = updateCustomerSchema.extend({
  cariType: optionalCariType,
  email: optionalNullableEmail,
  phone: optionalNullableString(30),
  taxOffice: optionalNullableString(120),
  taxNumber: optionalNullableString(30),
  taxInfo: optionalNullableString(200),
  note: optionalNullableString(1000),
  notes: optionalNullableString(1000),
});

const statementQuerySchema = z.object({
  dateFrom: optionalDateStringSchema,
  dateTo: optionalDateStringSchema,
  startDate: optionalDateStringSchema,
  endDate: optionalDateStringSchema,
});

const recordPaymentBodySchema = createCustomerPaymentSchema
  .omit({ customerId: true })
  .extend({
    direction: z.preprocess(
      emptyToUndefined,
      z.enum(CUSTOMER_PAYMENT_DIRECTIONS).optional(),
    ),
    paymentMethod: z.preprocess(
      emptyToUndefined,
      z
        .enum([
          ...EXPENSE_PAYMENT_METHODS,
          'BANK_TRANSFER',
          'CASH',
          'CHECK',
          'PROMISSORY_NOTE',
          'OTHER',
        ])
        .optional(),
    ),
    referenceNo: optionalNullableString(100),
    note: optionalNullableString(1000),
    notes: optionalNullableString(1000),
  });

@ApiTags('customers')
@ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  findAll(
    @Query(new ZodValidationPipe(customerListQuerySchema)) query: CustomerQueryDto,
  ): Promise<CustomerWithBalance[]> {
    return this.customersService.listWithBalances(query);
  }

  @Get(':id/statement')
  getStatement(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(statementQuerySchema)) query: StatementDateRange,
  ): Promise<CustomerStatementResult> {
    return this.customersService.getStatement(id, query);
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<unknown> {
    return this.customersService.findOne(id);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createCustomerBodySchema)) body: CreateCustomerInput,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    return this.customersService.create(body, user?.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCustomerBodySchema)) body: UpdateCustomerInput,
  ) {
    return this.customersService.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.customersService.remove(id);
  }

  @Post(':id/payments')
  recordPayment(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(recordPaymentBodySchema))
    body: RecordCustomerPaymentInput,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<unknown> {
    return this.customersService.recordPayment(id, body, user?.id);
  }

  @Delete(':id/payments/:paymentId')
  deletePayment(
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
  ): Promise<unknown> {
    return this.customersService.deletePayment(id, paymentId);
  }
}
