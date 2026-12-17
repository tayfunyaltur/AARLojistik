import { z } from 'zod';
import {
  CUSTOMER_TYPES,
  TRIP_STATUSES,
  TripStatus,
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

export const createCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Müşteri adı en az 2 karakter olmalıdır').max(200),
  cariType: z.enum(CUSTOMER_TYPES).optional(),
  taxOffice: z.string().trim().max(120).nullable().optional(),
  taxNumber: z.string().trim().max(20).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  email: z.string().trim().email('Geçerli bir e-posta giriniz').nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  paymentTermDays: z.number().int().min(0).max(365).default(0),
  defaultVatRate: vatRateSchema.default(20),
  defaultWithholdMode: z.enum(WITHHOLD_MODES).default(WithholdMode.AUTO),
  notes: z.string().trim().max(1000).nullable().optional(),
  isActive: z.boolean().default(true),
});
export type CreateCustomerDto = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = createCustomerSchema.partial();
export type UpdateCustomerDto = z.infer<typeof updateCustomerSchema>;

export const customerQuerySchema = z.object({
  search: z.string().trim().optional(),
  cariType: z.enum(CUSTOMER_TYPES).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type CustomerQueryDto = z.infer<typeof customerQuerySchema>;

export const createRouteSchema = z.object({
  origin: z.string().trim().min(2, 'Çıkış noktası en az 2 karakter olmalıdır').max(120),
  destination: z.string().trim().min(2, 'Varış noktası en az 2 karakter olmalıdır').max(120),
  distanceKm: z.number().min(0).nullable().optional(),
  defaultRatePerKg: z.number().min(0).nullable().optional(),
  defaultFreightAmount: z.number().min(0).nullable().optional(),
  defaultDriverBonus: z.number().min(0).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  isActive: z.boolean().default(true),
});
export type CreateRouteDto = z.infer<typeof createRouteSchema>;

export const updateRouteSchema = createRouteSchema.partial();
export type UpdateRouteDto = z.infer<typeof updateRouteSchema>;

export const routeQuerySchema = z.object({
  search: z.string().trim().optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type RouteQueryDto = z.infer<typeof routeQuerySchema>;

export const createTripSchema = z.object({
  tripDate: dateStringSchema,
  customerId: z.string().min(1, 'Müşteri seçimi zorunludur'),
  vehicleId: z.string().min(1, 'Araç seçimi zorunludur'),
  driverId: z.string().min(1, 'Sürücü seçimi zorunludur'),
  routeId: z.string().min(1).nullable().optional(),
  origin: z.string().trim().min(2).max(120),
  destination: z.string().trim().min(2).max(120),
  waybillNo: z.string().trim().max(80).nullable().optional(),
  cargoDescription: z.string().trim().max(250).nullable().optional(),
  loadDesc: z.string().trim().max(250).nullable().optional(),
  weightKg: z.number().min(0).nullable().optional(),
  ratePerKg: z.number().min(0).nullable().optional(),
  freightAmount: z.number().min(0).nullable().optional(),
  vatRate: vatRateSchema.default(20),
  withholdMode: z.enum(WITHHOLD_MODES).default(WithholdMode.AUTO),
  driverBonus: z.number().min(0).nullable().optional(),
  fuelAmount: z.number().min(0).nullable().optional(),
  fuelCustomerId: z.string().min(1).nullable().optional(),
  fuelInvoiced: z.boolean().optional(),
  fuelDocNo: z.string().trim().max(60).nullable().optional(),
  status: z.enum(TRIP_STATUSES).default(TripStatus.PLANNED),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreateTripDto = z.infer<typeof createTripSchema>;

export const updateTripSchema = createTripSchema.partial();
export type UpdateTripDto = z.infer<typeof updateTripSchema>;

export const updateTripStatusSchema = z.object({
  status: z.enum(TRIP_STATUSES),
});
export type UpdateTripStatusDto = z.infer<typeof updateTripStatusSchema>;

export const tripQuerySchema = z.object({
  search: z.string().trim().optional(),
  customerId: z.string().min(1).optional(),
  vehicleId: z.string().min(1).optional(),
  driverId: z.string().min(1).optional(),
  status: z.enum(TRIP_STATUSES).optional(),
  invoiced: z.coerce.boolean().optional(),
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type TripQueryDto = z.infer<typeof tripQuerySchema>;
