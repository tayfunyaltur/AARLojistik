import { z } from 'zod';
import {
  CUSTOMER_PAYMENT_DIRECTIONS,
  CustomerPaymentDirection,
  DRIVER_LEDGER_TYPES,
  EXPENSE_CATEGORIES,
  EXPENSE_DOC_TYPES,
  EXPENSE_PAYMENT_METHODS,
  EXPENSE_PAYMENT_STATUSES,
  EXPENSE_TYPES,
  ExpenseDocType,
  INVOICE_PAYMENT_STATUSES,
  InvoicePaymentStatus,
  REPORT_PERIOD_MODES,
  ReportPeriodMode,
  VAT_RATES,
  type VatRate,
  WITHHOLD_MODES,
  WithholdMode,
} from '../enums';

const vatRateSchema = z
  .number()
  .refine((v): v is VatRate => (VAT_RATES as readonly number[]).includes(v), {
    message: 'KDV oranı 0, 1, 10 veya 20 olmalıdır',
  });

const dateStringSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Geçerli bir tarih giriniz',
  });

export const createInvoiceSchema = z.object({
  invoiceNo: z.string().trim().min(1, 'Fatura numarası zorunludur').max(80),
  invoiceDate: dateStringSchema,
  dueDate: dateStringSchema.nullable().optional(),
  customerId: z.string().min(1, 'Müşteri seçimi zorunludur'),
  tripIds: z.array(z.string().trim().min(1)).default([]),
  baseAmount: z.number().min(0, 'Matrah negatif olamaz'),
  vatRate: vatRateSchema.default(20),
  withholdMode: z.enum(WITHHOLD_MODES).default(WithholdMode.AUTO),
  paymentStatus: z.enum(INVOICE_PAYMENT_STATUSES).default(InvoicePaymentStatus.UNPAID),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreateInvoiceDto = z.infer<typeof createInvoiceSchema>;

export const updateInvoiceSchema = createInvoiceSchema.partial();
export type UpdateInvoiceDto = z.infer<typeof updateInvoiceSchema>;

export const invoiceQuerySchema = z.object({
  search: z.string().trim().optional(),
  customerId: z.string().min(1).optional(),
  tripId: z.string().min(1).optional(),
  paymentStatus: z.enum(INVOICE_PAYMENT_STATUSES).optional(),
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type InvoiceQueryDto = z.infer<typeof invoiceQuerySchema>;

export const createCustomerPaymentSchema = z.object({
  customerId: z.string().min(1, 'Müşteri seçimi zorunludur'),
  invoiceId: z.string().min(1).nullable().optional(),
  paymentDate: dateStringSchema,
  amount: z.number().positive('Ödeme tutarı sıfırdan büyük olmalıdır'),
  direction: z
    .enum(CUSTOMER_PAYMENT_DIRECTIONS)
    .default(CustomerPaymentDirection.INCOMING),
  paymentMethod: z
    .enum([
      ...EXPENSE_PAYMENT_METHODS,
      'BANK_TRANSFER',
      'CASH',
      'CHECK',
      'PROMISSORY_NOTE',
      'OTHER',
    ])
    .default('HAVALE_EFT'),
  referenceNo: z.string().trim().max(100).nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreateCustomerPaymentDto = z.infer<typeof createCustomerPaymentSchema>;

export const updateCustomerPaymentSchema = createCustomerPaymentSchema.partial();
export type UpdateCustomerPaymentDto = z.infer<typeof updateCustomerPaymentSchema>;

export const customerPaymentQuerySchema = z.object({
  customerId: z.string().min(1).optional(),
  invoiceId: z.string().min(1).optional(),
  direction: z.enum(CUSTOMER_PAYMENT_DIRECTIONS).optional(),
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type CustomerPaymentQueryDto = z.infer<typeof customerPaymentQuerySchema>;

export const createExpenseSchema = z.object({
  expenseDate: dateStringSchema,
  type: z.enum(EXPENSE_TYPES),
  category: z.enum(EXPENSE_CATEGORIES),
  docType: z.enum(EXPENSE_DOC_TYPES).default(ExpenseDocType.UNSPECIFIED),
  vehicleId: z.string().min(1).nullable().optional(),
  tripId: z.string().min(1).nullable().optional(),
  driverId: z.string().min(1).nullable().optional(),
  amount: z.number().positive('Gider tutarı sıfırdan büyük olmalıdır'),
  vatAmount: z.number().min(0, 'KDV tutarı negatif olamaz').default(0),
  documentNo: z.string().trim().max(80).nullable().optional(),
  vendorName: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  paymentStatus: z.enum(EXPENSE_PAYMENT_STATUSES).optional(),
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS).nullable().optional(),
  cariId: z.string().uuid().nullable().optional(),
  paidAt: dateStringSchema.nullable().optional(),
  autoCreateSupplierCari: z.boolean().optional(),
});
export type CreateExpenseDto = z.infer<typeof createExpenseSchema>;

export const updateExpenseSchema = createExpenseSchema.partial();
export type UpdateExpenseDto = z.infer<typeof updateExpenseSchema>;

export const markExpensePaidSchema = z.object({
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS),
  paidAt: dateStringSchema.nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
});
export type MarkExpensePaidDto = z.infer<typeof markExpensePaidSchema>;

export const expenseQuerySchema = z.object({
  search: z.string().trim().optional(),
  type: z.enum(EXPENSE_TYPES).optional(),
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  docType: z.enum(EXPENSE_DOC_TYPES).optional(),
  paymentStatus: z.enum(EXPENSE_PAYMENT_STATUSES).optional(),
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS).optional(),
  cariId: z.string().uuid().optional(),
  vehicleId: z.string().min(1).optional(),
  tripId: z.string().min(1).optional(),
  driverId: z.string().min(1).optional(),
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type ExpenseQueryDto = z.infer<typeof expenseQuerySchema>;

export const createDriverLedgerSchema = z.object({
  driverId: z.string().min(1, 'Sürücü seçimi zorunludur'),
  entryDate: dateStringSchema,
  type: z.enum(DRIVER_LEDGER_TYPES),
  amount: z.number().positive('Tutar sıfırdan büyük olmalıdır'),
  tripId: z.string().min(1).nullable().optional(),
  vehicleId: z.string().min(1).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
});
export type CreateDriverLedgerDto = z.infer<typeof createDriverLedgerSchema>;

export const updateDriverLedgerSchema = createDriverLedgerSchema.partial();
export type UpdateDriverLedgerDto = z.infer<typeof updateDriverLedgerSchema>;

export const driverLedgerQuerySchema = z.object({
  driverId: z.string().min(1).optional(),
  type: z.enum(DRIVER_LEDGER_TYPES).optional(),
  vehicleId: z.string().min(1).optional(),
  tripId: z.string().min(1).optional(),
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type DriverLedgerQueryDto = z.infer<typeof driverLedgerQuerySchema>;

export const reportFilterSchema = z.object({
  periodMode: z.enum(REPORT_PERIOD_MODES).default(ReportPeriodMode.MONTHLY),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  quarter: z.coerce.number().int().min(1).max(4).optional(),
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
});
export type ReportFilterDto = z.infer<typeof reportFilterSchema>;

export const vehicleReportFilterSchema = reportFilterSchema.extend({
  vehicleId: z.string().min(1).optional(),
  earningsMode: z.enum(['full', 'trip']).default('full'),
});
export type VehicleReportFilterDto = z.infer<typeof vehicleReportFilterSchema>;

export const customerReportFilterSchema = reportFilterSchema.extend({
  customerId: z.string().min(1).optional(),
});
export type CustomerReportFilterDto = z.infer<typeof customerReportFilterSchema>;

export const driverReportFilterSchema = reportFilterSchema.extend({
  driverId: z.string().min(1).optional(),
});
export type DriverReportFilterDto = z.infer<typeof driverReportFilterSchema>;
