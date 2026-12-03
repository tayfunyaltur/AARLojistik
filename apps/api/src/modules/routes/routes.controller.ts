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
  createRouteSchema,
  routeQuerySchema,
  updateRouteSchema,
} from '@aar/shared-domain';
import {
  type AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  type CreateRouteInput,
  type RouteListQuery,
  RoutesService,
  type UpdateRouteInput,
} from './routes.service';

const routeListQuerySchema = routeQuerySchema.extend({
  customerId: z.string().min(1).optional(),
  fromLocation: z.string().trim().optional(),
  toLocation: z.string().trim().optional(),
});

const emptyToNull = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? null : val;

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const createRouteBodySchema = createRouteSchema.partial().extend({
  customerId: z.string().min(1, 'Müşteri seçimi zorunludur'),
  fromLocation: z.string().trim().min(1).max(120).optional(),
  toLocation: z.string().trim().min(1).max(120).optional(),
  ratePerKg: z.preprocess(emptyToNull, z.coerce.number().min(0).nullable().optional()),
  defaultRatePerKg: z.preprocess(emptyToNull, z.coerce.number().min(0).nullable().optional()),
});

const updateRouteBodySchema = updateRouteSchema.extend({
  customerId: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  fromLocation: z.string().trim().min(1).max(120).optional(),
  toLocation: z.string().trim().min(1).max(120).optional(),
  ratePerKg: z.preprocess(emptyToNull, z.coerce.number().min(0).nullable().optional()),
  defaultRatePerKg: z.preprocess(emptyToNull, z.coerce.number().min(0).nullable().optional()),
});

@ApiTags('routes')
@ApiBearerAuth()
@Controller('routes')
export class RoutesController {
  constructor(private readonly routesService: RoutesService) {}

  @Get()
  findAll(
    @Query(new ZodValidationPipe(routeListQuerySchema)) query: RouteListQuery,
  ): Promise<unknown> {
    return this.routesService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id') id: string): Promise<unknown> {
    return this.routesService.findOne(id);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createRouteBodySchema)) body: CreateRouteInput,
    @CurrentUser() _user?: AuthenticatedUser,
  ): Promise<unknown> {
    return this.routesService.create(body);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateRouteBodySchema)) body: UpdateRouteInput,
    @CurrentUser() _user?: AuthenticatedUser,
  ): Promise<unknown> {
    return this.routesService.update(id, body);
  }

  @Delete(':id')
  remove(
    @Param('id') id: string,
    @CurrentUser() _user?: AuthenticatedUser,
  ): Promise<unknown> {
    return this.routesService.remove(id);
  }
}
