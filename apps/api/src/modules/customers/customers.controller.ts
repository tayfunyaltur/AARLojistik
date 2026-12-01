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

const createCustomerBodySchema = createCustomerSchema.extend({
  taxInfo: z.string().trim().max(200).nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
});

const updateCustomerBodySchema = updateCustomerSchema.extend({
  taxInfo: z.string().trim().max(200).nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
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
    note: z.string().trim().max(1000).nullable().optional(),
  });

@ApiTags('customers')
@ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  findAll(
    @Query(new ZodValidationPipe(customerQuerySchema)) query: CustomerQueryDto,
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
