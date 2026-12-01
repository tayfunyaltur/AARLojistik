import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import {
  DriverLedgerType,
  ExpenseCategory,
  ExpenseDocType,
  ExpenseType,
  TripStatus,
} from '@aar/database';
import { WithholdMode } from '@aar/shared-domain';
import type { PrismaService } from '../../prisma/prisma.service';
import { ReportsService } from './reports.service';

interface ReportsPrismaMock {
  vehicle: { findMany: ReturnType<typeof mock.fn> };
  trip: { findMany: ReturnType<typeof mock.fn> };
  expense: { findMany: ReturnType<typeof mock.fn> };
  driverLedger: { findMany: ReturnType<typeof mock.fn> };
  invoice: { findMany: ReturnType<typeof mock.fn> };
  customerPayment: { findMany: ReturnType<typeof mock.fn> };
}

function createReportsHarness() {
  const prismaMock: ReportsPrismaMock = {
    vehicle: { findMany: mock.fn() },
    trip: { findMany: mock.fn() },
    expense: { findMany: mock.fn() },
    driverLedger: { findMany: mock.fn() },
    invoice: { findMany: mock.fn() },
    customerPayment: { findMany: mock.fn() },
  };

  prismaMock.vehicle.findMany.mock.mockImplementation(async () => []);
  prismaMock.trip.findMany.mock.mockImplementation(async () => []);
  prismaMock.expense.findMany.mock.mockImplementation(async () => []);
  prismaMock.driverLedger.findMany.mock.mockImplementation(async () => []);
  prismaMock.invoice.findMany.mock.mockImplementation(async () => []);
  prismaMock.customerPayment.findMany.mock.mockImplementation(async () => []);

  const service = new ReportsService(prismaMock as unknown as PrismaService);
  return { service, prismaMock };
}

describe('ReportsService.getVehicleEarnings', () => {
  it('excludes driver earnings in trip mode and never queries driverLedger', async () => {
    const { service, prismaMock } = createReportsHarness();

    prismaMock.vehicle.findMany.mock.mockImplementationOnce(async () => [
      {
        id: 'veh-1',
        plate: '34 ABC 123',
        plateKey: '34ABC123',
        currentDriver: { name: 'Mehmet Yılmaz' },
      },
    ]);

    prismaMock.trip.findMany.mock.mockImplementationOnce(async () => [
      {
        id: 'trip-1',
        tripNo: 'NK-2026-000010',
        tripDate: new Date('2026-03-14T07:00:00.000Z'),
        vehicleId: 'veh-1',
        plateSnapshot: '34 ABC 123',
        freightAmount: 25000,
      },
    ]);

    prismaMock.expense.findMany.mock.mockImplementationOnce(async () => [
      {
        type: ExpenseType.EXPENSE,
        docType: ExpenseDocType.INVOICED,
        vehicleId: 'veh-1',
        plateRef: '34 ABC 123',
        tripId: 'trip-1',
        amount: 6000,
        vatAmount: 1000,
      },
      {
        type: ExpenseType.EXPENSE,
        docType: ExpenseDocType.UNINVOICED,
        vehicleId: 'veh-1',
        plateRef: '34 ABC 123',
        tripId: null,
        amount: 2000,
        vatAmount: 0,
      },
    ]);

    const report = await service.getVehicleEarnings({
      mode: 'trip',
      tripId: 'trip-1',
    });

    assert.equal(report.mode, 'trip');
    assert.equal(report.earningsMode, 'trip');
    assert.equal(prismaMock.driverLedger.findMany.mock.callCount(), 0);

    const row = report.items[0];
    assert.ok(row);
    assert.equal(row.completedTripsFreight, 25000);
    assert.equal(row.invoicedNetExpense, 5000);
    assert.equal(row.uninvoicedExpense, 0);
    assert.equal(row.driverEarnings, 0);
    assert.equal(row.netEarnings, 20000);
  });

  it('excludes plateless and tripless HQ expenses while including vehicle driver earnings in month mode', async () => {
    const { service, prismaMock } = createReportsHarness();

    prismaMock.vehicle.findMany.mock.mockImplementationOnce(async () => [
      {
        id: 'veh-1',
        plate: '34 ABC 123',
        plateKey: '34ABC123',
        currentDriver: { name: 'Mehmet Yılmaz' },
      },
    ]);

    prismaMock.trip.findMany.mock.mockImplementationOnce(async () => [
      {
        id: 'trip-1',
        tripNo: 'NK-2026-000010',
        tripDate: new Date('2026-03-14T07:00:00.000Z'),
        vehicleId: 'veh-1',
        plateSnapshot: '34 ABC 123',
        freightAmount: 40000,
      },
    ]);

    prismaMock.expense.findMany.mock.mockImplementationOnce(async () => [
      {
        type: ExpenseType.EXPENSE,
        docType: ExpenseDocType.INVOICED,
        vehicleId: null,
        plateRef: null,
        tripId: null,
        amount: 12000,
        vatAmount: 2000,
        trip: null,
      },
      {
        type: ExpenseType.EXPENSE,
        docType: ExpenseDocType.UNINVOICED,
        vehicleId: null,
        plateRef: '   ',
        tripId: null,
        amount: 4500,
        vatAmount: 0,
        trip: null,
      },
      {
        type: ExpenseType.EXPENSE,
        docType: ExpenseDocType.INVOICED,
        vehicleId: 'veh-1',
        plateRef: '34 ABC 123',
        tripId: null,
        amount: 7200,
        vatAmount: 1200,
        trip: null,
      },
      {
        type: ExpenseType.EXPENSE,
        docType: ExpenseDocType.UNINVOICED,
        vehicleId: null,
        plateRef: null,
        tripId: 'trip-1',
        amount: 1500,
        vatAmount: 0,
        trip: { vehicleId: 'veh-1', plateSnapshot: '34 ABC 123' },
      },
    ]);

    prismaMock.driverLedger.findMany.mock.mockImplementationOnce(async () => [
      {
        type: DriverLedgerType.SALARY_ACCRUAL,
        vehicleId: 'veh-1',
        plateRef: '34 ABC 123',
        amount: 10000,
      },
      {
        type: DriverLedgerType.TRIP_BONUS,
        vehicleId: 'veh-1',
        plateRef: '34 ABC 123',
        amount: 1500,
      },
      {
        type: DriverLedgerType.ADVANCE,
        vehicleId: 'veh-1',
        plateRef: '34 ABC 123',
        amount: 5000,
      },
    ]);

    const report = await service.getVehicleEarnings({
      mode: 'month',
      year: 2026,
      month: 3,
    });

    assert.equal(report.earningsMode, 'full');
    assert.equal(prismaMock.driverLedger.findMany.mock.callCount(), 1);

    const row = report.items[0];
    assert.ok(row);
    assert.equal(row.completedTripsFreight, 40000);
    assert.equal(row.invoicedNetExpense, 6000);
    assert.equal(row.uninvoicedExpense, 1500);
    assert.equal(row.rawUnspecifiedExpense, 0);
    assert.equal(row.driverEarnings, 11500);
    assert.equal(row.unspecifiedExpense, 11500);
    assert.equal(row.totalExpenses, 19000);
    assert.equal(row.netEarnings, 21000);
  });
});

