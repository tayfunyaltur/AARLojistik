import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  PaymentStatusLabel,
  Prisma,
  TripStatus,
} from '@aar/database';
import { WithholdMode } from '@aar/shared-domain';
import type { PrismaService } from '../../prisma/prisma.service';
import {
  InvoicesService,
  type InvoiceTripSummary,
} from './invoices.service';

interface MatchedTripStub {
  id: string;
  tripNo: string;
  customerId: string;
  status: TripStatus;
  invoiceId: string | null;
}

interface InvoiceRecordFixture {
  id: string;
  invoiceDate: Date;
  invoiceNo: string;
  normalizedNo: string;
  customerId: string;
  baseAmount: number;
  vatRate: number;
  withholdMode: string;
  paymentStatusLabel: PaymentStatusLabel;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  customer: { id: string; name: string };
  trips: InvoiceTripSummary[];
}

interface InvoicesTxMock {
  invoice: {
    findUnique: ReturnType<typeof mock.fn>;
    findMany: ReturnType<typeof mock.fn>;
    count: ReturnType<typeof mock.fn>;
    create: ReturnType<typeof mock.fn>;
    update: ReturnType<typeof mock.fn>;
    delete: ReturnType<typeof mock.fn>;
  };
  customer: {
    findUnique: ReturnType<typeof mock.fn>;
  };
  trip: {
    findMany: ReturnType<typeof mock.fn>;
  };
}

const TRIP_UUID_1 = '550e8400-e29b-41d4-a716-446655440101';
const TRIP_UUID_2 = '550e8400-e29b-41d4-a716-446655440102';
const TRIP_UUID_3 = '550e8400-e29b-41d4-a716-446655440103';

function makeMatchedTrip(
  overrides: Partial<MatchedTripStub> = {},
): MatchedTripStub {
  return {
    id: TRIP_UUID_1,
    tripNo: 'NK-2026-000007',
    customerId: 'cust-marmara',
    status: TripStatus.COMPLETED,
    invoiceId: null,
    ...overrides,
  };
}

function makeTripSummary(
  overrides: Partial<InvoiceTripSummary> = {},
): InvoiceTripSummary {
  return {
    id: TRIP_UUID_1,
    tripNo: 'NK-2026-000007',
    tripDate: new Date('2026-03-18T06:00:00.000Z'),
    fromLocation: 'İstanbul',
    toLocation: 'Ankara',
    status: TripStatus.COMPLETED,
    ...overrides,
  };
}

function makeInvoiceRecord(
  overrides: Partial<InvoiceRecordFixture> = {},
): InvoiceRecordFixture {
  const date = new Date('2026-03-20T00:00:00.000Z');
  return {
    id: 'inv-1',
    invoiceDate: date,
    invoiceNo: 'AAR-2026-0001',
    normalizedNo: 'aar-2026-0001',
    customerId: 'cust-marmara',
    baseAmount: 20000,
    vatRate: 20,
    withholdMode: WithholdMode.AUTO,
    paymentStatusLabel: PaymentStatusLabel.UNPAID,
    createdById: 'user-muhasebe',
    createdAt: date,
    updatedAt: date,
    customer: { id: 'cust-marmara', name: 'Marmara Lojistik A.Ş.' },
    trips: [makeTripSummary()],
    ...overrides,
  };
}

function createInvoicesHarness() {
  const txMock: InvoicesTxMock = {
    invoice: {
      findUnique: mock.fn(),
      findMany: mock.fn(),
      count: mock.fn(),
      create: mock.fn(),
      update: mock.fn(),
      delete: mock.fn(),
    },
    customer: {
      findUnique: mock.fn(),
    },
    trip: {
      findMany: mock.fn(),
    },
  };

  txMock.invoice.findUnique.mock.mockImplementation(async () => null);
  txMock.invoice.findMany.mock.mockImplementation(async () => []);
  txMock.invoice.count.mock.mockImplementation(async () => 0);
  txMock.customer.findUnique.mock.mockImplementation(async () => ({
    id: 'cust-marmara',
  }));
  txMock.trip.findMany.mock.mockImplementation(async () => [makeMatchedTrip()]);

  const prismaMock = {
    $transaction: mock.fn(async <T>(cb: (tx: InvoicesTxMock) => Promise<T>) =>
      cb(txMock),
    ),
    invoice: txMock.invoice,
  };

  const service = new InvoicesService(prismaMock as unknown as PrismaService);
  return { service, txMock };
}

