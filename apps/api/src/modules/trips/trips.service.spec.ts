import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  CustomerPaymentDirection,
  CustomerPaymentMethod,
  ExpenseCategory,
  ExpenseDocType,
  ExpensePaymentStatus,
  ExpenseType,
  PaymentStatusLabel,
  TripStatus,
} from '@aar/database';
import { WithholdMode } from '@aar/shared-domain';
import type { PrismaService } from '../../prisma/prisma.service';
import { TripsService } from './trips.service';

interface TripRecordFixture {
  id: string;
  tripNo: string;
  tripDate: Date;
  fromLocation: string;
  toLocation: string;
  customerId: string;
  routeId: string | null;
  vehicleId: string | null;
  plateSnapshot: string | null;
  driverId: string | null;
  driverNameSnapshot: string | null;
  loadDesc: string | null;
  weightKg: number | null;
  ratePerKg: number | null;
  freightAmount: number;
  vatRate: number;
  withholdMode: string;
  status: TripStatus;
  invoiceId: string | null;
  driverBonus: number | null;
  fuelAmount: number | null;
  fuelCariId: string | null;
  fuelReceiptNo: string | null;
  fuelIsInvoiced: boolean;
  notes: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  customer: { id: string; name: string };
  fuelCari: { id: string; name: string } | null;
  route: {
    id: string;
    fromLocation: string;
    toLocation: string;
    ratePerKg: number;
  } | null;
  vehicle: { id: string; plate: string } | null;
  driver: { id: string; name: string } | null;
  invoice: {
    id: string;
    invoiceNo: string;
    invoiceDate: Date;
    paymentStatusLabel: PaymentStatusLabel;
  } | null;
}

interface TripsTxMock {
  $executeRaw: ReturnType<typeof mock.fn>;
  $queryRaw: ReturnType<typeof mock.fn>;
  customer: { findUnique: ReturnType<typeof mock.fn> };
  route: { findUnique: ReturnType<typeof mock.fn> };
  vehicle: { findUnique: ReturnType<typeof mock.fn> };
  driver: { findUnique: ReturnType<typeof mock.fn> };
  tripSequence: { update: ReturnType<typeof mock.fn> };
  invoice: { deleteMany: ReturnType<typeof mock.fn> };
  expense: {
    findFirst: ReturnType<typeof mock.fn>;
    create: ReturnType<typeof mock.fn>;
    update: ReturnType<typeof mock.fn>;
    deleteMany: ReturnType<typeof mock.fn>;
  };
  customerPayment: {
    upsert: ReturnType<typeof mock.fn>;
    deleteMany: ReturnType<typeof mock.fn>;
  };
  trip: {
    create: ReturnType<typeof mock.fn>;
    findUnique: ReturnType<typeof mock.fn>;
    update: ReturnType<typeof mock.fn>;
    delete: ReturnType<typeof mock.fn>;
  };
}

function makeTripRecord(
  overrides: Partial<TripRecordFixture> = {},
): TripRecordFixture {
  const now = new Date('2026-03-15T06:00:00.000Z');
  return {
    id: 'trip-1',
    tripNo: 'NK-2026-000001',
    tripDate: now,
    fromLocation: 'İstanbul',
    toLocation: 'Ankara',
    customerId: 'cust-marmara',
    routeId: 'route-ist-ank',
    vehicleId: 'veh-34abc123',
    plateSnapshot: '34 ABC 123',
    driverId: 'drv-mehmet',
    driverNameSnapshot: 'Mehmet Yılmaz',
    loadDesc: 'Paletli gıda sevkiyatı',
    weightKg: 10000,
    ratePerKg: 1.5,
    freightAmount: 15000,
    vatRate: 20,
    withholdMode: WithholdMode.AUTO,
    status: TripStatus.COMPLETED,
    invoiceId: overrides.invoice?.id ?? null,
    driverBonus: null,
    fuelAmount: null,
    fuelCariId: null,
    fuelReceiptNo: null,
    fuelIsInvoiced: false,
    notes: null,
    createdById: 'user-ops',
    createdAt: now,
    updatedAt: now,
    customer: { id: 'cust-marmara', name: 'Marmara Lojistik A.Ş.' },
    fuelCari: null,
    route: {
      id: 'route-ist-ank',
      fromLocation: 'İstanbul',
      toLocation: 'Ankara',
      ratePerKg: 1.5,
    },
    vehicle: { id: 'veh-34abc123', plate: '34 ABC 123' },
    driver: { id: 'drv-mehmet', name: 'Mehmet Yılmaz' },
    invoice: null,
    ...overrides,
  };
}

