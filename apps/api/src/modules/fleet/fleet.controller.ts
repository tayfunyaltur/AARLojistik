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
import type { Driver, DriverSalaryHistory, Vehicle } from '@aar/database';
import {
  driverQuerySchema,
  vehicleQuerySchema,
} from '@aar/shared-domain';
import { z } from 'zod';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  DriversService,
  type AddSalaryHistoryDto,
  type CreateDriverInput,
  type DriverDetail,
  type DriverListQuery,
  type DriverWithRelations,
  type UpdateDriverInput,
} from './drivers.service';
import {
  VehiclesService,
  type CreateVehicleInput,
  type UpdateVehicleInput,
  type VehicleAssignmentHistoryEntry,
  type VehicleDetail,
  type VehicleListQuery,
  type VehicleWithDriver,
} from './vehicles.service';

const vehicleListQuerySchema = vehicleQuerySchema.extend({
  unassignedOnly: z.coerce.boolean().optional(),
});

const emptyToNull = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? null : val;

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const createVehicleBodySchema = z.object({
  plate: z.string().trim().min(5, 'Plaka en az 5 karakter olmalıdır').max(20),
  currentDriverId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  description: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  effectiveFrom: z.preprocess(
    emptyToUndefined,
    z.union([z.string().trim().min(1), z.date()]).optional(),
  ),
  note: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
});

const updateVehicleBodySchema = z.object({
  plate: z.string().optional(),
  plateKey: z.string().optional(),
  plate_key: z.string().optional(),
  currentDriverId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  description: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  effectiveFrom: z.preprocess(
    emptyToUndefined,
    z.union([z.string().trim().min(1), z.date()]).optional(),
  ),
  note: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
});

const driverListQuerySchema = driverQuerySchema.extend({
  activeOnly: z.coerce.boolean().optional(),
});

const createDriverBodySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  fullName: z.string().trim().min(1).max(120).optional(),
  defaultVehicleId: z.preprocess(emptyToNull, z.string().min(1).nullable().optional()),
  phone: z.preprocess(emptyToNull, z.string().trim().max(30).nullable().optional()),
  licenseClass: z.preprocess(emptyToNull, z.string().trim().max(20).nullable().optional()),
  startDate: z.preprocess(
    emptyToUndefined,
    z.union([z.string().trim().min(1), z.date()]).optional(),
  ),
  endDate: z.preprocess(
    emptyToNull,
    z.union([z.string().trim().min(1), z.date()]).nullable().optional(),
  ),
  currentSalary: z.preprocess(emptyToUndefined, z.coerce.number().min(0).optional()),
  monthlySalary: z.preprocess(emptyToUndefined, z.coerce.number().min(0).optional()),
  payDay: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(31).optional()),
  firstAutoPeriod: z.preprocess(emptyToNull, z.string().trim().nullable().optional()),
  effectiveFrom: z.preprocess(
    emptyToUndefined,
    z.union([z.string().trim().min(1), z.date()]).optional(),
  ),
  notes: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
  note: z.preprocess(emptyToNull, z.string().trim().max(1000).nullable().optional()),
});

const updateDriverBodySchema = createDriverBodySchema.partial();

const addSalaryHistoryBodySchema = z.object({
  effectiveFrom: z.union([z.string().trim().min(1), z.date()]),
  salary: z.coerce.number().min(0, 'Maaş tutarı negatif olamaz'),
});

@ApiTags('Fleet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller(['', 'fleet'])
export class FleetController {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly driversService: DriversService,
  ) {}

  @Get('vehicles')
  findAllVehicles(
    @Query(new ZodValidationPipe(vehicleListQuerySchema))
    query: VehicleListQuery,
  ): Promise<VehicleWithDriver[]> {
    return this.vehiclesService.findAll(query);
  }

  @Get('vehicles/:id')
  findOneVehicle(@Param('id') id: string): Promise<VehicleDetail> {
    return this.vehiclesService.findOne(id);
  }

  @Post('vehicles')
  createVehicle(
    @Body(new ZodValidationPipe(createVehicleBodySchema))
    dto: CreateVehicleInput,
  ): Promise<VehicleDetail> {
    return this.vehiclesService.create(dto);
  }

  @Patch('vehicles/:id')
  updateVehicle(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateVehicleBodySchema))
    dto: UpdateVehicleInput,
  ): Promise<VehicleDetail> {
    return this.vehiclesService.update(id, dto);
  }

  @Delete('vehicles/:id')
  removeVehicle(@Param('id') id: string): Promise<Vehicle> {
    return this.vehiclesService.remove(id);
  }

  @Get('vehicles/:id/history')
  getVehicleHistory(
    @Param('id') id: string,
  ): Promise<VehicleAssignmentHistoryEntry[]> {
    return this.vehiclesService.getAssignmentHistory(id);
  }

  @Get('drivers')
  findAllDrivers(
    @Query(new ZodValidationPipe(driverListQuerySchema))
    query: DriverListQuery,
  ): Promise<DriverWithRelations[]> {
    return this.driversService.findAll(query);
  }

  @Get('drivers/:id')
  findOneDriver(@Param('id') id: string): Promise<DriverDetail> {
    return this.driversService.findOne(id);
  }

  @Post('drivers')
  createDriver(
    @Body(new ZodValidationPipe(createDriverBodySchema))
    dto: CreateDriverInput,
  ): Promise<DriverDetail> {
    return this.driversService.create(dto);
  }

  @Patch('drivers/:id')
  updateDriver(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateDriverBodySchema))
    dto: UpdateDriverInput,
  ): Promise<DriverDetail> {
    return this.driversService.update(id, dto);
  }

  @Delete('drivers/:id')
  removeDriver(@Param('id') id: string): Promise<Driver> {
    return this.driversService.remove(id);
  }

  @Get('drivers/:id/salary-history')
  getDriverSalaryHistory(
    @Param('id') id: string,
  ): Promise<DriverSalaryHistory[]> {
    return this.driversService.getSalaryHistory(id);
  }

  @Post('drivers/:id/salary-history')
  addDriverSalaryHistory(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(addSalaryHistoryBodySchema))
    dto: AddSalaryHistoryDto,
  ): Promise<DriverSalaryHistory> {
    return this.driversService.addSalaryHistory(id, dto);
  }
}
