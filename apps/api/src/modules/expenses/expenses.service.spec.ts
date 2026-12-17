import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  CustomerPaymentDirection,
  CustomerPaymentMethod,
  CustomerType,
  ExpenseAutoSourceType,
  ExpenseCategory,
  ExpenseDocType,
  ExpensePaymentMethod,
  ExpensePaymentStatus,
  ExpenseType,
  Prisma,
} from '@aar/database';
import type { PrismaService } from '../../prisma/prisma.service';
import { ExpensesService } from './expenses.service';

interface StoredCustomer {
  id: string;
  name: string;
  normalizedName: string;
  cariType: CustomerType;
  createdById: string | null;
}

interface StoredExpenseRecord {
  id: string;
  expenseDate: Date;
  type: ExpenseType;
  category: ExpenseCategory;
  docType: ExpenseDocType;
  tripId: string | null;
  vehicleId: string | null;
  plateRef: string | null;
  firmName: string | null;
  invoiceNo: string | null;
  vatAmount: Prisma.Decimal;
  amount: Prisma.Decimal;
  paymentStatus: ExpensePaymentStatus;
  paymentMethod: ExpensePaymentMethod | null;
  paidAt: Date | null;
  cariId: string | null;
  autoSourceType: ExpenseAutoSourceType | null;
  description: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  vehicle: { id: string; plate: string } | null;
  trip: {
    id: string;
    tripNo: string;
    fromLocation: string;
    toLocation: string;
    vehicleId: string | null;
    plateSnapshot: string | null;
  } | null;
  cari: { id: string; name: string; cariType: CustomerType } | null;
  createdBy: { id: string; username: string; fullName: string } | null;
}

interface StoredLinkedPayment {
  id: string;
  linkedExpenseId: string;
  customerId: string;
  direction: CustomerPaymentDirection;
  paymentMethod: CustomerPaymentMethod;
  paymentDate: Date;
  amount: Prisma.Decimal;
  note: string | null;
  createdById: string | null;
}