function createTripsHarness() {
  const txMock: TripsTxMock = {
    $executeRaw: mock.fn(),
    $queryRaw: mock.fn(),
    customer: { findUnique: mock.fn() },
    route: { findUnique: mock.fn() },
    vehicle: { findUnique: mock.fn() },
    driver: { findUnique: mock.fn() },
    tripSequence: { update: mock.fn() },
    invoice: { deleteMany: mock.fn() },
    expense: {
      findFirst: mock.fn(),
      create: mock.fn(),
      update: mock.fn(),
      deleteMany: mock.fn(),
    },
    customerPayment: {
      upsert: mock.fn(),
      deleteMany: mock.fn(),
    },
    trip: {
      create: mock.fn(),
      findUnique: mock.fn(),
      update: mock.fn(),
      delete: mock.fn(),
    },
  };

  txMock.$executeRaw.mock.mockImplementation(async () => 1);
  txMock.$queryRaw.mock.mockImplementation(async () => [
    { year: 2026, last_seq: 0 },
  ]);
  txMock.tripSequence.update.mock.mockImplementation(async () => ({
    year: 2026,
    lastSeq: 1,
  }));

  const prismaMock = {
    $transaction: mock.fn(async <T>(cb: (tx: TripsTxMock) => Promise<T>) =>
      cb(txMock),
    ),
    trip: txMock.trip,
  };

  const service = new TripsService(prismaMock as unknown as PrismaService);
  return { service, txMock, prismaMock };
}

describe('TripsService.create tripNo formatting and calculations', () => {
  it('allocates NK-YYYY-000001 for the first trip of a year and zero-pads subsequent sequences', async () => {
    const { service, txMock } = createTripsHarness();

    txMock.customer.findUnique.mock.mockImplementation(async () => ({
      id: 'cust-marmara',
    }));
    txMock.vehicle.findUnique.mock.mockImplementation(async () => ({
      id: 'veh-34abc123',
      plate: '34 ABC 123',
    }));
    txMock.driver.findUnique.mock.mockImplementation(async () => ({
      id: 'drv-mehmet',
      name: 'Mehmet Yılmaz',
    }));

    txMock.$queryRaw.mock.mockImplementationOnce(async () => [
      { year: 2026, last_seq: 0 },
    ]);
    txMock.trip.create.mock.mockImplementationOnce(
      async (args: { data: { tripNo: string; freightAmount: number } }) =>
        makeTripRecord({
          tripNo: args.data.tripNo,
          freightAmount: args.data.freightAmount,
        }),
    );

    const first = await service.create({
      tripDate: '2026-01-12',
      customerId: 'cust-marmara',
      vehicleId: 'veh-34abc123',
      driverId: 'drv-mehmet',
      fromLocation: 'İstanbul',
      toLocation: 'Ankara',
      weightKg: 10000,
      ratePerKg: 1.5,
      vatRate: 20,
      withholdMode: WithholdMode.AUTO,
    });

    assert.equal(first.tripNo, 'NK-2026-000001');
    assert.equal(first.baseAmount, 15000);
    assert.equal(first.vatAmount, 3000);
    assert.equal(first.grossTotal, 18000);
    assert.equal(first.withholdAmount, 600);
    assert.equal(first.netCollectible, 17400);

    const firstSeqUpdate = txMock.tripSequence.update.mock.calls[0]?.arguments[0] as {
      where: { year: number };
      data: { lastSeq: number };
    };
    assert.deepEqual(firstSeqUpdate, {
      where: { year: 2026 },
      data: { lastSeq: 1 },
    });

    txMock.$queryRaw.mock.mockImplementationOnce(async () => [
      { year: 2026, last_seq: 41 },
    ]);
    txMock.trip.create.mock.mockImplementationOnce(
      async (args: { data: { tripNo: string } }) =>
        makeTripRecord({ tripNo: args.data.tripNo }),
    );

    const next = await service.create({
      tripDate: '2026-02-20',
      customerId: 'cust-marmara',
      fromLocation: 'Bursa',
      toLocation: 'İzmir',
      freightAmount: 15000,
    });

    assert.equal(next.tripNo, 'NK-2026-000042');
  });

  it('uses Europe/Istanbul calendar year when allocating sequence near year boundary', async () => {
    const { service, txMock } = createTripsHarness();
    txMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-marmara',
    }));
    txMock.$queryRaw.mock.mockImplementationOnce(async () => [
      { year: 2027, last_seq: 0 },
    ]);
    txMock.trip.create.mock.mockImplementationOnce(
      async (args: { data: { tripNo: string } }) =>
        makeTripRecord({ tripNo: args.data.tripNo }),
    );

    // 2026-12-31T22:30:00Z is 2027-01-01T01:30:00+03:00 in Europe/Istanbul.
    const result = await service.create({
      tripDate: '2026-12-31T22:30:00.000Z',
      customerId: 'cust-marmara',
      fromLocation: 'Kocaeli',
      toLocation: 'Konya',
      freightAmount: 12000,
    });

    assert.equal(result.tripNo, 'NK-2027-000001');
  });

  it('rejects unsupported VAT rates and mismatched customer routes', async () => {
    const { service, txMock } = createTripsHarness();

    await assert.rejects(
      () =>
        service.create({
          tripDate: '2026-03-01',
          customerId: 'cust-marmara',
          fromLocation: 'İstanbul',
          toLocation: 'Ankara',
          freightAmount: 10000,
          vatRate: 18 as unknown as 20,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    txMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-marmara',
    }));
    txMock.route.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'route-other',
      customerId: 'cust-anadolu',
      fromLocation: 'İzmir',
      toLocation: 'Antalya',
      ratePerKg: 2,
    }));

    await assert.rejects(
      () =>
        service.create({
          tripDate: '2026-03-01',
          customerId: 'cust-marmara',
          routeId: 'route-other',
          freightAmount: 10000,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
  });
});

