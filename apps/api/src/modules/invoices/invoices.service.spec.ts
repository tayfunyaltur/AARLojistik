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
import { InvoicesService } from './invoices.service';

interface MatchedTripStub {
  id: string;
  tripNo: string;
  customerId: string;
  status: TripStatus;
  invoice: { id: string } | null;
}

interface InvoiceRecordFixture {
  id: string;
  invoiceDate: Date;
  invoiceNo: string;
  normalizedNo: string;
  customerId: string;
  tripId: string | null;
  baseAmount: number;
  vatRate: number;
  withholdMode: string;
  paymentStatusLabel: PaymentStatusLabel;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  customer: { id: string; name: string };
  trip: {
    id: string;
    tripNo: string;
    tripDate: Date;
    fromLocation: string;
    toLocation: string;
    status: TripStatus;
  } | null;
}

interface InvoicesTxMock {
  invoice: {
    findUnique: ReturnType<typeof mock.fn>;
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

function makeMatchedTrip(
  overrides: Partial<MatchedTripStub> = {},
): MatchedTripStub {
  return {
    id: 'trip-101',
    tripNo: 'NK-2026-000007',
    customerId: 'cust-marmara',
    status: TripStatus.COMPLETED,
    invoice: null,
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
    tripId: 'trip-101',
    baseAmount: 20000,
    vatRate: 20,
    withholdMode: WithholdMode.AUTO,
    paymentStatusLabel: PaymentStatusLabel.UNPAID,
    createdById: 'user-muhasebe',
    createdAt: date,
    updatedAt: date,
    customer: { id: 'cust-marmara', name: 'Marmara Lojistik A.Ş.' },
    trip: {
      id: 'trip-101',
      tripNo: 'NK-2026-000007',
      tripDate: new Date('2026-03-18T06:00:00.000Z'),
      fromLocation: 'İstanbul',
      toLocation: 'Ankara',
      status: TripStatus.COMPLETED,
    },
    ...overrides,
  };
}

function createInvoicesHarness() {
  const txMock: InvoicesTxMock = {
    invoice: {
      findUnique: mock.fn(),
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

      assert.equal(created.tripId, 'trip-101', testCase.label);
      const findManyArgs = txMock.trip.findMany.mock.calls[0]?.arguments[0] as {
        where: Prisma.TripWhereInput;
        take: number;
      };
      assert.deepEqual(findManyArgs.where, testCase.expectedWhere, testCase.label);
      assert.equal(findManyArgs.take, 2);
    }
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

  it('rule 2: rejects linking a trip belonging to a different customer', async () => {
    const { service, txMock } = createInvoicesHarness();

    txMock.trip.findMany.mock.mockImplementationOnce(async () => [
      makeMatchedTrip({ customerId: 'cust-anadolu' }),
    ]);

    await assert.rejects(
      () =>
        service.create({
          invoiceDate: '2026-03-20',
          invoiceNo: 'AAR-2026-0004',
          customerId: 'cust-marmara',
          tripQuery: 'NK-2026-000007',
          baseAmount: 20000,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    assert.equal(txMock.invoice.create.mock.callCount(), 0);
  });

  it('rule 3: rejects linking trips that are not COMPLETED', async () => {
    const nonCompletedStatuses: TripStatus[] = [
      TripStatus.WAITING,
      TripStatus.ON_ROAD,
      TripStatus.CANCELLED,
    ];

    for (const status of nonCompletedStatuses) {
      const { service, txMock } = createInvoicesHarness();
      txMock.trip.findMany.mock.mockImplementationOnce(async () => [
        makeMatchedTrip({ status }),
      ]);

      await assert.rejects(
        () =>
          service.create({
            invoiceDate: '2026-03-20',
            invoiceNo: 'AAR-2026-0005',
            customerId: 'cust-marmara',
            tripQuery: 'NK-2026-000007',
            baseAmount: 20000,
          }),
        (error: unknown) =>
          error instanceof BadRequestException && error.getStatus() === 400,
      );

      assert.equal(txMock.invoice.create.mock.callCount(), 0);
    }
  });

  it('rule 4: rejects linking a trip already attached to another invoice', async () => {
    const { service, txMock } = createInvoicesHarness();
    txMock.trip.findMany.mock.mockImplementationOnce(async () => [
      makeMatchedTrip({ invoice: { id: 'inv-other' } }),
    ]);

    await assert.rejects(
      () =>
        service.create({
          invoiceDate: '2026-03-20',
          invoiceNo: 'AAR-2026-0006',
          customerId: 'cust-marmara',
          tripQuery: 'NK-2026-000007',
          baseAmount: 20000,
        }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );

    assert.equal(txMock.invoice.create.mock.callCount(), 0);
  });

  it('allows updating an invoice while keeping its own linked trip and rejects customer mismatch on update', async () => {
    const { service, txMock } = createInvoicesHarness();
    const existing = makeInvoiceRecord({
      id: 'inv-1',
      customerId: 'cust-marmara',
      tripId: 'trip-101',
    });

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () => existing);
    txMock.trip.findMany.mock.mockImplementationOnce(async () => [
      makeMatchedTrip({ id: 'trip-101', invoice: { id: 'inv-1' } }),
    ]);
    txMock.invoice.update.mock.mockImplementationOnce(async () =>
      makeInvoiceRecord({ paymentStatusLabel: PaymentStatusLabel.PAID }),
    );

    const updated = await service.update('inv-1', {
      tripQuery: 'NK-2026-000007',
      paymentStatus: 'PAID',
    });
    assert.equal(updated.paymentStatusLabel, PaymentStatusLabel.PAID);

    txMock.invoice.findUnique.mock.mockImplementationOnce(async () => existing);
    txMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-anadolu',
    }));
    txMock.trip.findMany.mock.mockImplementationOnce(async () => [
      makeMatchedTrip({
        id: 'trip-101',
        customerId: 'cust-marmara',
        invoice: { id: 'inv-1' },
      }),
    ]);

    await assert.rejects(
      () => service.update('inv-1', { customerId: 'cust-anadolu' }),
      (error: unknown) =>
        error instanceof BadRequestException && error.getStatus() === 400,
    );
  });

  it('rejects multiple tripIds, duplicate invoice numbers, and concurrent trip_id unique conflicts', async () => {
    const { service, txMock } = createInvoicesHarness();

    await assert.rejects(
      () =>
        service.create({
          invoiceDate: '2026-03-20',
          invoiceNo: 'AAR-2026-0007',
          customerId: 'cust-marmara',
          tripIds: ['trip-1', 'trip-2'],
          baseAmount: 20000,
        }),
      BadRequestException,
    );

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
        'Unique constraint failed on trip_id',
        {
          code: 'P2002',
          clientVersion: '6.0.0',
          meta: { target: ['trip_id'] },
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
        error instanceof BadRequestException && error.getStatus() === 400,
    );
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
