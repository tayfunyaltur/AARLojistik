import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { DriverLedgerController } from './driver-ledger.controller';
import { DriverLedgerService } from './driver-ledger.service';
import { SalaryCronService } from './salary-cron.service';

@Module({
  imports: [PrismaModule],
  controllers: [DriverLedgerController],
  providers: [DriverLedgerService, SalaryCronService],
  exports: [DriverLedgerService, SalaryCronService],
})
export class DriverLedgerModule {}