describe('InvoicesService trip-matching rules', () => {
  it('rule 1: resolves trips by exact (NK-YYYY-NNNNNN), prefix-less (YYYY-N), and last-6 (NNNNNN) references', async () => {
    const cases: Array<{
      label: string;
      tripQuery: string;
      expectedWhere: Prisma.TripWhereInput;
    }> = [
      {
        label: 'exact trip number',
        tripQuery: 'nk-2026-7',
        expectedWhere: { tripNo: 'NK-2026-000007' },
      },
      {
        label: 'prefix-less year and sequence',
        tripQuery: '2026-000007',
        expectedWhere: { tripNo: 'NK-2026-000007' },
      },
      {
        label: 'last 6 digits',
        tripQuery: '000007',
        expectedWhere: { tripNo: { endsWith: '-000007' } },
      },
    ];

    for (const testCase of cases) {
      const { service, txMock } = createInvoicesHarness();
      txMock.invoice.create.mock.mockImplementationOnce(async () =>
        makeInvoiceRecord(),
      );

      const created = await service.create({
        invoiceDate: '2026-03-20',
        invoiceNo: 'AAR-2026-0001',
        customerId: 'cust-marmara',
        tripQuery: testCase.tripQuery,
        baseAmount: 20000,
        vatRate: 20,
      });

      assert.equal(created.tripId, TRIP_UUID_1, testCase.label);
      assert.deepEqual(created.tripIds, [TRIP_UUID_1], testCase.label);
      const findManyArgs = txMock.trip.findMany.mock.calls[0]?.arguments[0] as {
        where: Prisma.TripWhereInput;
        take: number;
      };
      assert.deepEqual(findManyArgs.where, testCase.expectedWhere, testCase.label);
      assert.equal(findManyArgs.take, 2);
    }
  });

  it('creates an invoice linked to multiple trips with mixed UUID/tripNo references and deduplicates duplicates', async () => {
    const { service, txMock } = createInvoicesHarness();
    const trip1 = makeMatchedTrip({
      id: TRIP_UUID_1,
      tripNo: 'NK-2026-000007',
    });
    const trip2 = makeMatchedTrip({
      id: TRIP_UUID_2,
      tripNo: 'NK-2026-000008',
    });
    const trip3 = makeMatchedTrip({
      id: TRIP_UUID_3,
      tripNo: 'NK-2026-000009',
    });

    txMock.trip.findMany.mock.mockImplementation(
      async (args: { where: Prisma.TripWhereInput }) => {
        if (args.where.id === TRIP_UUID_1) {
          return [trip1];
        }
        if (args.where.tripNo === 'NK-2026-000007') {
          return [trip1];
        }
        if (args.where.tripNo === 'NK-2026-000008') {
          return [trip2];
        }
        if (
          typeof args.where.tripNo === 'object' &&
          args.where.tripNo !== null &&
          'endsWith' in args.where.tripNo &&
          args.where.tripNo.endsWith === '-000009'
        ) {
          return [trip3];
        }
        return [];
      },
    );

    const linkedSummaries = [
      makeTripSummary({ id: TRIP_UUID_1, tripNo: 'NK-2026-000007' }),
      makeTripSummary({
        id: TRIP_UUID_2,
        tripNo: 'NK-2026-000008',
        fromLocation: 'Bursa',
        toLocation: 'İzmir',
      }),
      makeTripSummary({
        id: TRIP_UUID_3,
        tripNo: 'NK-2026-000009',
        fromLocation: 'Kocaeli',
        toLocation: 'Konya',
      }),
    ];

    txMock.invoice.create.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({
        invoiceNo: 'AAR-2026-0010',
        normalizedNo: 'aar-2026-0010',
        trips: linkedSummaries,
      }),
    );

    const created = await service.create({
      invoiceDate: '2026-03-20',
      invoiceNo: 'AAR-2026-0010',
      customerId: 'cust-marmara',
      tripIds: [
        TRIP_UUID_1.toUpperCase(),
        'NK-2026-8',
        'nk-2026-8',
        '2026-000007',
        '000009',
      ],
      baseAmount: 45000,
      vatRate: 20,
    });

    const createArgs = txMock.invoice.create.mock.calls[0]?.arguments[0] as {
      data: {
        trips?: { connect: Array<{ id: string }> };
      };
    };
    assert.deepEqual(createArgs.data.trips, {
      connect: [
        { id: TRIP_UUID_1 },
        { id: TRIP_UUID_2 },
        { id: TRIP_UUID_3 },
      ],
    });
    assert.deepEqual(created.tripIds, [TRIP_UUID_1, TRIP_UUID_2, TRIP_UUID_3]);
    assert.deepEqual(created.trips, linkedSummaries);
    assert.equal(created.tripId, TRIP_UUID_1);
    assert.deepEqual(created.trip, linkedSummaries[0]);
  });

  it('rule 1: rejects ambiguous last-6 reference matching multiple trips and missing trip references', async () => {
    const { service, txMock } = createInvoicesHarness();

    txMock.trip.findMany.mock.mockImplementationOnce(async () => [
      makeMatchedTrip({ id: 'trip-2025', tripNo: 'NK-2025-000007' }),
      makeMatchedTrip({ id: 'trip-2026', tripNo: 'NK-2026-000007' }),
    ]);

    await assert.rejects(
      () =>
        service.create({
          invoiceDate: '2026-03-20',
          invoiceNo: 'AAR-2026-0002',
          customerId: 'cust-marmara',
          tripQuery: '000007',
          baseAmount: 20000,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    txMock.trip.findMany.mock.mockImplementationOnce(async () => []);

    await assert.rejects(
      () =>
        service.create({
          invoiceDate: '2026-03-20',
          invoiceNo: 'AAR-2026-0003',
          customerId: 'cust-marmara',
          tripQuery: 'NK-2026-999999',
          baseAmount: 20000,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    assert.equal(txMock.invoice.create.mock.callCount(), 0);
  });

  it('rule 2: rejects create and update when any trip in tripIds belongs to a different customer', async () => {
    const { service, txMock } = createInvoicesHarness();

    txMock.trip.findMany.mock.mockImplementation(
      async (args: { where: Prisma.TripWhereInput }) => {
        if (args.where.id === TRIP_UUID_1) {
          return [makeMatchedTrip({ id: TRIP_UUID_1, customerId: 'cust-marmara' })];
        }
        if (args.where.id === TRIP_UUID_2) {
          return [
            makeMatchedTrip({
              id: TRIP_UUID_2,
              tripNo: 'NK-2026-000008',
              customerId: 'cust-anadolu',
            }),
          ];
        }
        return [];
      },
    );

    await assert.rejects(
      () =>
        service.create({
          invoiceDate: '2026-03-20',
          invoiceNo: 'AAR-2026-0004',
          customerId: 'cust-marmara',
          tripIds: [TRIP_UUID_1, TRIP_UUID_2],
          baseAmount: 20000,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
    assert.equal(txMock.trip.findMany.mock.callCount(), 2);
    assert.equal(txMock.invoice.create.mock.callCount(), 0);

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({ id: 'inv-1' }),
    );
    txMock.trip.findMany.mock.mockImplementation(
      async (args: { where: Prisma.TripWhereInput }) => {
        if (args.where.id === TRIP_UUID_1) {
          return [makeMatchedTrip({ id: TRIP_UUID_1, invoiceId: 'inv-1' })];
        }
        if (args.where.id === TRIP_UUID_2) {
          return [
            makeMatchedTrip({
              id: TRIP_UUID_2,
              tripNo: 'NK-2026-000008',
              customerId: 'cust-anadolu',
            }),
          ];
        }
        return [];
      },
    );

    await assert.rejects(
      () => service.update('inv-1', { tripIds: [TRIP_UUID_1, TRIP_UUID_2] }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
    assert.equal(txMock.trip.findMany.mock.callCount(), 4);
    assert.equal(txMock.invoice.update.mock.callCount(), 0);
  });

  it('rule 3: rejects create and update when any trip in tripIds is not COMPLETED', async () => {
    const nonCompletedStatuses: TripStatus[] = [
      TripStatus.WAITING,
      TripStatus.ON_ROAD,
      TripStatus.CANCELLED,
    ];

    for (const status of nonCompletedStatuses) {
      const { service, txMock } = createInvoicesHarness();
      txMock.trip.findMany.mock.mockImplementation(
        async (args: { where: Prisma.TripWhereInput }) => {
          if (args.where.id === TRIP_UUID_1) {
            return [
              makeMatchedTrip({ id: TRIP_UUID_1, status: TripStatus.COMPLETED }),
            ];
          }
          if (args.where.id === TRIP_UUID_2) {
            return [
              makeMatchedTrip({
                id: TRIP_UUID_2,
                tripNo: 'NK-2026-000008',
                status,
              }),
            ];
          }
          return [];
        },
      );

      await assert.rejects(
        () =>
          service.create({
            invoiceDate: '2026-03-20',
            invoiceNo: 'AAR-2026-0005',
            customerId: 'cust-marmara',
            tripIds: [TRIP_UUID_1, TRIP_UUID_2],
            baseAmount: 20000,
          }),
        (error: unknown) =>
          error instanceof BadRequestException && error.getStatus() === 400,
      );
      assert.equal(txMock.trip.findMany.mock.callCount(), 2);
      assert.equal(txMock.invoice.create.mock.callCount(), 0);

      txMock.invoice.findUnique.mock.mockImplementationOnce(async () =>
        makeInvoiceRecord({ id: 'inv-1' }),
      );

      await assert.rejects(
        () => service.update('inv-1', { tripIds: [TRIP_UUID_2] }),
        (error: unknown) =>
          error instanceof BadRequestException && error.getStatus() === 400,
      );
      assert.equal(txMock.trip.findMany.mock.callCount(), 3);
      assert.equal(txMock.invoice.update.mock.callCount(), 0);
    }
  });

  it('rule 4: rejects create and update when any trip in tripIds is already linked to another invoice', async () => {
    const { service, txMock } = createInvoicesHarness();
    txMock.trip.findMany.mock.mockImplementation(
      async (args: { where: Prisma.TripWhereInput }) => {
        if (args.where.id === TRIP_UUID_1) {
          return [makeMatchedTrip({ id: TRIP_UUID_1, invoiceId: null })];
        }
        if (args.where.id === TRIP_UUID_2) {
          return [
            makeMatchedTrip({
              id: TRIP_UUID_2,
              tripNo: 'NK-2026-000008',
              invoiceId: 'inv-other',
            }),
          ];
        }
        return [];
      },
    );

    await assert.rejects(
      () =>
        service.create({
          invoiceDate: '2026-03-20',
          invoiceNo: 'AAR-2026-0006',
          customerId: 'cust-marmara',
          tripIds: [TRIP_UUID_1, TRIP_UUID_2],
          baseAmount: 20000,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
    assert.equal(txMock.trip.findMany.mock.callCount(), 2);
    assert.equal(txMock.invoice.create.mock.callCount(), 0);

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({ id: 'inv-1' }),
    );
    txMock.trip.findMany.mock.mockImplementation(
      async (args: { where: Prisma.TripWhereInput }) => {
        if (args.where.id === TRIP_UUID_1) {
          return [makeMatchedTrip({ id: TRIP_UUID_1, invoiceId: 'inv-1' })];
        }
        if (args.where.id === TRIP_UUID_2) {
          return [
            makeMatchedTrip({
              id: TRIP_UUID_2,
              tripNo: 'NK-2026-000008',
              invoiceId: 'inv-other',
            }),
          ];
        }
        return [];
      },
    );

    await assert.rejects(
      () => service.update('inv-1', { tripIds: [TRIP_UUID_1, TRIP_UUID_2] }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
    assert.equal(txMock.trip.findMany.mock.callCount(), 4);
    assert.equal(txMock.invoice.update.mock.callCount(), 0);
  });

  it('supports adding, removing, keeping, and unlinking all trips on update', async () => {
    const { service, txMock } = createInvoicesHarness();
    const summary1 = makeTripSummary({ id: TRIP_UUID_1, tripNo: 'NK-2026-000007' });
    const summary2 = makeTripSummary({ id: TRIP_UUID_2, tripNo: 'NK-2026-000008' });

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({ id: 'inv-1', trips: [summary1] }),
    );
    txMock.trip.findMany.mock.mockImplementation(
      async (args: { where: Prisma.TripWhereInput }) => {
        if (args.where.id === TRIP_UUID_1) {
          return [makeMatchedTrip({ id: TRIP_UUID_1, invoiceId: 'inv-1' })];
        }
        if (args.where.tripNo === 'NK-2026-000008') {
          return [
            makeMatchedTrip({
              id: TRIP_UUID_2,
              tripNo: 'NK-2026-000008',
              invoiceId: null,
            }),
          ];
        }
        if (args.where.id === TRIP_UUID_2) {
          return [
            makeMatchedTrip({
              id: TRIP_UUID_2,
              tripNo: 'NK-2026-000008',
              invoiceId: 'inv-1',
            }),
          ];
        }
        return [];
      },
    );
    txMock.invoice.update.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({ id: 'inv-1', trips: [summary1, summary2] }),
    );

    const added = await service.update('inv-1', {
      tripIds: [TRIP_UUID_1, 'NK-2026-000008'],
    });
    assert.deepEqual(added.tripIds, [TRIP_UUID_1, TRIP_UUID_2]);
    const addArgs = txMock.invoice.update.mock.calls[0]?.arguments[0] as {
      data: { trips?: { set: Array<{ id: string }> } };
    };
    assert.deepEqual(addArgs.data.trips, {
      set: [{ id: TRIP_UUID_1 }, { id: TRIP_UUID_2 }],
    });

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({ id: 'inv-1', trips: [summary1, summary2] }),
    );
    txMock.invoice.update.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({ id: 'inv-1', trips: [summary2] }),
    );

    const removed = await service.update('inv-1', {
      tripIds: [TRIP_UUID_2],
    });
    assert.deepEqual(removed.tripIds, [TRIP_UUID_2]);
    assert.equal(removed.tripId, TRIP_UUID_2);
    const removeArgs = txMock.invoice.update.mock.calls[1]?.arguments[0] as {
      data: { trips?: { set: Array<{ id: string }> } };
    };
    assert.deepEqual(removeArgs.data.trips, {
      set: [{ id: TRIP_UUID_2 }],
    });

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({ id: 'inv-1', trips: [summary2] }),
    );
    txMock.invoice.update.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({
        id: 'inv-1',
        trips: [summary2],
        paymentStatusLabel: PaymentStatusLabel.PAID,
      }),
    );

    const kept = await service.update('inv-1', { paymentStatus: 'PAID' });
    assert.deepEqual(kept.tripIds, [TRIP_UUID_2]);
    const keepArgs = txMock.invoice.update.mock.calls[2]?.arguments[0] as {
      data: { trips?: unknown; paymentStatusLabel?: PaymentStatusLabel };
    };
    assert.equal(keepArgs.data.trips, undefined);
    assert.equal(keepArgs.data.paymentStatusLabel, PaymentStatusLabel.PAID);

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({ id: 'inv-1', trips: [summary2] }),
    );
    txMock.invoice.update.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({ id: 'inv-1', trips: [] }),
    );

    const unlinked = await service.update('inv-1', { tripIds: [] });
    assert.deepEqual(unlinked.tripIds, []);
    assert.deepEqual(unlinked.trips, []);
    assert.equal(unlinked.tripId, null);
    assert.equal(unlinked.trip, null);
    const unlinkArgs = txMock.invoice.update.mock.calls[3]?.arguments[0] as {
      data: { trips?: { set: Array<{ id: string }> } };
    };
    assert.deepEqual(unlinkArgs.data.trips, { set: [] });
  });

  it('rejects changing customerId without updating tripIds when a linked trip belongs to the old customer', async () => {
    const { service, txMock } = createInvoicesHarness();
    const existing = makeInvoiceRecord({
      id: 'inv-1',
      customerId: 'cust-marmara',
      trips: [
        makeTripSummary({ id: TRIP_UUID_1, tripNo: 'NK-2026-000007' }),
        makeTripSummary({ id: TRIP_UUID_2, tripNo: 'NK-2026-000008' }),
      ],
    });

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () => existing);
    txMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-anadolu',
    }));
    txMock.trip.findMany.mock.mockImplementationOnce(async () => [
      makeMatchedTrip({
        id: TRIP_UUID_1,
        customerId: 'cust-marmara',
        invoiceId: 'inv-1',
      }),
    ]);

    await assert.rejects(
      () => service.update('inv-1', { customerId: 'cust-anadolu' }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
    assert.equal(txMock.invoice.update.mock.callCount(), 0);
  });

  it('rejects duplicate invoice numbers and concurrent unique constraint conflicts', async () => {
    const { service, txMock } = createInvoicesHarness();

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'existing-inv',
    }));
    await assert.rejects(
      () =>
        service.create({
          invoiceDate: '2026-03-20',
          invoiceNo: 'AAR-2026-0001',
          customerId: 'cust-marmara',
          baseAmount: 20000,
        }),
      ConflictException,
    );

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () => null);
    txMock.invoice.create.mock.mockImplementationOnce(async () => {
      throw new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed on normalized_no',
        {
          code: 'P2002',
          clientVersion: '6.0.0',
          meta: { target: ['normalized_no'] },
        },
      );
    });

    await assert.rejects(
      () =>
        service.create({
          invoiceDate: '2026-03-20',
          invoiceNo: 'AAR-2026-0008',
          customerId: 'cust-marmara',
          tripQuery: 'NK-2026-000007',
          baseAmount: 20000,
        }),
      (error: unknown) =>
        error instanceof ConflictException && error.getStatus() === 409,
    );
  });
});