describe('TripsService locked (invoiced) trip protection', () => {
  const lockedExistingTrip = {
    ...makeTripRecord(),
    invoice: { id: 'inv-2026-01' },
  };

  it('rejects customer_id change on a locked trip with 400', async () => {
    const { service, txMock } = createTripsHarness();
    txMock.trip.findUnique.mock.mockImplementationOnce(
      async () => lockedExistingTrip,
    );

    await assert.rejects(
      () => service.update('trip-1', { customerId: 'cust-anadolu' }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
    assert.equal(txMock.trip.update.mock.callCount(), 0);
  });

  it('rejects freight_amount change directly or via weightKg/ratePerKg on a locked trip with 400', async () => {
    const { service, txMock } = createTripsHarness();

    txMock.trip.findUnique.mock.mockImplementationOnce(
      async () => lockedExistingTrip,
    );
    await assert.rejects(
      () => service.update('trip-1', { freightAmount: 18000 }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    txMock.trip.findUnique.mock.mockImplementationOnce(
      async () => lockedExistingTrip,
    );
    await assert.rejects(
      () => service.update('trip-1', { weightKg: 12000 }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    assert.equal(txMock.trip.update.mock.callCount(), 0);
  });

  it('rejects vat_rate change on a locked trip with 400', async () => {
    const { service, txMock } = createTripsHarness();
    txMock.trip.findUnique.mock.mockImplementationOnce(
      async () => lockedExistingTrip,
    );

    await assert.rejects(
      () => service.update('trip-1', { vatRate: 10 }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
    assert.equal(txMock.trip.update.mock.callCount(), 0);
  });

  it('rejects withhold_mode change on a locked trip with 400', async () => {
    const { service, txMock } = createTripsHarness();
    txMock.trip.findUnique.mock.mockImplementationOnce(
      async () => lockedExistingTrip,
    );

    await assert.rejects(
      () => service.update('trip-1', { withholdMode: WithholdMode.NONE }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
    assert.equal(txMock.trip.update.mock.callCount(), 0);
  });

  it('rejects status change via update or updateStatus on a locked trip with 400', async () => {
    const { service, txMock } = createTripsHarness();

    txMock.trip.findUnique.mock.mockImplementationOnce(
      async () => lockedExistingTrip,
    );
    await assert.rejects(
      () => service.update('trip-1', { status: TripStatus.CANCELLED }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    txMock.trip.findUnique.mock.mockImplementationOnce(
      async () => lockedExistingTrip,
    );
    await assert.rejects(
      () => service.updateStatus('trip-1', { status: TripStatus.ON_ROAD }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    assert.equal(txMock.trip.update.mock.callCount(), 0);
  });

  it('allows updating non-locked fields on an invoiced trip when locked fields stay unchanged', async () => {
    const { service, txMock } = createTripsHarness();
    const updatedRecord = makeTripRecord({
      loadDesc: 'Soğuk zincir süt ürünleri',
      invoice: {
        id: 'inv-2026-01',
        invoiceNo: 'FTR-2026-001',
        invoiceDate: new Date('2026-03-16T00:00:00.000Z'),
        paymentStatusLabel: PaymentStatusLabel.UNPAID,
      },
    });

    txMock.trip.findUnique.mock.mockImplementationOnce(
      async () => lockedExistingTrip,
    );
    txMock.trip.update.mock.mockImplementationOnce(async () => updatedRecord);

    const result = await service.update('trip-1', {
      loadDesc: 'Soğuk zincir süt ürünleri',
      customerId: lockedExistingTrip.customerId,
      vatRate: 20,
      withholdMode: WithholdMode.AUTO,
      status: TripStatus.COMPLETED,
    });

    assert.equal(result.loadDesc, 'Soğuk zincir süt ürünleri');
    assert.equal(result.isInvoiced, true);
    assert.equal(txMock.trip.update.mock.callCount(), 1);
  });

  it('deletes linked expenses in a transaction before deleting the trip without deleting invoices', async () => {
    const { service, txMock, prismaMock } = createTripsHarness();
    const callOrder: string[] = [];

    txMock.trip.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'trip-1',
    }));
    txMock.expense.deleteMany.mock.mockImplementationOnce(async () => {
      callOrder.push('expense.deleteMany');
      return { count: 2 };
    });
    txMock.trip.delete.mock.mockImplementationOnce(async () => {
      callOrder.push('trip.delete');
      return { id: 'trip-1' };
    });

    const removed = await service.remove('trip-1');

    assert.deepEqual(removed, { deleted: true, id: 'trip-1' });
    assert.equal(prismaMock.$transaction.mock.callCount(), 1);
    assert.deepEqual(callOrder, ['expense.deleteMany', 'trip.delete']);
    assert.equal(txMock.invoice.deleteMany.mock.callCount(), 0);
    assert.deepEqual(txMock.expense.deleteMany.mock.calls[0]?.arguments, [
      { where: { tripId: 'trip-1' } },
    ]);
    assert.deepEqual(txMock.trip.delete.mock.calls[0]?.arguments, [
      { where: { id: 'trip-1' } },
    ]);

    txMock.trip.findUnique.mock.mockImplementationOnce(async () => null);
    await assert.rejects(() => service.remove('missing'), NotFoundException);
    assert.equal(txMock.invoice.deleteMany.mock.callCount(), 0);
    assert.equal(txMock.expense.deleteMany.mock.callCount(), 1);
    assert.equal(txMock.trip.delete.mock.callCount(), 1);
  });

  it('enriches trip responses with origin, destination, cargoDescription, invoiceId, and customerName', async () => {
    const { service, txMock } = createTripsHarness();

    txMock.trip.findUnique.mock.mockImplementationOnce(async () =>
      makeTripRecord({
        fromLocation: 'İzmir',
        toLocation: 'Bursa',
        loadDesc: 'Tekstil kolileri',
        customer: { id: 'cust-ege', name: 'Ege Tekstil Sanayi A.Ş.' },
        invoice: {
          id: 'inv-2026-44',
          invoiceNo: 'FTR-2026-044',
          invoiceDate: new Date('2026-03-18T00:00:00.000Z'),
          paymentStatusLabel: PaymentStatusLabel.UNPAID,
        },
      }),
    );

    const invoicedTrip = await service.findOne('trip-1');

    assert.equal(invoicedTrip.origin, 'İzmir');
    assert.equal(invoicedTrip.destination, 'Bursa');
    assert.equal(invoicedTrip.cargoDescription, 'Tekstil kolileri');
    assert.equal(invoicedTrip.invoiceId, 'inv-2026-44');
    assert.equal(invoicedTrip.customerName, 'Ege Tekstil Sanayi A.Ş.');
    assert.equal(invoicedTrip.isInvoiced, true);

    txMock.trip.findUnique.mock.mockImplementationOnce(async () =>
      makeTripRecord({
        loadDesc: null,
        invoice: null,
      }),
    );

    const uninvoicedTrip = await service.findOne('trip-2');

    assert.equal(uninvoicedTrip.cargoDescription, null);
    assert.equal(uninvoicedTrip.invoiceId, null);
    assert.equal(uninvoicedTrip.isInvoiced, false);
  });
});

describe('TripsService operational cost sync on invoiced trips', () => {
  const invoicedTripInvoice = {
    id: 'inv-2026-01',
    invoiceNo: 'FTR-2026-001',
    invoiceDate: new Date('2026-03-16T00:00:00.000Z'),
    paymentStatusLabel: PaymentStatusLabel.UNPAID,
  };

  it('rejects tripDate, origin/destination, and routeId changes on an invoiced trip', async () => {
    const { service, txMock } = createTripsHarness();
    const lockedTrip = {
      ...makeTripRecord({ invoice: invoicedTripInvoice }),
      invoice: { id: 'inv-2026-01' },
    };

    txMock.trip.findUnique.mock.mockImplementationOnce(async () => lockedTrip);
    await assert.rejects(
      () => service.update('trip-1', { tripDate: '2026-03-20' }),
      BadRequestException,
    );

    txMock.trip.findUnique.mock.mockImplementationOnce(async () => lockedTrip);
    await assert.rejects(
      () => service.update('trip-1', { fromLocation: 'Bursa' }),
      BadRequestException,
    );

    txMock.trip.findUnique.mock.mockImplementationOnce(async () => lockedTrip);
    await assert.rejects(
      () => service.update('trip-1', { routeId: 'route-other' }),
      BadRequestException,
    );

    assert.equal(txMock.trip.update.mock.callCount(), 0);
  });

  it('allows updating operational cost fields and notes on an invoiced trip and syncs bonus, invoiced fuel VAT, and fuel offset', async () => {
    const { service, txMock } = createTripsHarness();
    const lockedTrip = {
      ...makeTripRecord({ invoice: invoicedTripInvoice }),
      invoice: { id: 'inv-2026-01' },
    };
    const updatedTrip = makeTripRecord({
      invoice: invoicedTripInvoice,
      driverBonus: 1500,
      fuelAmount: 12000,
      fuelCariId: 'cari-opet',
      fuelCari: { id: 'cari-opet', name: 'Opet Petrolcülük A.Ş.' },
      fuelReceiptNo: 'YKT-2026-441',
      fuelIsInvoiced: true,
      notes: 'Gece teslimatı ek harcırah onaylandı',
    });

    txMock.trip.findUnique.mock.mockImplementationOnce(async () => lockedTrip);
    txMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cari-opet',
    }));
    txMock.trip.update.mock.mockImplementationOnce(async () => updatedTrip);
    txMock.expense.findFirst.mock.mockImplementation(async () => null);

    const result = await service.update(
      'trip-1',
      {
        driverBonus: 1500,
        fuelAmount: 12000,
        fuelCariId: 'cari-opet',
        fuelReceiptNo: 'YKT-2026-441',
        fuelIsInvoiced: true,
        notes: 'Gece teslimatı ek harcırah onaylandı',
      },
      'user-accountant',
    );

    assert.equal(result.isInvoiced, true);
    assert.equal(result.driverBonus, 1500);
    assert.equal(result.fuelAmount, 12000);
    assert.equal(result.fuelCariId, 'cari-opet');
    assert.equal(result.fuelCariName, 'Opet Petrolcülük A.Ş.');
    assert.equal(result.fuelReceiptNo, 'YKT-2026-441');
    assert.equal(result.fuelIsInvoiced, true);
    assert.equal(result.notes, 'Gece teslimatı ek harcırah onaylandı');

    assert.equal(txMock.expense.create.mock.callCount(), 2);

    const bonusCreate = txMock.expense.create.mock.calls[0]?.arguments[0] as {
      data: Record<string, unknown>;
    };
    assert.deepEqual(bonusCreate.data, {
      expenseDate: updatedTrip.tripDate,
      type: ExpenseType.EXPENSE,
      category: ExpenseCategory.SOFOR_GIDERI,
      docType: ExpenseDocType.UNINVOICED,
      amount: 1500,
      vatAmount: 0,
      vehicleId: 'veh-34abc123',
      plateRef: '34 ABC 123',
      paymentStatus: ExpensePaymentStatus.ODENDI,
      paymentMethod: CustomerPaymentMethod.NAKIT,
      paidAt: updatedTrip.tripDate,
      description: 'Sefer Sürücü Primi (NK-2026-000001)',
      tripId: 'trip-1',
      autoSource: 'TRIP_DRIVER_BONUS',
      createdById: 'user-accountant',
    });

    const fuelCreate = txMock.expense.create.mock.calls[1]?.arguments[0] as {
      data: Record<string, unknown>;
    };
    assert.deepEqual(fuelCreate.data, {
      expenseDate: updatedTrip.tripDate,
      type: ExpenseType.EXPENSE,
      category: ExpenseCategory.YAKIT,
      docType: ExpenseDocType.INVOICED,
      amount: 12000,
      vatAmount: 2000,
      cariId: 'cari-opet',
      firmName: 'Opet Petrolcülük A.Ş.',
      invoiceNo: 'YKT-2026-441',
      vehicleId: 'veh-34abc123',
      plateRef: '34 ABC 123',
      paymentStatus: ExpensePaymentStatus.ODENDI,
      paymentMethod: CustomerPaymentMethod.CARI_MAHSUP,
      paidAt: updatedTrip.tripDate,
      description: 'Sefer Yakıt Gideri (NK-2026-000001)',
      tripId: 'trip-1',
      autoSource: 'TRIP_FUEL',
      createdById: 'user-accountant',
    });

    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 1);
    const offsetUpsert = txMock.customerPayment.upsert.mock.calls[0]
      ?.arguments[0] as {
      where: { sourceTripId: string };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    };
    assert.deepEqual(offsetUpsert.where, { sourceTripId: 'trip-1' });
    assert.equal(offsetUpsert.create.customerId, 'cari-opet');
    assert.equal(offsetUpsert.create.direction, CustomerPaymentDirection.INCOMING);
    assert.equal(
      offsetUpsert.create.paymentMethod,
      CustomerPaymentMethod.CARI_MAHSUP,
    );
    assert.equal(offsetUpsert.create.amount, 12000);
    assert.equal(offsetUpsert.create.referenceNo, 'YKT-2026-441');
    assert.equal(offsetUpsert.create.sourceTripId, 'trip-1');
    assert.equal(offsetUpsert.update.amount, 12000);
  });

  it('idempotently updates existing TRIP_DRIVER_BONUS and TRIP_FUEL expenses instead of duplicating them', async () => {
    const { service, txMock } = createTripsHarness();
    const lockedTrip = {
      ...makeTripRecord({
        invoice: invoicedTripInvoice,
        driverBonus: 1500,
        fuelAmount: 12000,
        fuelCariId: 'cari-opet',
        fuelIsInvoiced: true,
      }),
      invoice: { id: 'inv-2026-01' },
    };
    const updatedTrip = makeTripRecord({
      invoice: invoicedTripInvoice,
      driverBonus: 2000,
      fuelAmount: 9600,
      fuelCariId: 'cari-opet',
      fuelCari: { id: 'cari-opet', name: 'Opet Petrolcülük A.Ş.' },
      fuelReceiptNo: 'YKT-2026-442',
      fuelIsInvoiced: false,
    });

    txMock.trip.findUnique.mock.mockImplementationOnce(async () => lockedTrip);
    txMock.trip.update.mock.mockImplementationOnce(async () => updatedTrip);
    txMock.expense.findFirst.mock.mockImplementationOnce(
      async () => ({ id: 'exp-bonus-existing' }),
      0,
    );
    txMock.expense.findFirst.mock.mockImplementationOnce(
      async () => ({ id: 'exp-fuel-existing' }),
      1,
    );

    await service.update('trip-1', {
      driverBonus: 2000,
      fuelAmount: 9600,
      fuelReceiptNo: 'YKT-2026-442',
      fuelIsInvoiced: false,
    });

    assert.equal(txMock.expense.create.mock.callCount(), 0);
    assert.equal(txMock.expense.update.mock.callCount(), 2);

    const bonusUpdate = txMock.expense.update.mock.calls[0]?.arguments[0] as {
      where: { id: string };
      data: { amount: number; vatAmount: number };
    };
    assert.equal(bonusUpdate.where.id, 'exp-bonus-existing');
    assert.equal(bonusUpdate.data.amount, 2000);

    const fuelUpdate = txMock.expense.update.mock.calls[1]?.arguments[0] as {
      where: { id: string };
      data: { amount: number; vatAmount: number; docType: ExpenseDocType };
    };
    assert.equal(fuelUpdate.where.id, 'exp-fuel-existing');
    assert.equal(fuelUpdate.data.amount, 9600);
    assert.equal(fuelUpdate.data.vatAmount, 0);
    assert.equal(fuelUpdate.data.docType, ExpenseDocType.UNINVOICED);

    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 1);
  });

  it('deletes TRIP_FUEL expense and fuel offset payment when fuelAmount is cleared', async () => {
    const { service, txMock } = createTripsHarness();
    const lockedTrip = {
      ...makeTripRecord({
        invoice: invoicedTripInvoice,
        driverBonus: 1200,
        fuelAmount: 8400,
        fuelCariId: 'cari-opet',
      }),
      invoice: { id: 'inv-2026-01' },
    };
    const clearedTrip = makeTripRecord({
      invoice: invoicedTripInvoice,
      driverBonus: null,
      fuelAmount: null,
      fuelCariId: 'cari-opet',
      fuelCari: { id: 'cari-opet', name: 'Opet Petrolcülük A.Ş.' },
    });

    txMock.trip.findUnique.mock.mockImplementationOnce(async () => lockedTrip);
    txMock.trip.update.mock.mockImplementationOnce(async () => clearedTrip);

    await service.update('trip-1', {
      driverBonus: null,
      fuelAmount: null,
    });

    assert.equal(txMock.expense.create.mock.callCount(), 0);
    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 0);
    assert.deepEqual(
      txMock.expense.deleteMany.mock.calls.map((c) => c.arguments[0]),
      [
        { where: { tripId: 'trip-1', autoSource: 'TRIP_DRIVER_BONUS' } },
        { where: { tripId: 'trip-1', autoSource: 'TRIP_FUEL' } },
      ],
    );
    assert.deepEqual(txMock.customerPayment.deleteMany.mock.calls[0]?.arguments, [
      { where: { sourceTripId: 'trip-1' } },
    ]);
  });

  it('deletes fuel offset payment while keeping cash TRIP_FUEL expense when fuelCariId is cleared', async () => {
    const { service, txMock } = createTripsHarness();
    const lockedTrip = {
      ...makeTripRecord({
        invoice: invoicedTripInvoice,
        fuelAmount: 6000,
        fuelCariId: 'cari-opet',
        fuelIsInvoiced: true,
      }),
      invoice: { id: 'inv-2026-01' },
    };
    const cashFuelTrip = makeTripRecord({
      invoice: invoicedTripInvoice,
      fuelAmount: 6000,
      fuelCariId: null,
      fuelCari: null,
      fuelIsInvoiced: true,
    });

    txMock.trip.findUnique.mock.mockImplementationOnce(async () => lockedTrip);
    txMock.trip.update.mock.mockImplementationOnce(async () => cashFuelTrip);
    txMock.expense.findFirst.mock.mockImplementationOnce(async () => ({
      id: 'exp-fuel-existing',
    }));

    await service.update('trip-1', {
      fuelCariId: null,
    });

    assert.equal(txMock.expense.update.mock.callCount(), 1);
    const fuelUpdate = txMock.expense.update.mock.calls[0]?.arguments[0] as {
      data: {
        cariId: string | null;
        paymentMethod: CustomerPaymentMethod;
        vatAmount: number;
      };
    };
    assert.equal(fuelUpdate.data.cariId, null);
    assert.equal(fuelUpdate.data.paymentMethod, CustomerPaymentMethod.NAKIT);
    assert.equal(fuelUpdate.data.vatAmount, 1000);

    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 0);
    assert.deepEqual(txMock.customerPayment.deleteMany.mock.calls[0]?.arguments, [
      { where: { sourceTripId: 'trip-1' } },
    ]);
  });

  it('throws NotFoundException when fuelCariId does not exist', async () => {
    const { service, txMock } = createTripsHarness();
    const lockedTrip = {
      ...makeTripRecord({ invoice: invoicedTripInvoice }),
      invoice: { id: 'inv-2026-01' },
    };

    txMock.trip.findUnique.mock.mockImplementationOnce(async () => lockedTrip);
    txMock.customer.findUnique.mock.mockImplementationOnce(async () => null);

    await assert.rejects(
      () => service.update('trip-1', { fuelCariId: 'cari-missing' }),
      NotFoundException,
    );
    assert.equal(txMock.trip.update.mock.callCount(), 0);
  });
});
