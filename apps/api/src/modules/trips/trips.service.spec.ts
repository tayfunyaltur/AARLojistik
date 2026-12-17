import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  CustomerPaymentDirection,
  CustomerPaymentMethod,
  ExpenseAutoSourceType,
  ExpenseCategory,
  ExpenseDocType,
  ExpensePaymentMethod,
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
  driverBonus: number | null;
  fuelAmount: number | null;
  fuelCustomerId: string | null;
  fuelCustomer: { id: string; name: string } | null;
  fuelInvoiced: boolean;
  fuelDocNo: string | null;
  invoiceId: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  customer: { id: string; name: string };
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
    upsert: ReturnType<typeof mock.fn>;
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
    driverBonus: null,
    fuelAmount: null,
    fuelCustomerId: null,
    fuelCustomer: null,
    fuelInvoiced: true,
    fuelDocNo: null,
    invoiceId: overrides.invoice?.id ?? null,
    createdById: 'user-ops',
    createdAt: now,
    updatedAt: now,
    customer: { id: 'cust-marmara', name: 'Marmara Lojistik A.Ş.' },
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
      upsert: mock.fn(),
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

interface StoredExpense {
  id: string;
  expenseDate: Date;
  type: ExpenseType;
  category: ExpenseCategory;
  docType: ExpenseDocType;
  vatAmount: number;
  amount: number;
  paymentStatus?: ExpensePaymentStatus;
  paymentMethod?: ExpensePaymentMethod | null;
  paidAt?: Date | null;
  cariId?: string | null;
  vehicleId: string | null;
  plateRef: string | null;
  tripId: string | null;
  autoSourceType: ExpenseAutoSourceType | null;
  firmName: string | null;
  invoiceNo: string | null;
  description: string | null;
  createdById: string | null;
}

interface StoredCustomerPayment {
  id: string;
  customerId: string;
  paymentDate: Date;
  amount: number;
  direction?: CustomerPaymentDirection;
  paymentMethod: CustomerPaymentMethod;
  tripId: string | null;
  linkedExpenseId: string | null;
  note: string | null;
  createdById: string | null;
}

interface ExpenseUpsertArgs {
  where: {
    tripId_autoSourceType: {
      tripId: string;
      autoSourceType: ExpenseAutoSourceType;
    };
  };
  update: Partial<StoredExpense>;
  create: Omit<
    StoredExpense,
    'id' | 'firmName' | 'invoiceNo' | 'description'
  > & {
    firmName?: string | null;
    invoiceNo?: string | null;
    description?: string | null;
  };
}

interface ExpenseDeleteManyArgs {
  where: {
    tripId?: string;
    autoSourceType?:
      | ExpenseAutoSourceType
      | { in: ExpenseAutoSourceType[] };
  };
}

interface PaymentUpsertArgs {
  where: { tripId: string };
  update: Partial<StoredCustomerPayment>;
  create: Omit<StoredCustomerPayment, 'id'>;
}

interface PaymentDeleteManyArgs {
  where: { tripId?: string };
}