describe('InvoicesService.findAll multi-trip filtering and search', () => {
  it('filters by tripId via trips.some and searches tripNo via trips.some', async () => {
    const { service, txMock } = createInvoicesHarness();
    const record = makeInvoiceRecord({
      trips: [
        makeTripSummary({ id: TRIP_UUID_1, tripNo: 'NK-2026-000007' }),
        makeTripSummary({ id: TRIP_UUID_2, tripNo: 'NK-2026-000008' }),
      ],
    });

    txMock.invoice.findMany.mock.mockImplementationOnce(async () => [record]);
    txMock.invoice.count.mock.mockImplementationOnce(async () => 1);

    const result = await service.findAll({
      tripId: TRIP_UUID_2,
      search: 'NK-2026-000008',
      page: 1,
      limit: 20,
    });

    const findManyArgs = txMock.invoice.findMany.mock.calls[0]?.arguments[0] as {
      where: Prisma.InvoiceWhereInput;
    };
    const countArgs = txMock.invoice.count.mock.calls[0]?.arguments[0] as {
      where: Prisma.InvoiceWhereInput;
    };

    assert.deepEqual(findManyArgs.where.trips, {
      some: { id: TRIP_UUID_2 },
    });
    assert.deepEqual(findManyArgs.where.OR, [
      { invoiceNo: { contains: 'NK-2026-000008', mode: 'insensitive' } },
      { normalizedNo: { contains: 'nk-2026-000008' } },
      { customer: { name: { contains: 'NK-2026-000008', mode: 'insensitive' } } },
      {
        trips: {
          some: {
            tripNo: { contains: 'NK-2026-000008', mode: 'insensitive' },
          },
        },
      },
    ]);
    assert.deepEqual(countArgs.where, findManyArgs.where);
    assert.equal(result.total, 1);
    assert.equal(result.items.length, 1);
    assert.deepEqual(result.items[0]?.tripIds, [TRIP_UUID_1, TRIP_UUID_2]);
  });
});