function createExpensesHarness() {
  const customers = new Map<string, StoredCustomer>([
    [
      'cust-lastik',
      {
        id: 'cust-lastik',
        name: 'Kocaeli Lastik Servisi',
        normalizedName: 'kocaeli lastik servisi',
        cariType: CustomerType.TEDARIKCI,
        createdById: 'user-admin',
      },
    ],
    [
      'cust-dorteller',
      {
        id: 'cust-dorteller',
        name: 'Dörteller Demir Çelik',
        normalizedName: 'dörteller demir çelik',
        cariType: CustomerType.MUSTERI_TEDARIKCI,
        createdById: 'user-admin',
      },
    ],
  ]);

  const vehicles = new Map<string, { id: string; plate: string }>([
    ['veh-34abc123', { id: 'veh-34abc123', plate: '34 ABC 123' }],
  ]);

  const expenses = new Map<string, StoredExpenseRecord>();
  const payments: StoredLinkedPayment[] = [];
  const callOrder: string[] = [];

  let customerSeq = 0;
  let expenseSeq = 0;
  let paymentSeq = 0;

  const hydrateRelations = (record: StoredExpenseRecord): StoredExpenseRecord => {
    const cari = record.cariId ? customers.get(record.cariId) ?? null : null;
    const vehicle = record.vehicleId
      ? vehicles.get(record.vehicleId) ?? null
      : null;
    return {
      ...record,
      cari: cari
        ? { id: cari.id, name: cari.name, cariType: cari.cariType }
        : null,
      vehicle,
    };
  };

  const txMock = {
    customer: {
      findUnique: mock.fn(
        async (args: {
          where: { id?: string; normalizedName?: string };
        }) => {
          if (args.where.id) {
            return customers.get(args.where.id) ?? null;
          }
          if (args.where.normalizedName) {
            for (const c of customers.values()) {
              if (c.normalizedName === args.where.normalizedName) {
                return c;
              }
            }
          }
          return null;
        },
      ),
      create: mock.fn(
        async (args: {
          data: {
            name: string;
            normalizedName: string;
            cariType: CustomerType;
            createdById: string | null;
          };
        }) => {
          const created: StoredCustomer = {
            id: `cust-auto-${++customerSeq}`,
            ...args.data,
          };
          customers.set(created.id, created);
          return created;
        },
      ),
    },
    vehicle: {
      findUnique: mock.fn(async (args: { where: { id: string } }) => {
        return vehicles.get(args.where.id) ?? null;
      }),
    },
    trip: {
      findUnique: mock.fn(async () => null),
    },
    expense: {
      findUnique: mock.fn(async (args: { where: { id: string } }) => {
        return expenses.get(args.where.id) ?? null;
      }),
      create: mock.fn(
        async (args: {
          data: {
            expenseDate: Date;
            type: ExpenseType;
            category: ExpenseCategory;
            docType: ExpenseDocType;
            tripId: string | null;
            vehicleId: string | null;
            plateRef: string | null;
            firmName: string | null;
            invoiceNo: string | null;
            vatAmount: number;
            amount: number;
            paymentStatus: ExpensePaymentStatus;
            paymentMethod: ExpensePaymentMethod | null;
            paidAt: Date | null;
            cariId: string | null;
            description: string | null;
            createdById: string | null;
          };
        }) => {
          const now = new Date('2026-04-10T09:00:00.000Z');
          const id = `exp-${++expenseSeq}`;
          const record = hydrateRelations({
            id,
            ...args.data,
            vatAmount: new Prisma.Decimal(args.data.vatAmount),
            amount: new Prisma.Decimal(args.data.amount),
            autoSourceType: null,
            createdAt: now,
            updatedAt: now,
            vehicle: null,
            trip: null,
            cari: null,
            createdBy: null,
          });
          expenses.set(id, record);
          return record;
        },
      ),
      update: mock.fn(
        async (args: {
          where: { id: string };
          data: Partial<{
            expenseDate: Date;
            type: ExpenseType;
            category: ExpenseCategory;
            docType: ExpenseDocType;
            tripId: string | null;
            vehicleId: string | null;
            plateRef: string | null;
            firmName: string | null;
            invoiceNo: string | null;
            vatAmount: number;
            amount: number;
            paymentStatus: ExpensePaymentStatus;
            paymentMethod: ExpensePaymentMethod | null;
            paidAt: Date | null;
            cariId: string | null;
            description: string | null;
          }>;
        }) => {
          const existing = expenses.get(args.where.id);
          if (!existing) {
            throw new Error(`Expense not found in harness: ${args.where.id}`);
          }
          const updated = hydrateRelations({
            ...existing,
            ...args.data,
            amount:
              args.data.amount !== undefined
                ? new Prisma.Decimal(args.data.amount)
                : existing.amount,
            vatAmount:
              args.data.vatAmount !== undefined
                ? new Prisma.Decimal(args.data.vatAmount)
                : existing.vatAmount,
            updatedAt: new Date('2026-04-11T09:00:00.000Z'),
          });
          expenses.set(args.where.id, updated);
          return updated;
        },
      ),
      delete: mock.fn(async (args: { where: { id: string } }) => {
        callOrder.push('expense.delete');
        const existing = expenses.get(args.where.id);
        expenses.delete(args.where.id);
        return existing ?? { id: args.where.id };
      }),
    },
    customerPayment: {
      upsert: mock.fn(
        async (args: {
          where: { linkedExpenseId: string };
          create: Omit<StoredLinkedPayment, 'id'>;
          update: Partial<Omit<StoredLinkedPayment, 'id' | 'linkedExpenseId'>>;
        }) => {
          const existing = payments.find(
            (item) => item.linkedExpenseId === args.where.linkedExpenseId,
          );
          if (existing) {
            Object.assign(existing, args.update);
            return existing;
          }
          const created: StoredLinkedPayment = {
            id: `pay-exp-${++paymentSeq}`,
            ...args.create,
          };
          payments.push(created);
          return created;
        },
      ),
      deleteMany: mock.fn(
        async (args: { where: { linkedExpenseId?: string } }) => {
          callOrder.push('customerPayment.deleteMany');
          let removed = 0;
          for (let i = payments.length - 1; i >= 0; i -= 1) {
            const item = payments[i];
            if (!item) continue;
            if (
              args.where.linkedExpenseId &&
              item.linkedExpenseId !== args.where.linkedExpenseId
            ) {
              continue;
            }
            payments.splice(i, 1);
            removed += 1;
          }
          return { count: removed };
        },
      ),
    },
  };

  const prismaMock = {
    $transaction: mock.fn(async <T>(cb: (tx: typeof txMock) => Promise<T>) =>
      cb(txMock),
    ),
    expense: txMock.expense,
  };

  const service = new ExpensesService(prismaMock as unknown as PrismaService);
  return {
    service,
    txMock,
    prismaMock,
    customers,
    expenses,
    payments,
    callOrder,
  };
}

