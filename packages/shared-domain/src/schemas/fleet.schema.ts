import { z } from 'zod';
import { plateKey } from '../normalization';

const plateSchema = z
  .string()
  .trim()
  .min(5, 'Plaka en az 5 karakter olmalıdır')
  .max(20, 'Plaka en fazla 20 karakter olabilir')
  .transform(plateKey);

export const createDriverSchema = z.object({
  fullName: z.string().trim().min(2, 'Sürücü adı en az 2 karakter olmalıdır').max(120),
  phone: z.string().trim().max(30).nullable().optional(),
  nationalId: z.string().trim().max(20).nullable().optional(),
  licenseClass: z.string().trim().max(20).nullable().optional(),
  monthlySalary: z.number().min(0, 'Maaş negatif olamaz').default(0),
  defaultVehicleId: z.string().min(1).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  isActive: z.boolean().default(true),
});
export type CreateDriverDto = z.infer<typeof createDriverSchema>;

export const updateDriverSchema = createDriverSchema.partial();
export type UpdateDriverDto = z.infer<typeof updateDriverSchema>;

export const driverQuerySchema = z.object({
  search: z.string().trim().optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type DriverQueryDto = z.infer<typeof driverQuerySchema>;

export const createVehicleSchema = z.object({
  plate: plateSchema,
  trailerPlate: plateSchema.nullable().optional(),
  brand: z.string().trim().max(80).nullable().optional(),
  model: z.string().trim().max(80).nullable().optional(),
  modelYear: z.number().int().min(1970).max(2100).nullable().optional(),
  capacityKg: z.number().min(0).nullable().optional(),
  ownershipType: z.enum(['OWNED', 'RENTED', 'SUBCONTRACTOR']).default('OWNED'),
  notes: z.string().trim().max(1000).nullable().optional(),
  isActive: z.boolean().default(true),
});
export type CreateVehicleDto = z.infer<typeof createVehicleSchema>;

export const updateVehicleSchema = createVehicleSchema.partial();
export type UpdateVehicleDto = z.infer<typeof updateVehicleSchema>;

export const vehicleQuerySchema = z.object({
  search: z.string().trim().optional(),
  ownershipType: z.enum(['OWNED', 'RENTED', 'SUBCONTRACTOR']).optional(),
  isActive: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type VehicleQueryDto = z.infer<typeof vehicleQuerySchema>;
