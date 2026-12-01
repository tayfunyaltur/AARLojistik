import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { DriversService } from './drivers.service';
import { FleetController } from './fleet.controller';
import { VehiclesService } from './vehicles.service';

@Module({
  imports: [PrismaModule],
  controllers: [FleetController],
  providers: [VehiclesService, DriversService],
  exports: [VehiclesService, DriversService],
})
export class FleetModule {}