function createAutoRecordsHarness() {
  const { service, txMock, prismaMock } = createTripsHarness();
  const customers = new Map<string, { id: string; name: string }>([
    ['cust-dorteller', { id: 'cust-dorteller', name: 'Dörteller' }],
    ['cust-anadolu', { id: 'cust-anadolu', name: 'Anadolu Lojistik' }],
  ]);
  const vehicles = new Map<string, { id: string; plate: string }>([
    ['veh-34abc123', { id: 'veh-34abc123', plate: '34 ABC 123' }],
  ]);
  const drivers = new Map<string, { id: string; name: string }>([
    ['drv-mehmet', { id: 'drv-mehmet', name: 'Mehmet Yılmaz' }],
  ]);

  const trips = new Map<string, TripRecordFixture>();
  const expenses: StoredExpense[] = [];
  const payments: StoredCustomerPayment[] = [];
  const deleteLog: string[] = [];
  let expenseSeq = 0;
  let paymentSeq = 0;
  let tripSeq = 0;

  txMock.customer.findUnique.mock.mockImplementation(
    async (args: { where: { id: string } }) =>
      customers.get(args.where.id) ?? null,
  );
  txMock.vehicle.findUnique.mock.mockImplementation(
    async (args: { where: { id: string } }) =>
      vehicles.get(args.where.id) ?? null,
  );
  txMock.driver.findUnique.mock.mockImplementation(
    async (args: { where: { id: string } }) =>
      drivers.get(args.where.id) ?? null,
  );

  txMock.trip.create.mock.mockImplementation(
    async (args: { data: Partial<TripRecordFixture> }) => {
      const id = `trip-${++tripSeq}`;
      const customerId = args.data.customerId ?? 'cust-dorteller';
      const customer = customers.get(customerId) ?? {
        id: customerId,
        name: 'Bilinmeyen Müşteri',
      };
      const fuelCustomerId = args.data.fuelCustomerId ?? null;
      const fuelCustomer = fuelCustomerId
        ? (customers.get(fuelCustomerId) ?? null)
        : null;
      const vehicleId = args.data.vehicleId ?? null;
      const vehicle = vehicleId ? (vehicles.get(vehicleId) ?? null) : null;
      const driverId = args.data.driverId ?? null;
      const driver = driverId ? (drivers.get(driverId) ?? null) : null;

      const record = makeTripRecord({
        id,
        tripNo: args.data.tripNo ?? `NK-2026-00000${tripSeq}`,
        tripDate: args.data.tripDate ?? new Date('2026-03-15T00:00:00.000+03:00'),
        fromLocation: args.data.fromLocation ?? 'İstanbul',
        toLocation: args.data.toLocation ?? 'Ankara',
        customerId,
        customer,
        routeId: args.data.routeId ?? null,
        route: null,
        vehicleId,
        plateSnapshot: args.data.plateSnapshot ?? null,
        vehicle,
        driverId,
        driverNameSnapshot: args.data.driverNameSnapshot ?? null,
        driver,
        freightAmount: args.data.freightAmount ?? 15000,
        vatRate: args.data.vatRate ?? 20,
        withholdMode: args.data.withholdMode ?? WithholdMode.AUTO,
        status: args.data.status ?? TripStatus.WAITING,
        driverBonus: args.data.driverBonus ?? null,
        fuelAmount: args.data.fuelAmount ?? null,
        fuelCustomerId,
        fuelCustomer,
        fuelInvoiced: args.data.fuelInvoiced ?? true,
        fuelDocNo: args.data.fuelDocNo ?? null,
        createdById: args.data.createdById ?? null,
        invoice: null,
      });

      trips.set(id, record);
      return record;
    },
  );

  txMock.trip.findUnique.mock.mockImplementation(
    async (args: { where: { id: string } }) => trips.get(args.where.id) ?? null,
  );

  txMock.trip.update.mock.mockImplementation(
    async (args: { where: { id: string }; data: Partial<TripRecordFixture> }) => {
      const existing = trips.get(args.where.id);
      if (!existing) {
        throw new Error(`Trip not found in harness: ${args.where.id}`);
      }
      const nextFuelCustomerId =
        args.data.fuelCustomerId !== undefined
          ? args.data.fuelCustomerId
          : existing.fuelCustomerId;
      const nextFuelCustomer = nextFuelCustomerId
        ? (customers.get(nextFuelCustomerId) ?? null)
        : null;
      const updated: TripRecordFixture = {
        ...existing,
        ...args.data,
        fuelCustomerId: nextFuelCustomerId,
        fuelCustomer: nextFuelCustomer,
      };
      trips.set(args.where.id, updated);
      return updated;
    },
  );

  txMock.trip.delete.mock.mockImplementation(
    async (args: { where: { id: string } }) => {
      deleteLog.push('trip.delete');
      const existing = trips.get(args.where.id);
      trips.delete(args.where.id);
      return existing ?? { id: args.where.id };
    },
  );

  txMock.expense.upsert.mock.mockImplementation(async (args: ExpenseUpsertArgs) => {
    const { tripId, autoSourceType } = args.where.tripId_autoSourceType;
    const existing = expenses.find(
      (item) =>
        item.tripId === tripId && item.autoSourceType === autoSourceType,
    );
    if (existing) {
      Object.assign(existing, args.update);
      return existing;
    }
    const created: StoredExpense = {
      id: `exp-${++expenseSeq}`,
      ...args.create,
      firmName: args.create.firmName ?? null,
      invoiceNo: args.create.invoiceNo ?? null,
      description: args.create.description ?? null,
    };
    expenses.push(created);
    return created;
  });

  txMock.expense.deleteMany.mock.mockImplementation(
    async (args: ExpenseDeleteManyArgs) => {
      deleteLog.push('expense.deleteMany');
      let removed = 0;
      for (let i = expenses.length - 1; i >= 0; i -= 1) {
        const item = expenses[i];
        if (!item) continue;
        if (args.where.tripId && item.tripId !== args.where.tripId) {
          continue;
        }
        if (args.where.autoSourceType !== undefined) {
          if (typeof args.where.autoSourceType === 'string') {
            if (item.autoSourceType !== args.where.autoSourceType) continue;
          } else if (
            item.autoSourceType === null ||
            !args.where.autoSourceType.in.includes(item.autoSourceType)
          ) {
            continue;
          }
        }
        expenses.splice(i, 1);
        removed += 1;
      }
      return { count: removed };
    },
  );

  txMock.customerPayment.upsert.mock.mockImplementation(
    async (args: PaymentUpsertArgs) => {
      const existing = payments.find(
        (item) => item.tripId === args.where.tripId,
      );
      if (existing) {
        Object.assign(existing, args.update);
        return existing;
      }
      const created: StoredCustomerPayment = {
        id: `pay-${++paymentSeq}`,
        ...args.create,
      };
      payments.push(created);
      return created;
    },
  );

  txMock.customerPayment.deleteMany.mock.mockImplementation(
    async (args: PaymentDeleteManyArgs) => {
      deleteLog.push('customerPayment.deleteMany');
      let removed = 0;
      for (let i = payments.length - 1; i >= 0; i -= 1) {
        const item = payments[i];
        if (!item) continue;
        if (args.where.tripId && item.tripId !== args.where.tripId) {
          continue;
        }
        payments.splice(i, 1);
        removed += 1;
      }
      return { count: removed };
    },
  );

  return { service, txMock, prismaMock, expenses, payments, trips, deleteLog };
}

