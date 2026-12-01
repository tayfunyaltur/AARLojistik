import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ReportPeriodMode } from '@aar/shared-domain';
import type { Response } from 'express';
import { z } from 'zod';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import {
  ReportsService,
  type GeneralReport,
  type GeneralReportFilterInput,
  type ReportExportFormat,
  type ReportExportKind,
  type VehicleEarningsFilterInput,
  type VehicleEarningsReport,
} from './reports.service';

const vehicleModeSchema = z.enum([
  'month',
  'year',
  'day',
  'week',
  'range',
  'trip',
]);

const generalModeSchema = z.enum(['month', 'year', 'day', 'week', 'range']);

const periodModeSchema = z.nativeEnum(ReportPeriodMode);

const monthParamSchema = z
  .union([z.coerce.number().int().min(1).max(12), z.string().trim().min(1)])
  .optional();

const baseReportFilterSchema = z.object({
  periodMode: periodModeSchema.optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: monthParamSchema,
  quarter: z.coerce.number().int().min(1).max(4).optional(),
  date: z.string().trim().optional(),
  day: z.string().trim().optional(),
  dateFrom: z.string().trim().optional(),
  dateTo: z.string().trim().optional(),
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
});

const vehicleEarningsQuerySchema = baseReportFilterSchema.extend({
  mode: vehicleModeSchema.optional(),
  earningsMode: z.enum(['full', 'trip']).optional(),
  vehicleId: z.string().trim().min(1).optional(),
  plate: z.string().trim().optional(),
  tripId: z.string().trim().min(1).optional(),
  tripNo: z.string().trim().min(1).optional(),
});

const generalReportQuerySchema = baseReportFilterSchema.extend({
  mode: generalModeSchema.optional(),
});

const exportReportQuerySchema = vehicleEarningsQuerySchema.extend({
  type: z.enum(['vehicle-earnings', 'general']).default('general'),
  format: z.enum(['csv', 'json']).default('csv'),
});

type ExportReportQuery = VehicleEarningsFilterInput & {
  type: ReportExportKind;
  format: ReportExportFormat;
};

@ApiTags('Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('vehicle-earnings')
  getVehicleEarnings(
    @Query(new ZodValidationPipe(vehicleEarningsQuerySchema))
    query: VehicleEarningsFilterInput,
  ): Promise<VehicleEarningsReport> {
    return this.reportsService.getVehicleEarnings(query);
  }

  @Get('general')
  getGeneralReport(
    @Query(new ZodValidationPipe(generalReportQuerySchema))
    query: GeneralReportFilterInput,
  ): Promise<GeneralReport> {
    return this.reportsService.getGeneralReport(query);
  }

  @Get('export')
  async exportReport(
    @Query(new ZodValidationPipe(exportReportQuerySchema))
    query: ExportReportQuery,
    @Res() res: Response,
  ): Promise<void> {
    const { type, format, ...filters } = query;
    const payload = await this.reportsService.exportReport(
      type,
      format,
      filters,
    );

    res.setHeader('Content-Type', payload.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${payload.fileName}"`,
    );
    res.send(payload.content);
  }
}