describe('ReportsService.getGeneralReport (Basit Fark)', () => {
  it('excludes invoiced and non-completed trips from uninvoiced trip sum to avoid double-counting', async () => {
    const { service, prismaMock } = createReportsHarness();

    prismaMock.invoice.findMany.mock.mockImplementationOnce(async () => [
      {
        invoiceDate: new Date(Date.UTC(2026, 2, 16)),
        baseAmount: 30000,
        vatRate: 20,
        withholdMode: WithholdMode.AUTO,
      },
    ]);

    prismaMock.trip.findMany.mock.mockImplementationOnce(async () => [
      {
        tripDate: new Date('2026-03-10T08:00:00.000Z'),
        status: TripStatus.COMPLETED,
        freightAmount: 30000,
        vatRate: 20,
        withholdMode: WithholdMode.AUTO,
        invoice: { id: 'inv-already-billed' },
      },
      {
        tripDate: new Date('2026-03-18T08:00:00.000Z'),
        status: TripStatus.COMPLETED,
        freightAmount: 15000,
        vatRate: 20,
        withholdMode: WithholdMode.NONE,
        invoice: null,
      },
      {
        tripDate: new Date('2026-03-22T08:00:00.000Z'),
        status: TripStatus.ON_ROAD,
        freightAmount: 22000,
        vatRate: 20,
        withholdMode: WithholdMode.AUTO,
        invoice: null,
      },
    ]);

    prismaMock.expense.findMany.mock.mockImplementationOnce(async () => [
      {
        expenseDate: new Date(Date.UTC(2026, 2, 12)),
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.YAKIT,
        docType: ExpenseDocType.INVOICED,
        amount: 12000,
        vatAmount: 2000,
      },
      {
        expenseDate: new Date(Date.UTC(2026, 2, 14)),
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.OFIS_GIDERI,
        docType: ExpenseDocType.UNINVOICED,
        amount: 3000,
        vatAmount: 0,
      },
      {
        expenseDate: new Date(Date.UTC(2026, 2, 19)),
        type: ExpenseType.INCOME,
        category: ExpenseCategory.DIGER_GELIR,
        docType: ExpenseDocType.UNINVOICED,
        amount: 2000,
        vatAmount: 0,
      },
    ]);

    prismaMock.driverLedger.findMany.mock.mockImplementationOnce(async () => [
      {
        entryDate: new Date(Date.UTC(2026, 2, 28)),
        type: DriverLedgerType.SALARY_ACCRUAL,
        amount: 8000,
      },
      {
        entryDate: new Date(Date.UTC(2026, 2, 29)),
        type: DriverLedgerType.SALARY_PAYMENT,
        amount: 5000,
      },
    ]);

    prismaMock.customerPayment.findMany.mock.mockImplementationOnce(async () => [
      { amount: 20000 },
    ]);

    const report = await service.getGeneralReport({
      mode: 'month',
      year: 2026,
      month: 3,
    });

    assert.equal(report.tripCount, 3);
    assert.equal(report.completedTripCount, 2);
    assert.equal(report.invoicesBase, 30000);
    assert.equal(report.uninvoicedCompletedTripsFreight, 15000);
    assert.equal(report.otherIncome, 2000);
    assert.equal(report.totalIncome, 47000);
    assert.equal(report.invoicedNetExpenses, 10000);
    assert.equal(report.uninvoicedExpenses, 3000);
    assert.equal(report.totalNetExpenses, 13000);
    assert.equal(report.driverEarnings, 8000);
    assert.equal(report.driverPayments, 5000);
    // Basit Fark = (30000 + 15000 + 2000) - (13000 + 8000) = 26000
    assert.equal(report.simpleDiff, 26000);
    assert.equal(report.monthlySeries.length, 1);
    assert.equal(report.monthlySeries[0]?.simpleDiff, 26000);
  });

  it('rejects reversed date ranges with 400', async () => {
    const { service } = createReportsHarness();

    await assert.rejects(
      () =>
        service.getGeneralReport({
          mode: 'range',
          dateFrom: '2026-04-15',
          dateTo: '2026-04-01',
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
  });
});