describe('TripsService automated trip expenses and fuel-offset lifecycle', () => {
  it('creates an uninvoiced SOFOR_GIDERI auto-expense linked to tripId and vehicle plate when driverBonus is 1700', async () => {
    const { service, expenses, payments } = createAutoRecordsHarness();

    const created = await service.create(
      {
        tripDate: '2026-03-15',
        customerId: 'cust-dorteller',
        vehicleId: 'veh-34abc123',
        driverId: 'drv-mehmet',
        fromLocation: 'İstanbul',
        toLocation: 'Ankara',
        freightAmount: 18000,
        driverBonus: 1700,
      },
      'user-ops',
    );

    assert.equal(created.driverBonus, 1700);
    assert.equal(expenses.length, 1);
    assert.equal(payments.length, 0);

    const bonusExpense = expenses[0]!;
    assert.equal(bonusExpense.type, ExpenseType.EXPENSE);
    assert.equal(bonusExpense.category, ExpenseCategory.SOFOR_GIDERI);
    assert.equal(bonusExpense.docType, ExpenseDocType.UNINVOICED);
    assert.equal(bonusExpense.amount, 1700);
    assert.equal(bonusExpense.vatAmount, 0);
    assert.equal(
      bonusExpense.autoSourceType,
      ExpenseAutoSourceType.TRIP_DRIVER_BONUS,
    );
    assert.equal(bonusExpense.tripId, created.id);
    assert.equal(bonusExpense.vehicleId, 'veh-34abc123');
    assert.equal(bonusExpense.plateRef, '34 ABC 123');
    assert.equal(bonusExpense.createdById, 'user-ops');
    assert.deepEqual(
      bonusExpense.expenseDate,
      new Date('2026-03-15T00:00:00.000Z'),
    );
  });

  it('atomically creates an invoiced YAKIT expense with inclusive VAT and a FUEL_OFFSET CustomerPayment for Dörteller', async () => {
    const { service, txMock, prismaMock, expenses, payments } =
      createAutoRecordsHarness();

    const created = await service.create(
      {
        tripDate: '2026-03-15',
        customerId: 'cust-dorteller',
        vehicleId: 'veh-34abc123',
        driverId: 'drv-mehmet',
        fromLocation: 'Kocaeli',
        toLocation: 'İzmir',
        freightAmount: 24000,
        fuelAmount: 10000,
        fuelInvoiced: true,
        fuelCustomerId: 'cust-dorteller',
        fuelDocNo: '#0811',
      },
      'user-ops',
    );

    assert.equal(prismaMock.$transaction.mock.callCount(), 1);
    assert.equal(txMock.customer.findUnique.mock.callCount(), 1);
    assert.equal(created.fuelAmount, 10000);
    assert.equal(created.fuelInvoiced, true);
    assert.equal(created.fuelCustomerId, 'cust-dorteller');
    assert.equal(created.fuelDocNo, '#0811');

    assert.equal(expenses.length, 1);
    const fuelExpense = expenses[0]!;
    assert.equal(fuelExpense.type, ExpenseType.EXPENSE);
    assert.equal(fuelExpense.category, ExpenseCategory.YAKIT);
    assert.equal(fuelExpense.docType, ExpenseDocType.INVOICED);
    assert.equal(fuelExpense.amount, 10000);
    assert.equal(fuelExpense.vatAmount, 1666.67);
    assert.equal(fuelExpense.autoSourceType, ExpenseAutoSourceType.TRIP_FUEL);
    assert.equal(fuelExpense.firmName, 'Dörteller');
    assert.equal(fuelExpense.invoiceNo, '#0811');
    assert.equal(fuelExpense.tripId, created.id);
    assert.equal(fuelExpense.vehicleId, 'veh-34abc123');
    assert.equal(fuelExpense.plateRef, '34 ABC 123');

    assert.equal(payments.length, 1);
    const fuelPayment = payments[0]!;
    assert.equal(fuelPayment.paymentMethod, CustomerPaymentMethod.FUEL_OFFSET);
    assert.equal(fuelPayment.customerId, 'cust-dorteller');
    assert.equal(fuelPayment.amount, 10000);
    assert.equal(fuelPayment.tripId, created.id);
    assert.equal(fuelPayment.linkedExpenseId, fuelExpense.id);
    assert.equal(
      fuelPayment.note,
      `${created.tripNo} nolu sefer yakıt mahsubu (#0811)`,
    );
  });

  it('creates an uninvoiced YAKIT expense with zero VAT and no CustomerPayment when fuelInvoiced is false and fuelCustomerId is null', async () => {
    const { service, txMock, expenses, payments } = createAutoRecordsHarness();

    const created = await service.create({
      tripDate: '2026-03-18',
      customerId: 'cust-dorteller',
      vehicleId: 'veh-34abc123',
      fromLocation: 'Bursa',
      toLocation: 'Eskişehir',
      freightAmount: 14000,
      fuelAmount: 5000,
      fuelInvoiced: false,
      fuelCustomerId: null,
    });

    assert.equal(expenses.length, 1);
    const fuelExpense = expenses[0]!;
    assert.equal(fuelExpense.category, ExpenseCategory.YAKIT);
    assert.equal(fuelExpense.docType, ExpenseDocType.UNINVOICED);
    assert.equal(fuelExpense.amount, 5000);
    assert.equal(fuelExpense.vatAmount, 0);
    assert.equal(fuelExpense.autoSourceType, ExpenseAutoSourceType.TRIP_FUEL);
    assert.equal(fuelExpense.firmName, null);
    assert.equal(fuelExpense.invoiceNo, null);
    assert.equal(fuelExpense.tripId, created.id);

    assert.equal(payments.length, 0);
    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 0);
  });

  it('updates driverBonus and fuel records in place without duplicates, moves CustomerPayment on fuelCustomerId change, and deletes on reset to 0', async () => {
    const { service, expenses, payments } = createAutoRecordsHarness();

    const created = await service.create(
      {
        tripDate: '2026-03-20',
        customerId: 'cust-dorteller',
        vehicleId: 'veh-34abc123',
        fromLocation: 'İstanbul',
        toLocation: 'Konya',
        freightAmount: 22000,
        driverBonus: 1700,
        fuelAmount: 10000,
        fuelInvoiced: true,
        fuelCustomerId: 'cust-dorteller',
        fuelDocNo: '#0811',
      },
      'user-ops',
    );

    assert.equal(expenses.length, 2);
    assert.equal(payments.length, 1);
    const initialBonusId = expenses.find(
      (item) => item.autoSourceType === ExpenseAutoSourceType.TRIP_DRIVER_BONUS,
    )!.id;
    const initialFuelId = expenses.find(
      (item) => item.autoSourceType === ExpenseAutoSourceType.TRIP_FUEL,
    )!.id;
    const initialPaymentId = payments[0]!.id;

    await service.update(created.id, {
      driverBonus: 2250,
      fuelAmount: 12000,
      fuelCustomerId: 'cust-anadolu',
      fuelDocNo: '#0912',
    });

    assert.equal(expenses.length, 2);
    assert.equal(payments.length, 1);

    const updatedBonus = expenses.find(
      (item) => item.autoSourceType === ExpenseAutoSourceType.TRIP_DRIVER_BONUS,
    )!;
    assert.equal(updatedBonus.id, initialBonusId);
    assert.equal(updatedBonus.amount, 2250);

    const updatedFuel = expenses.find(
      (item) => item.autoSourceType === ExpenseAutoSourceType.TRIP_FUEL,
    )!;
    assert.equal(updatedFuel.id, initialFuelId);
    assert.equal(updatedFuel.amount, 12000);
    assert.equal(updatedFuel.vatAmount, 2000);
    assert.equal(updatedFuel.firmName, 'Anadolu Lojistik');
    assert.equal(updatedFuel.invoiceNo, '#0912');

    const movedPayment = payments[0]!;
    assert.equal(movedPayment.id, initialPaymentId);
    assert.equal(movedPayment.customerId, 'cust-anadolu');
    assert.equal(movedPayment.amount, 12000);
    assert.equal(movedPayment.linkedExpenseId, initialFuelId);

    await service.update(created.id, { driverBonus: 0 });
    assert.equal(expenses.length, 1);
    assert.equal(
      expenses[0]!.autoSourceType,
      ExpenseAutoSourceType.TRIP_FUEL,
    );
    assert.equal(payments.length, 1);

    await service.update(created.id, {
      fuelInvoiced: false,
      fuelCustomerId: null,
    });
    assert.equal(expenses.length, 1);
    assert.equal(expenses[0]!.id, initialFuelId);
    assert.equal(expenses[0]!.docType, ExpenseDocType.UNINVOICED);
    assert.equal(expenses[0]!.vatAmount, 0);
    assert.equal(expenses[0]!.firmName, null);
    assert.equal(payments.length, 0);

    await service.update(created.id, { fuelAmount: 0 });
    assert.equal(expenses.length, 0);
    assert.equal(payments.length, 0);
  });

  it('deletes auto-generated expenses and fuel-offset CustomerPayment when status becomes CANCELLED while keeping manual expenses', async () => {
    const { service, expenses, payments } = createAutoRecordsHarness();

    const created = await service.create({
      tripDate: '2026-03-22',
      customerId: 'cust-dorteller',
      vehicleId: 'veh-34abc123',
      fromLocation: 'Ankara',
      toLocation: 'Adana',
      freightAmount: 19500,
      driverBonus: 1700,
      fuelAmount: 10000,
      fuelInvoiced: true,
      fuelCustomerId: 'cust-dorteller',
      fuelDocNo: '#0811',
    });

    expenses.push({
      id: 'exp-manual-1',
      expenseDate: new Date('2026-03-22T00:00:00.000Z'),
      type: ExpenseType.EXPENSE,
      category: ExpenseCategory.OGS_HGS,
      docType: ExpenseDocType.UNINVOICED,
      vatAmount: 0,
      amount: 450,
      vehicleId: 'veh-34abc123',
      plateRef: '34 ABC 123',
      tripId: created.id,
      autoSourceType: null,
      firmName: null,
      invoiceNo: null,
      description: 'Otoyol geçiş ücreti',
      createdById: 'user-ops',
    });

    assert.equal(expenses.length, 3);
    assert.equal(payments.length, 1);

    await service.updateStatus(created.id, { status: TripStatus.CANCELLED });

    assert.equal(payments.length, 0);
    assert.equal(expenses.length, 1);
    assert.equal(expenses[0]!.id, 'exp-manual-1');
    assert.equal(expenses[0]!.autoSourceType, null);
  });

  it('deletes all linked auto-generated expenses and fuel-offset CustomerPayment in transaction order when removing a trip', async () => {
    const { service, expenses, payments, deleteLog } =
      createAutoRecordsHarness();

    const created = await service.create({
      tripDate: '2026-03-25',
      customerId: 'cust-dorteller',
      vehicleId: 'veh-34abc123',
      fromLocation: 'İzmir',
      toLocation: 'Antalya',
      freightAmount: 21000,
      driverBonus: 1700,
      fuelAmount: 10000,
      fuelInvoiced: true,
      fuelCustomerId: 'cust-dorteller',
      fuelDocNo: '#0811',
    });

    assert.equal(expenses.length, 2);
    assert.equal(payments.length, 1);

    deleteLog.length = 0;

    const removed = await service.remove(created.id);

    assert.deepEqual(removed, { deleted: true, id: created.id });
    assert.deepEqual(deleteLog, [
      'customerPayment.deleteMany',
      'expense.deleteMany',
      'trip.delete',
    ]);
    assert.equal(payments.length, 0);
    assert.equal(expenses.length, 0);
  });

  it('rejects negative driverBonus, negative fuelAmount, and unknown fuelCustomerId with 400', async () => {
    const { service, prismaMock, expenses, payments } =
      createAutoRecordsHarness();

    await assert.rejects(
      () =>
        service.create({
          tripDate: '2026-03-26',
          customerId: 'cust-dorteller',
          fromLocation: 'İstanbul',
          toLocation: 'Ankara',
          freightAmount: 15000,
          driverBonus: -100,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    await assert.rejects(
      () =>
        service.create({
          tripDate: '2026-03-26',
          customerId: 'cust-dorteller',
          fromLocation: 'İstanbul',
          toLocation: 'Ankara',
          freightAmount: 15000,
          fuelAmount: -50,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    assert.equal(prismaMock.$transaction.mock.callCount(), 0);

    await assert.rejects(
      () =>
        service.create({
          tripDate: '2026-03-26',
          customerId: 'cust-dorteller',
          fromLocation: 'İstanbul',
          toLocation: 'Ankara',
          freightAmount: 15000,
          fuelAmount: 5000,
          fuelCustomerId: 'cust-missing',
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    assert.equal(expenses.length, 0);
    assert.equal(payments.length, 0);

    const validTrip = await service.create({
      tripDate: '2026-03-26',
      customerId: 'cust-dorteller',
      fromLocation: 'İstanbul',
      toLocation: 'Ankara',
      freightAmount: 15000,
    });

    await assert.rejects(
      () => service.update(validTrip.id, { driverBonus: -1 }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    await assert.rejects(
      () => service.update(validTrip.id, { fuelCustomerId: 'cust-missing' }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
  });

  it('permits updating driverBonus, fuel fields, and loadDesc on an invoiced trip with unchanged locked fields and atomically syncs expenses and FUEL_OFFSET payment', async () => {
    const { service, trips, expenses, payments, prismaMock } =
      createAutoRecordsHarness();

    const invoicedTrip = makeTripRecord({
      id: 'trip-invoiced-1',
      tripNo: 'NK-2026-000105',
      tripDate: new Date('2026-03-15T00:00:00.000+03:00'),
      customerId: 'cust-dorteller',
      customer: { id: 'cust-dorteller', name: 'Dörteller' },
      vehicleId: 'veh-34abc123',
      plateSnapshot: '34 ABC 123',
      vehicle: { id: 'veh-34abc123', plate: '34 ABC 123' },
      driverId: 'drv-mehmet',
      driverNameSnapshot: 'Mehmet Yılmaz',
      driver: { id: 'drv-mehmet', name: 'Mehmet Yılmaz' },
      fromLocation: 'İstanbul',
      toLocation: 'Ankara',
      routeId: null,
      route: null,
      weightKg: 10000,
      ratePerKg: 1.5,
      freightAmount: 15000,
      vatRate: 20,
      withholdMode: WithholdMode.AUTO,
      status: TripStatus.COMPLETED,
      invoiceId: 'inv-2026-105',
      invoice: {
        id: 'inv-2026-105',
        invoiceNo: 'FTR-2026-105',
        invoiceDate: new Date('2026-03-16T00:00:00.000Z'),
        paymentStatusLabel: PaymentStatusLabel.UNPAID,
      },
    });
    trips.set(invoicedTrip.id, invoicedTrip);

    const updated = await service.update(
      invoicedTrip.id,
      {
        customerId: 'cust-dorteller',
        tripDate: '2026-03-15',
        fromLocation: 'İstanbul',
        toLocation: 'Ankara',
        freightAmount: 15000,
        vatRate: 20,
        withholdMode: WithholdMode.AUTO,
        status: TripStatus.COMPLETED,
        loadDesc: 'Fatura sonrası güncellenmiş irsaliye notu',
        driverBonus: 1850,
        fuelAmount: 9600,
        fuelCustomerId: 'cust-dorteller',
        fuelDocNo: 'YKT-2026-88',
        fuelInvoiced: true,
      },
      'user-ops',
    );

    assert.equal(prismaMock.$transaction.mock.callCount(), 1);
    assert.equal(updated.isInvoiced, true);
    assert.equal(updated.loadDesc, 'Fatura sonrası güncellenmiş irsaliye notu');
    assert.equal(updated.driverBonus, 1850);
    assert.equal(updated.fuelAmount, 9600);
    assert.equal(updated.fuelCustomerId, 'cust-dorteller');
    assert.equal(updated.fuelDocNo, 'YKT-2026-88');
    assert.equal(updated.fuelInvoiced, true);

    assert.equal(expenses.length, 2);
    const bonusExpense = expenses.find(
      (item) => item.autoSourceType === ExpenseAutoSourceType.TRIP_DRIVER_BONUS,
    )!;
    assert.equal(bonusExpense.category, ExpenseCategory.SOFOR_GIDERI);
    assert.equal(bonusExpense.amount, 1850);
    assert.equal(bonusExpense.paymentStatus, ExpensePaymentStatus.ODENDI);
    assert.equal(bonusExpense.cariId, null);

    const fuelExpense = expenses.find(
      (item) => item.autoSourceType === ExpenseAutoSourceType.TRIP_FUEL,
    )!;
    assert.equal(fuelExpense.category, ExpenseCategory.YAKIT);
    assert.equal(fuelExpense.docType, ExpenseDocType.INVOICED);
    assert.equal(fuelExpense.amount, 9600);
    assert.equal(fuelExpense.vatAmount, 1600);
    assert.equal(fuelExpense.paymentStatus, ExpensePaymentStatus.ODENDI);
    assert.equal(fuelExpense.paymentMethod, ExpensePaymentMethod.CARI_MAHSUP);
    assert.equal(fuelExpense.cariId, null);
    assert.equal(fuelExpense.firmName, 'Dörteller');
    assert.equal(fuelExpense.invoiceNo, 'YKT-2026-88');

    assert.equal(payments.length, 1);
    const fuelOffset = payments[0]!;
    assert.equal(fuelOffset.customerId, 'cust-dorteller');
    assert.equal(fuelOffset.direction, CustomerPaymentDirection.INCOMING);
    assert.equal(fuelOffset.paymentMethod, CustomerPaymentMethod.FUEL_OFFSET);
    assert.equal(fuelOffset.amount, 9600);
    assert.equal(fuelOffset.tripId, invoicedTrip.id);
    assert.equal(fuelOffset.linkedExpenseId, fuelExpense.id);

    await service.update(
      invoicedTrip.id,
      {
        fuelCustomerId: 'cust-anadolu',
        fuelInvoiced: false,
        fuelDocNo: 'FIS-99',
        driverBonus: 2100,
      },
      'user-ops',
    );

    assert.equal(expenses.length, 2);
    assert.equal(payments.length, 1);
    assert.equal(bonusExpense.amount, 2100);
    assert.equal(fuelExpense.docType, ExpenseDocType.UNINVOICED);
    assert.equal(fuelExpense.vatAmount, 0);
    assert.equal(fuelExpense.firmName, 'Anadolu Lojistik');
    assert.equal(fuelExpense.invoiceNo, 'FIS-99');
    assert.equal(payments[0]!.customerId, 'cust-anadolu');
    assert.equal(payments[0]!.note, 'NK-2026-000105 nolu sefer yakıt mahsubu (FIS-99)');

    await assert.rejects(
      () =>
        service.update(invoicedTrip.id, {
          freightAmount: 16500,
          driverBonus: 2500,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
    assert.equal(bonusExpense.amount, 2100);
  });
});
