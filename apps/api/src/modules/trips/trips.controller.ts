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
import { TripStatus as PrismaTripStatus } from '@aar/database';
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
  TripsService,
  type CreateTripInput,
  type PaginatedTripsResponse,
  type TripQueryInput,
  type TripResponse,
  type UpdateTripInput,
  type UpdateTripStatusInput,
} from './trips.service';

const tripStatusSchema = z.union([
  z.nativeEnum(PrismaTripStatus),
  z.enum(['PLANNED', 'IN_TRANSIT', 'COMPLETED', 'CANCELLED']),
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

const booleanQuerySchema = z
  .preprocess((val) => {
    if (val === 'true' || val === true) return true;
    if (val === 'false' || val === false) return false;
    return val;
  }, z.boolean())
  .optional();

const tripListQuerySchema = z.object({
  search: z.string().trim().optional(),
  customerId: z.string().min(1).optional(),
  vehicleId: z.string().min(1).optional(),
  driverId: z.string().min(1).optional(),
  status: tripStatusSchema.optional(),
  invoiced: booleanQuerySchema,
  isInvoiced: booleanQuerySchema,
  dateFrom: dateStringSchema.optional(),
  dateTo: dateStringSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const baseTripBodySchema = z.object({
  tripDate: dateStringSchema,
  customerId: z.string().min(1, 'Müşteri seçimi zorunludur'),
  routeId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  vehicleId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  driverId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  origin: z.string().trim().max(160).optional(),
  destination: z.string().trim().max(160).optional(),
  fromLocation: z.string().trim().max(160).optional(),
  toLocation: z.string().trim().max(160).optional(),
  cargoDescription: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
  loadDesc: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
  weightKg: z.preprocess(emptyToNull, z.coerce.number().nonnegative().nullable().optional()),
  ratePerKg: z.preprocess(emptyToNull, z.coerce.number().nonnegative().nullable().optional()),
  freightAmount: z.preprocess(emptyToNull, z.coerce.number().nonnegative().nullable().optional()),
  vatRate: z.preprocess(emptyToUndefined, vatRateSchema.optional()),
  withholdMode: withholdModeSchema.optional(),
  driverBonus: z.preprocess(emptyToNull, z.coerce.number().nonnegative().nullable().optional()),
  fuelAmount: z.preprocess(emptyToNull, z.coerce.number().nonnegative().nullable().optional()),
  fuelCustomerId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  fuelCariId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  fuelInvoiced: z.boolean().optional(),
  fuelIsInvoiced: z.boolean().optional(),
  fuelDocNo: z.preprocess(emptyToNull, z.string().trim().max(60).nullable().optional()),
  fuelReceiptNo: z.preprocess(emptyToNull, z.string().trim().max(60).nullable().optional()),
  status: tripStatusSchema.optional(),
  notes: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
});

function mapTripBodyAliases<
  T extends {
    fuelCustomerId?: string | null;
    fuelCariId?: string | null;
    fuelInvoiced?: boolean;
    fuelIsInvoiced?: boolean;
    fuelDocNo?: string | null;
    fuelReceiptNo?: string | null;
  },
>(data: T): Omit<T, 'fuelCariId' | 'fuelIsInvoiced' | 'fuelReceiptNo'> {
  const { fuelCariId, fuelIsInvoiced, fuelReceiptNo, ...rest } = data;
  return {
    ...rest,
    ...(rest.fuelCustomerId === undefined && fuelCariId !== undefined
      ? { fuelCustomerId: fuelCariId }
      : {}),
    ...(rest.fuelInvoiced === undefined && fuelIsInvoiced !== undefined
      ? { fuelInvoiced: fuelIsInvoiced }
      : {}),
    ...(rest.fuelDocNo === undefined && fuelReceiptNo !== undefined
      ? { fuelDocNo: fuelReceiptNo }
      : {}),
  };
}

const createTripBodySchema = baseTripBodySchema.transform(mapTripBodyAliases);

const updateTripBodySchema = baseTripBodySchema.partial().transform(mapTripBodyAliases);

const updateTripStatusBodySchema = z.object({
  status: tripStatusSchema,
  notes: z.string().trim().max(1000).nullable().optional(),
});

@ApiTags('Trips')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('trips')
export class TripsController {
  constructor(private readonly tripsService: TripsService) {}

  @Get()
  findAll(
    @Query(new ZodValidationPipe(tripListQuerySchema))
    query: TripQueryInput,
  ): Promise<PaginatedTripsResponse> {
    return this.tripsService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<TripResponse> {
    return this.tripsService.findOne(id);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createTripBodySchema))
    dto: CreateTripInput,
    @CurrentUser() user?: AuthenticatedUser,
  ): Promise<TripResponse> {
    return this.tripsService.create(dto, user?.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateTripBodySchema))
    dto: UpdateTripInput,
  ): Promise<TripResponse> {
    return this.tripsService.update(id, dto);
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateTripStatusBodySchema))
    dto: UpdateTripStatusInput,
  ): Promise<TripResponse> {
    return this.tripsService.updateStatus(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string): Promise<{ deleted: true; id: string }> {
    return this.tripsService.remove(id);
  }
}