describe('InvoicesService payment status updates', () => {
  it('marks invoice as PAID with paidAmount equal to netCollectible and remainingAmount equal to 0', async () => {
    const { service, txMock } = createInvoicesHarness();
    const existing = makeInvoiceRecord({
      id: 'inv-paid-1',
      baseAmount: 20000,
      vatRate: 20,
      withholdMode: WithholdMode.NONE,
      paymentStatusLabel: PaymentStatusLabel.UNPAID,
    });

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () => existing);
    txMock.invoice.update.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({
        ...existing,
        paymentStatusLabel: PaymentStatusLabel.PAID,
      }),
    );

    const updated = await service.update('inv-paid-1', {
      paymentStatus: 'PAID',
    });

    const updateArgs = txMock.invoice.update.mock.calls[0]?.arguments[0] as {
      where: { id: string };
      data: Prisma.InvoiceUncheckedUpdateInput;
    };
    assert.deepEqual(updateArgs.where, { id: 'inv-paid-1' });
    assert.equal(updateArgs.data.paymentStatusLabel, PaymentStatusLabel.PAID);

    assert.equal(updated.paymentStatus, 'PAID');
    assert.equal(updated.paymentStatusLabel, PaymentStatusLabel.PAID);
    assert.equal(updated.netCollectible, 24000);
    assert.equal(updated.paidAmount, updated.netCollectible);
    assert.equal(updated.remainingAmount, 0);
  });

  it('keeps remainingAmount equal to netCollectible and paidAmount equal to 0 for UNPAID and PARTIAL invoices', async () => {
    const pendingStatuses: Array<PaymentStatusLabel> = [
      PaymentStatusLabel.UNPAID,
      PaymentStatusLabel.PARTIAL,
    ];

    for (const status of pendingStatuses) {
      const { service, txMock } = createInvoicesHarness();
      const existing = makeInvoiceRecord({
        id: `inv-${status.toLowerCase()}`,
        baseAmount: 20000,
        vatRate: 20,
        withholdMode: WithholdMode.NONE,
        paymentStatusLabel: PaymentStatusLabel.PAID,
      });

      txMock.invoice.findUnique.mock.mockImplementationOnce(
        async () => existing,
      );
      txMock.invoice.update.mock.mockImplementationOnce(async () =>
        makeInvoiceRecord({
          ...existing,
          paymentStatusLabel: status,
        }),
      );

      const updated = await service.update(existing.id, {
        paymentStatus: status,
      });

      assert.equal(updated.paymentStatus, status);
      assert.equal(updated.paymentStatusLabel, status);
      assert.equal(updated.netCollectible, 24000);
      assert.equal(updated.paidAmount, 0);
      assert.equal(updated.remainingAmount, updated.netCollectible);
    }
  });
});