describe('ExpensesService supplier ledger and payment lifecycle', () => {
  it('records ODENMEDI supplier credit without creating an OUTGOING payment and clears paymentMethod/paidAt', async () => {
    const { service, payments, txMock } = createExpensesHarness();

    const created = await service.create(
      {
        expenseDate: '2026-04-05',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.LASTIK,
        docType: ExpenseDocType.INVOICED,
        amount: 24000,
        vatAmount: 4000,
        cariId: 'cust-lastik',
        invoiceNo: 'LST-2026-041',
        paymentStatus: ExpensePaymentStatus.ODENMEDI,
        paymentMethod: ExpensePaymentMethod.HAVALE_EFT,
        paidAt: '2026-04-05',
        description: 'Çekici arka aks 4 adet lastik',
      },
      'user-ops',
    );

    assert.equal(created.cariId, 'cust-lastik');
    assert.equal(created.firmName, 'Kocaeli Lastik Servisi');
    assert.equal(created.paymentStatus, ExpensePaymentStatus.ODENMEDI);
    assert.equal(created.paymentMethod, null);
    assert.equal(created.paidAt, null);
    assert.equal(created.netExpense, 20000);
    assert.equal(payments.length, 0);
    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 0);
    assert.equal(txMock.customerPayment.deleteMany.mock.callCount(), 1);
  });

  it('syncs dual-entry OUTGOING CustomerPayment for ODENDI with NAKIT, KREDI_KARTI, and HAVALE_EFT, but skips for CARI_MAHSUP', async () => {
    const { service, payments } = createExpensesHarness();

    const cashExpense = await service.create(
      {
        expenseDate: '2026-04-06',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.BAKIM_ONARIM,
        docType: ExpenseDocType.INVOICED,
        amount: 6000,
        vatAmount: 1000,
        cariId: 'cust-lastik',
        invoiceNo: 'BKM-101',
        paymentStatus: ExpensePaymentStatus.ODENDI,
        paymentMethod: ExpensePaymentMethod.NAKIT,
        paidAt: '2026-04-07',
        description: 'Yağ ve filtre değişimi',
      },
      'user-ops',
    );

    const cardExpense = await service.create(
      {
        expenseDate: '2026-04-08',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.LASTIK,
        docType: ExpenseDocType.INVOICED,
        amount: 9000,
        vatAmount: 1500,
        cariId: 'cust-lastik',
        paymentStatus: ExpensePaymentStatus.ODENDI,
        paymentMethod: ExpensePaymentMethod.KREDI_KARTI,
      },
      'user-ops',
    );

    const wireExpense = await service.create(
      {
        expenseDate: '2026-04-09',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.BAKIM_ONARIM,
        docType: ExpenseDocType.INVOICED,
        amount: 12000,
        vatAmount: 2000,
        cariId: 'cust-lastik',
        paymentStatus: ExpensePaymentStatus.ODENDI,
        paymentMethod: ExpensePaymentMethod.HAVALE_EFT,
      },
      'user-ops',
    );

    const offsetExpense = await service.create(
      {
        expenseDate: '2026-04-10',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.BAKIM_ONARIM,
        docType: ExpenseDocType.INVOICED,
        amount: 7500,
        vatAmount: 1250,
        cariId: 'cust-dorteller',
        paymentStatus: ExpensePaymentStatus.ODENDI,
        paymentMethod: ExpensePaymentMethod.CARI_MAHSUP,
      },
      'user-ops',
    );

    assert.equal(payments.length, 3);

    const cashPayment = payments.find(
      (p) => p.linkedExpenseId === cashExpense.id,
    )!;
    assert.equal(cashPayment.customerId, 'cust-lastik');
    assert.equal(cashPayment.direction, CustomerPaymentDirection.OUTGOING);
    assert.equal(cashPayment.paymentMethod, CustomerPaymentMethod.NAKIT);
    assert.deepEqual(cashPayment.paymentDate, new Date('2026-04-07T00:00:00.000Z'));
    assert.equal(Number(cashPayment.amount), 6000);
    assert.equal(
      cashPayment.note,
      'Gider ödemesi - Belge: BKM-101 - Yağ ve filtre değişimi',
    );

    const cardPayment = payments.find(
      (p) => p.linkedExpenseId === cardExpense.id,
    )!;
    assert.equal(cardPayment.paymentMethod, CustomerPaymentMethod.KREDI_KARTI);
    assert.deepEqual(cardPayment.paymentDate, new Date('2026-04-08T00:00:00.000Z'));

    const wirePayment = payments.find(
      (p) => p.linkedExpenseId === wireExpense.id,
    )!;
    assert.equal(wirePayment.paymentMethod, CustomerPaymentMethod.HAVALE_EFT);

    assert.equal(
      payments.some((p) => p.linkedExpenseId === offsetExpense.id),
      false,
    );
  });

  it('auto-creates a TEDARIKCI customer inside the transaction when autoCreateSupplier is true and reuses existing normalized matches', async () => {
    const { service, customers, payments, txMock } = createExpensesHarness();

    const first = await service.create(
      {
        expenseDate: '2026-04-11',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.BAKIM_ONARIM,
        docType: ExpenseDocType.INVOICED,
        amount: 8400,
        vatAmount: 1400,
        firmName: '  Gebze Dorse Servis Ltd.  ',
        autoCreateSupplier: true,
        paymentStatus: ExpensePaymentStatus.ODENMEDI,
      },
      'user-ops',
    );

    assert.ok(first.cariId);
    const createdSupplier = customers.get(first.cariId);
    assert.ok(createdSupplier);
    assert.equal(createdSupplier.name, 'Gebze Dorse Servis Ltd.');
    assert.equal(createdSupplier.cariType, CustomerType.TEDARIKCI);
    assert.equal(txMock.customer.create.mock.callCount(), 1);
    assert.equal(payments.length, 0);

    const second = await service.create(
      {
        expenseDate: '2026-04-12',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.BAKIM_ONARIM,
        docType: ExpenseDocType.INVOICED,
        amount: 3600,
        vatAmount: 600,
        firmName: 'GEBZE DORSE SERVİS LTD.',
        autoCreateSupplier: true,
        paymentStatus: ExpensePaymentStatus.ODENDI,
        paymentMethod: ExpensePaymentMethod.HAVALE_EFT,
      },
      'user-ops',
    );

    assert.equal(second.cariId, first.cariId);
    assert.equal(txMock.customer.create.mock.callCount(), 1);
    assert.equal(payments.length, 1);
    assert.equal(payments[0]!.customerId, first.cariId);
  });

  it('transitions ODENMEDI to ODENDI via markAsPaid and syncs or clears OUTGOING payment', async () => {
    const { service, payments } = createExpensesHarness();

    const unpaid = await service.create(
      {
        expenseDate: '2026-04-02',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.LASTIK,
        docType: ExpenseDocType.INVOICED,
        amount: 15000,
        vatAmount: 2500,
        cariId: 'cust-lastik',
        paymentStatus: ExpensePaymentStatus.ODENMEDI,
      },
      'user-ops',
    );

    assert.equal(payments.length, 0);

    const paid = await service.markAsPaid(
      unpaid.id,
      {
        paymentMethod: ExpensePaymentMethod.HAVALE_EFT,
        paidAt: '2026-04-15',
        note: 'Garanti Bankası EFT ile ödendi',
      },
      'user-finance',
    );

    assert.equal(paid.paymentStatus, ExpensePaymentStatus.ODENDI);
    assert.equal(paid.paymentMethod, ExpensePaymentMethod.HAVALE_EFT);
    assert.deepEqual(paid.paidAt, new Date('2026-04-15T00:00:00.000Z'));
    assert.equal(payments.length, 1);
    assert.equal(payments[0]!.direction, CustomerPaymentDirection.OUTGOING);
    assert.equal(payments[0]!.paymentMethod, CustomerPaymentMethod.HAVALE_EFT);
    assert.equal(payments[0]!.note, 'Garanti Bankası EFT ile ödendi');
    assert.equal(payments[0]!.createdById, 'user-finance');

    await service.markAsPaid(unpaid.id, {
      paymentMethod: ExpensePaymentMethod.CARI_MAHSUP,
      paidAt: '2026-04-16',
    });
    assert.equal(payments.length, 0);

    await assert.rejects(
      () =>
        service.markAsPaid('exp-missing', {
          paymentMethod: ExpensePaymentMethod.NAKIT,
        }),
      NotFoundException,
    );
  });

  it('idempotently updates and cleans up linked CustomerPayment on update and remove', async () => {
    const { service, payments, callOrder } = createExpensesHarness();

    const created = await service.create(
      {
        expenseDate: '2026-04-05',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.BAKIM_ONARIM,
        docType: ExpenseDocType.INVOICED,
        amount: 10000,
        vatAmount: 1666.67,
        cariId: 'cust-lastik',
        paymentStatus: ExpensePaymentStatus.ODENDI,
        paymentMethod: ExpensePaymentMethod.NAKIT,
      },
      'user-ops',
    );

    assert.equal(payments.length, 1);
    const initialPaymentId = payments[0]!.id;

    await service.update(
      created.id,
      {
        amount: 11500,
        paymentMethod: ExpensePaymentMethod.HAVALE_EFT,
        paidAt: '2026-04-06',
      },
      'user-finance',
    );

    assert.equal(payments.length, 1);
    assert.equal(payments[0]!.id, initialPaymentId);
    assert.equal(Number(payments[0]!.amount), 11500);
    assert.equal(payments[0]!.paymentMethod, CustomerPaymentMethod.HAVALE_EFT);

    await service.update(created.id, {
      paymentStatus: ExpensePaymentStatus.ODENMEDI,
    });
    assert.equal(payments.length, 0);

    await service.update(created.id, {
      paymentStatus: ExpensePaymentStatus.ODENDI,
      paymentMethod: ExpensePaymentMethod.KREDI_KARTI,
    });
    assert.equal(payments.length, 1);

    callOrder.length = 0;
    const removed = await service.remove(created.id);
    assert.deepEqual(removed, { deleted: true, id: created.id });
    assert.equal(payments.length, 0);
    assert.deepEqual(callOrder, [
      'customerPayment.deleteMany',
      'expense.delete',
    ]);

    await assert.rejects(() => service.remove('exp-missing'), NotFoundException);
  });

  it('skips supplier ledger sync for TRIP_FUEL auto-expenses so FUEL_OFFSET payments are never duplicated or deleted', async () => {
    const { service, expenses, payments, txMock } = createExpensesHarness();
    const now = new Date('2026-04-10T00:00:00.000Z');

    const autoFuelExpense: StoredExpenseRecord = {
      id: 'exp-trip-fuel-1',
      expenseDate: now,
      type: ExpenseType.EXPENSE,
      category: ExpenseCategory.YAKIT,
      docType: ExpenseDocType.INVOICED,
      tripId: 'trip-99',
      vehicleId: 'veh-34abc123',
      plateRef: '34 ABC 123',
      firmName: 'Dörteller Demir Çelik',
      invoiceNo: '#0811',
      vatAmount: new Prisma.Decimal('1666.67'),
      amount: new Prisma.Decimal('10000.00'),
      paymentStatus: ExpensePaymentStatus.ODENDI,
      paymentMethod: ExpensePaymentMethod.HAVALE_EFT,
      paidAt: now,
      cariId: 'cust-dorteller',
      autoSourceType: ExpenseAutoSourceType.TRIP_FUEL,
      description: 'NK-2026-000099 nolu sefer yakıt gideri',
      createdById: 'user-ops',
      createdAt: now,
      updatedAt: now,
      vehicle: { id: 'veh-34abc123', plate: '34 ABC 123' },
      trip: null,
      cari: {
        id: 'cust-dorteller',
        name: 'Dörteller Demir Çelik',
        cariType: CustomerType.MUSTERI_TEDARIKCI,
      },
      createdBy: null,
    };
    expenses.set(autoFuelExpense.id, autoFuelExpense);

    payments.push({
      id: 'pay-fuel-offset-1',
      linkedExpenseId: autoFuelExpense.id,
      customerId: 'cust-dorteller',
      direction: CustomerPaymentDirection.INCOMING,
      paymentMethod: CustomerPaymentMethod.FUEL_OFFSET,
      paymentDate: now,
      amount: new Prisma.Decimal('10000.00'),
      note: 'NK-2026-000099 nolu sefer yakıt mahsubu',
      createdById: 'user-ops',
    });

    await service.update(autoFuelExpense.id, {
      description: 'Güncellenmiş yakıt açıklaması',
    });

    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 0);
    assert.equal(txMock.customerPayment.deleteMany.mock.callCount(), 0);
    assert.equal(payments.length, 1);
    assert.equal(payments[0]!.paymentMethod, CustomerPaymentMethod.FUEL_OFFSET);
  });

  it('rejects invalid amounts and missing cariId with 400/404', async () => {
    const { service } = createExpensesHarness();

    await assert.rejects(
      () =>
        service.create({
          expenseDate: '2026-04-10',
          type: ExpenseType.EXPENSE,
          category: ExpenseCategory.LASTIK,
          docType: ExpenseDocType.UNINVOICED,
          amount: 0,
          vatAmount: 0,
        }),
      BadRequestException,
    );

    await assert.rejects(
      () =>
        service.create({
          expenseDate: '2026-04-10',
          type: ExpenseType.EXPENSE,
          category: ExpenseCategory.LASTIK,
          docType: ExpenseDocType.INVOICED,
          amount: 500,
          vatAmount: 600,
        }),
      BadRequestException,
    );

    await assert.rejects(
      () =>
        service.create({
          expenseDate: '2026-04-10',
          type: ExpenseType.EXPENSE,
          category: ExpenseCategory.LASTIK,
          docType: ExpenseDocType.UNINVOICED,
          amount: 500,
          vatAmount: 0,
          cariId: 'cust-nonexistent',
        }),
      NotFoundException,
    );
  });
});
