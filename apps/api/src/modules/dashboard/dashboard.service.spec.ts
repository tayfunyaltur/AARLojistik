import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { PaymentStatusLabel } from '@aar/database';
import { WithholdMode } from '@aar/shared-domain';
import type { PrismaService } from '../../prisma/prisma.service';
import type { SalaryCronService } from '../driver-ledger/salary-cron.service';
import { DashboardService } from './dashboard.service';

interface DashboardInvoiceFixture {
  id: string;
  invoiceNo: string;
  invoiceDate: Date;
  customerId: string;
  baseAmount: number;
  vatRate: number;
  withholdMode: WithholdMode;
  paymentStatusLabel: PaymentStatusLabel;
  customer: {
    id: string;
    name: string;
  };
}

interface InvoiceFindManyArgs {
  where?: {
    paymentStatusLabel?: {
      not?: PaymentStatusLabel;
    };
    invoiceDate?: unknown;
  };
  select?: Record<string, unknown>;
  include?: Record<string, unknown>;
}

function makeInvoiceFixture(
  overrides: Partial<DashboardInvoiceFixture> = {},
): DashboardInvoiceFixture {
  return {
    id: 'inv-1',
    invoiceNo: 'AAR-2026-0001',
    invoiceDate: new Date('2026-03-20T00:00:00.000Z'),
    customerId: 'cust-marmara',
    baseAmount: 10000,
    vatRate: 20,
    withholdMode: WithholdMode.NONE,
    paymentStatusLabel: PaymentStatusLabel.UNPAID,
    customer: {
      id: 'cust-marmara',
      name: 'Marmara Lojistik A.Ş.',
    },
    ...overrides,
  };
}

function createDashboardHarness(invoices: DashboardInvoiceFixture[]) {
  const invoiceFindMany = mock.fn(async (args?: InvoiceFindManyArgs) => {
    const excludedStatus = args?.where?.paymentStatusLabel?.not;
    if (excludedStatus !== undefined) {
      return invoices.filter(
        (invoice) => invoice.paymentStatusLabel !== excludedStatus,
      );
    }
    return invoices;
  });

  const prismaMock = {
    trip: {
      count: mock.fn(async () => 0),
      findMany: mock.fn(async () => []),
    },
    invoice: {
      findMany: invoiceFindMany,
    },
    expense: {
      findMany: mock.fn(async () => []),
    },
    driverLedger: {
      findMany: mock.fn(async () => []),
    },
    customerPayment: {
      findMany: mock.fn(async () => []),
    },
    vehicle: {
      count: mock.fn(async () => 4),
    },
    driver: {
      count: mock.fn(async () => 3),
    },
    customer: {
      count: mock.fn(async () => 2),
    },
  };

  const salaryCronMock = {
    runAutoSalaryAccrual: mock.fn(async () => ({
      accruedCount: 0,
      skippedCount: 0,
      periodKey: '2026-03',
    })),
    getUpcomingSalaryReminders: mock.fn(async () => []),
  };

  const service = new DashboardService(
    prismaMock as unknown as PrismaService,
    salaryCronMock as unknown as SalaryCronService,
  );

  return { service, invoiceFindMany };
}

describe('DashboardService.getSummary receivables filtering', () => {
  it('excludes PAID invoices from receivables and unpaidInvoices while keeping UNPAID and PARTIAL invoices', async () => {
    const paidInvoice = makeInvoiceFixture({
      id: 'inv-paid',
      invoiceNo: 'AAR-2026-0101',
      customerId: 'cust-ege',
      customer: { id: 'cust-ege', name: 'Ege Nakliyat Ltd.' },
      baseAmount: 50000,
      vatRate: 20,
      withholdMode: WithholdMode.NONE,
      paymentStatusLabel: PaymentStatusLabel.PAID,
    });
    const unpaidInvoice = makeInvoiceFixture({
      id: 'inv-unpaid',
      invoiceNo: 'AAR-2026-0102',
      customerId: 'cust-marmara',
      customer: { id: 'cust-marmara', name: 'Marmara Lojistik A.Ş.' },
      baseAmount: 10000,
      vatRate: 20,
      withholdMode: WithholdMode.NONE,
      paymentStatusLabel: PaymentStatusLabel.UNPAID,
    });
    const partialInvoice = makeInvoiceFixture({
      id: 'inv-partial',
      invoiceNo: 'AAR-2026-0103',
      customerId: 'cust-anadolu',
      customer: { id: 'cust-anadolu', name: 'Anadolu Taşımacılık A.Ş.' },
      baseAmount: 5000,
      vatRate: 20,
      withholdMode: WithholdMode.NONE,
      paymentStatusLabel: PaymentStatusLabel.PARTIAL,
    });

    const { service, invoiceFindMany } = createDashboardHarness([
      paidInvoice,
      unpaidInvoice,
      partialInvoice,
    ]);

    const summary = await service.getSummary();

    const receivablesCalls = invoiceFindMany.mock.calls
      .map((call) => call.arguments[0] as InvoiceFindManyArgs | undefined)
      .filter(
        (args) =>
          args?.where?.paymentStatusLabel?.not === PaymentStatusLabel.PAID,
      );

    assert.equal(receivablesCalls.length, 2);
    assert.ok(
      receivablesCalls.some((args) => args?.select !== undefined),
      'receivables balance query should exclude PAID invoices',
    );
    assert.ok(
      receivablesCalls.some((args) => args?.include !== undefined),
      'unpaid invoices list query should exclude PAID invoices',
    );

    // UNPAID (10,000 + 20% VAT = 12,000) + PARTIAL (5,000 + 20% VAT = 6,000) = 18,000
    assert.equal(summary.totalReceivables, 18000);
    assert.equal(summary.pendingReceivables, 18000);
    assert.equal(summary.unpaidInvoicesCount, 2);
    assert.deepEqual(
      summary.unpaidInvoices.map((inv) => ({
        id: inv.id,
        paymentStatus: inv.paymentStatus,
        remainingAmount: inv.remainingAmount,
      })),
      [
        {
          id: 'inv-unpaid',
          paymentStatus: PaymentStatusLabel.UNPAID,
          remainingAmount: 12000,
        },
        {
          id: 'inv-partial',
          paymentStatus: PaymentStatusLabel.PARTIAL,
          remainingAmount: 6000,
        },
      ],
    );
  });

  it('returns zero receivables and empty unpaidInvoices when all invoices are PAID', async () => {
    const { service } = createDashboardHarness([
      makeInvoiceFixture({
        id: 'inv-settled',
        baseAmount: 25000,
        vatRate: 20,
        withholdMode: WithholdMode.NONE,
        paymentStatusLabel: PaymentStatusLabel.PAID,
      }),
    ]);

    const summary = await service.getSummary();

    assert.equal(summary.totalReceivables, 0);
    assert.equal(summary.pendingReceivables, 0);
    assert.equal(summary.unpaidInvoicesCount, 0);
    assert.deepEqual(summary.unpaidInvoices, []);
  });
});
