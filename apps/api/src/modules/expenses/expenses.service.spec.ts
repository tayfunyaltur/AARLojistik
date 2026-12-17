import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it, mock, type Mock } from 'node:test';
import vm from 'node:vm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  CustomerPaymentDirection,
  CustomerPaymentMethod,
  CustomerType,
  ExpenseCategory,
  ExpenseDocType,
  ExpensePaymentStatus,
  ExpenseType,
  Prisma,
} from '@aar/database';
import ts from 'typescript';
import type { PrismaService } from '../../prisma/prisma.service';
import type { ExpensesService as ExpensesServiceClass } from './expenses.service';

// Node's strip-only TS loader rejects decorators and constructor parameter properties in expenses.service.ts.
function loadExpensesService(): typeof ExpensesServiceClass {
  const candidates = [
    path.resolve(
      process.cwd(),
      'apps/api/src/modules/expenses/expenses.service.ts',
    ),
    path.resolve(process.cwd(), 'src/modules/expenses/expenses.service.ts'),
  ];
  const servicePath = candidates.find((candidate) => existsSync(candidate));
  if (!servicePath) {
    throw new Error('Could not locate expenses.service.ts');
  }

  const source = readFileSync(servicePath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: servicePath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      experimentalDecorators: true,
      emitDecoratorMetadata: false,
      esModuleInterop: true,
    },
  });

  const localRequire = createRequire(servicePath);
  const moduleObj: {
    exports: { ExpensesService?: typeof ExpensesServiceClass };
  } = { exports: {} };
  const wrapper = vm.runInThisContext(
    `(function (exports, require, module, __filename, __dirname) { ${outputText}\n})`,
    { filename: servicePath },
  ) as (
    exports: typeof moduleObj.exports,
    require: NodeJS.Require,
    module: typeof moduleObj,
    filename: string,
    dirname: string,
  ) => void;

  wrapper(
    moduleObj.exports,
    localRequire,
    moduleObj,
    servicePath,
    path.dirname(servicePath),
  );

  if (!moduleObj.exports.ExpensesService) {
    throw new Error('ExpensesService export not found');
  }
  return moduleObj.exports.ExpensesService;
}

const ExpensesService = loadExpensesService();

interface ExpenseRecordFixture {
  id: string;
  expenseDate: Date;
  type: ExpenseType;
  category: ExpenseCategory;
  vehicleId: string | null;
  plateRef: string | null;
  tripId: string | null;
  docType: ExpenseDocType;
  firmName: string | null;
  invoiceNo: string | null;
  vatAmount: Prisma.Decimal;
  amount: Prisma.Decimal;
  description: string | null;
  paymentStatus: ExpensePaymentStatus;
  paymentMethod: CustomerPaymentMethod | null;
  cariId: string | null;
  paidAt: Date | null;
  autoSource: string | null;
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

interface ExpensesTxMock {
  trip: { findUnique: ReturnType<typeof mock.fn> };
  vehicle: { findUnique: ReturnType<typeof mock.fn> };
  customer: {
    findUnique: ReturnType<typeof mock.fn>;
    create: ReturnType<typeof mock.fn>;
  };
  expense: {
    findUnique: ReturnType<typeof mock.fn>;
    create: ReturnType<typeof mock.fn>;
    update: ReturnType<typeof mock.fn>;
    delete: ReturnType<typeof mock.fn>;
  };
  customerPayment: {
    upsert: ReturnType<typeof mock.fn>;
    deleteMany: ReturnType<typeof mock.fn>;
  };
}

type ExpensesTransactionFn = <T>(
  cb: (tx: ExpensesTxMock) => Promise<T>,
) => Promise<T>;

interface ExpensesPrismaMock {
  $transaction: Mock<ExpensesTransactionFn>;
  expense: ExpensesTxMock['expense'];
}

function makeExpenseRecord(
  overrides: Partial<ExpenseRecordFixture> = {},
): ExpenseRecordFixture {
  const date = new Date('2026-04-10T00:00:00.000Z');
  return {
    id: 'exp-1',
    expenseDate: date,
    type: ExpenseType.EXPENSE,
    category: ExpenseCategory.BAKIM_ONARIM,
    vehicleId: 'veh-34abc123',
    plateRef: '34 ABC 123',
    tripId: null,
    docType: ExpenseDocType.INVOICED,
    firmName: 'Anadolu Oto Servis Ltd.',
    invoiceNo: 'SRV-2026-019',
    vatAmount: new Prisma.Decimal('2000.00'),
    amount: new Prisma.Decimal('12000.00'),
    description: 'Fren balatası ve periyodik bakım',
    paymentStatus: ExpensePaymentStatus.ODENDI,
    paymentMethod: CustomerPaymentMethod.KREDI_KARTI,
    cariId: 'cari-servis',
    paidAt: date,
    autoSource: null,
    createdById: 'user-ops',
    createdAt: date,
    updatedAt: date,
    vehicle: { id: 'veh-34abc123', plate: '34 ABC 123' },
    trip: null,
    cari: {
      id: 'cari-servis',
      name: 'Anadolu Oto Servis Ltd.',
      cariType: CustomerType.TEDARIKCI,
    },
    createdBy: {
      id: 'user-ops',
      username: 'operasyon',
      fullName: 'Selin Demir',
    },
    ...overrides,
  };
}

function createExpensesHarness() {
  const txMock: ExpensesTxMock = {
    trip: { findUnique: mock.fn() },
    vehicle: { findUnique: mock.fn() },
    customer: {
      findUnique: mock.fn(),
      create: mock.fn(),
    },
    expense: {
      findUnique: mock.fn(),
      create: mock.fn(),
      update: mock.fn(),
      delete: mock.fn(),
    },
    customerPayment: {
      upsert: mock.fn(),
      deleteMany: mock.fn(),
    },
  };

  const prismaMock: ExpensesPrismaMock = {
    $transaction: mock.fn(async <T>(cb: (tx: ExpensesTxMock) => Promise<T>) =>
      cb(txMock),
    ),
    expense: txMock.expense,
  };

  const service = new ExpensesService(prismaMock as unknown as PrismaService);
  return { service, txMock, prismaMock };
}

describe('ExpensesService.create supplier ledger sync', () => {
  it('does not create an outgoing payment for an unpaid (ODENMEDI) expense linked to a Cari', async () => {
    const { service, txMock } = createExpensesHarness();
    const unpaidRecord = makeExpenseRecord({
      paymentStatus: ExpensePaymentStatus.ODENMEDI,
      paymentMethod: null,
      paidAt: null,
    });

    txMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cari-servis',
      name: 'Anadolu Oto Servis Ltd.',
    }));
    txMock.expense.create.mock.mockImplementationOnce(async () => unpaidRecord);

    const result = await service.create(
      {
        expenseDate: '2026-04-10',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.BAKIM_ONARIM,
        docType: ExpenseDocType.INVOICED,
        cariId: 'cari-servis',
        invoiceNo: 'SRV-2026-019',
        amount: 12000,
        vatAmount: 2000,
        paymentStatus: ExpensePaymentStatus.ODENMEDI,
        paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
        description: 'Fren balatası ve periyodik bakım',
      },
      'user-ops',
    );

    assert.equal(result.paymentStatus, ExpensePaymentStatus.ODENMEDI);
    assert.equal(result.paymentMethod, null);
    assert.equal(result.paidAt, null);
    assert.equal(result.netExpense, 10000);

    const createCall = txMock.expense.create.mock.calls[0]?.arguments[0] as {
      data: {
        paymentStatus: ExpensePaymentStatus;
        paymentMethod: CustomerPaymentMethod | null;
        paidAt: Date | null;
      };
    };
    assert.equal(createCall.data.paymentStatus, ExpensePaymentStatus.ODENMEDI);
    assert.equal(createCall.data.paymentMethod, null);
    assert.equal(createCall.data.paidAt, null);

    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 0);
    assert.deepEqual(txMock.customerPayment.deleteMany.mock.calls[0]?.arguments, [
      { where: { sourceExpenseId: 'exp-1' } },
    ]);
  });

  it('atomically creates an OUTGOING CustomerPayment when a paid (ODENDI) expense is settled via KREDI_KARTI, NAKIT, or HAVALE_EFT', async () => {
    for (const method of [
      CustomerPaymentMethod.KREDI_KARTI,
      CustomerPaymentMethod.NAKIT,
      CustomerPaymentMethod.HAVALE_EFT,
    ]) {
      const { service, txMock } = createExpensesHarness();
      const paidRecord = makeExpenseRecord({
        id: `exp-${method}`,
        paymentStatus: ExpensePaymentStatus.ODENDI,
        paymentMethod: method,
        paidAt: new Date('2026-04-12T00:00:00.000Z'),
      });

      txMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
        id: 'cari-servis',
        name: 'Anadolu Oto Servis Ltd.',
      }));
      txMock.expense.create.mock.mockImplementationOnce(async () => paidRecord);

      await service.create(
        {
          expenseDate: '2026-04-10',
          type: ExpenseType.EXPENSE,
          category: ExpenseCategory.BAKIM_ONARIM,
          docType: ExpenseDocType.INVOICED,
          cariId: 'cari-servis',
          invoiceNo: 'SRV-2026-019',
          amount: 12000,
          vatAmount: 2000,
          paymentStatus: ExpensePaymentStatus.ODENDI,
          paymentMethod: method,
          paidAt: '2026-04-12',
          description: 'Fren balatası ve periyodik bakım',
        },
        'user-ops',
      );

      assert.equal(txMock.customerPayment.upsert.mock.callCount(), 1);
      const upsertArg = txMock.customerPayment.upsert.mock.calls[0]
        ?.arguments[0] as {
        where: { sourceExpenseId: string };
        create: Record<string, unknown>;
        update: Record<string, unknown>;
      };

      assert.deepEqual(upsertArg.where, { sourceExpenseId: `exp-${method}` });
      assert.equal(upsertArg.create.customerId, 'cari-servis');
      assert.equal(
        upsertArg.create.direction,
        CustomerPaymentDirection.OUTGOING,
      );
      assert.equal(upsertArg.create.paymentMethod, method);
      assert.deepEqual(
        upsertArg.create.paymentDate,
        new Date('2026-04-12T00:00:00.000Z'),
      );
      assert.equal(
        Number((upsertArg.create.amount as Prisma.Decimal).toString()),
        12000,
      );
      assert.equal(upsertArg.create.referenceNo, 'SRV-2026-019');
      assert.equal(upsertArg.create.sourceExpenseId, `exp-${method}`);
      assert.equal(upsertArg.create.createdById, 'user-ops');
    }
  });

  it('does not upsert an outgoing payment when paymentMethod is CARI_MAHSUP', async () => {
    const { service, txMock } = createExpensesHarness();
    const offsetRecord = makeExpenseRecord({
      paymentStatus: ExpensePaymentStatus.ODENDI,
      paymentMethod: CustomerPaymentMethod.CARI_MAHSUP,
    });

    txMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cari-servis',
      name: 'Anadolu Oto Servis Ltd.',
    }));
    txMock.expense.create.mock.mockImplementationOnce(async () => offsetRecord);

    await service.create({
      expenseDate: '2026-04-10',
      type: ExpenseType.EXPENSE,
      category: ExpenseCategory.LASTIK,
      docType: ExpenseDocType.UNINVOICED,
      cariId: 'cari-servis',
      amount: 12000,
      vatAmount: 0,
      paymentStatus: ExpensePaymentStatus.ODENDI,
      paymentMethod: CustomerPaymentMethod.CARI_MAHSUP,
    });

    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 0);
    assert.equal(txMock.customerPayment.deleteMany.mock.callCount(), 1);
  });

  it('auto-creates a TEDARIKCI Cari and links cariId when autoCreateSupplierCari is true', async () => {
    const { service, txMock } = createExpensesHarness();
    const createdExpense = makeExpenseRecord({
      id: 'exp-auto-cari',
      cariId: 'cari-lastik-new',
      firmName: 'Bursa Lastik Merkezi',
      cari: {
        id: 'cari-lastik-new',
        name: 'Bursa Lastik Merkezi',
        cariType: CustomerType.TEDARIKCI,
      },
      paymentStatus: ExpensePaymentStatus.ODENMEDI,
      paymentMethod: null,
      paidAt: null,
    });

    txMock.customer.findUnique.mock.mockImplementationOnce(async () => null);
    txMock.customer.create.mock.mockImplementationOnce(async () => ({
      id: 'cari-lastik-new',
      name: 'Bursa Lastik Merkezi',
    }));
    txMock.expense.create.mock.mockImplementationOnce(
      async () => createdExpense,
    );

    const result = await service.create(
      {
        expenseDate: '2026-04-10',
        type: ExpenseType.EXPENSE,
        category: ExpenseCategory.LASTIK,
        docType: ExpenseDocType.INVOICED,
        firmName: '  Bursa Lastik Merkezi  ',
        autoCreateSupplierCari: true,
        amount: 18500,
        vatAmount: 0,
        paymentStatus: ExpensePaymentStatus.ODENMEDI,
      },
      'user-ops',
    );

    assert.equal(txMock.customer.create.mock.callCount(), 1);
    assert.deepEqual(txMock.customer.create.mock.calls[0]?.arguments, [
      {
        data: {
          name: 'Bursa Lastik Merkezi',
          normalizedName: 'bursa lastik merkezi',
          cariType: CustomerType.TEDARIKCI,
          createdById: 'user-ops',
        },
        select: { id: true, name: true },
      },
    ]);

    const expenseCreate = txMock.expense.create.mock.calls[0]?.arguments[0] as {
      data: { cariId: string | null; firmName: string | null };
    };
    assert.equal(expenseCreate.data.cariId, 'cari-lastik-new');
    assert.equal(expenseCreate.data.firmName, 'Bursa Lastik Merkezi');
    assert.equal(result.cariId, 'cari-lastik-new');
  });

  it('reuses existing Cari by normalizedName when autoCreateSupplierCari is true', async () => {
    const { service, txMock } = createExpensesHarness();
    const createdExpense = makeExpenseRecord({
      cariId: 'cari-existing',
      firmName: 'Bursa Lastik Merkezi',
      paymentStatus: ExpensePaymentStatus.ODENMEDI,
      paymentMethod: null,
      paidAt: null,
    });

    txMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cari-existing',
      name: 'BURSA LASTİK MERKEZİ',
    }));
    txMock.expense.create.mock.mockImplementationOnce(
      async () => createdExpense,
    );

    await service.create({
      expenseDate: '2026-04-10',
      type: ExpenseType.EXPENSE,
      category: ExpenseCategory.LASTIK,
      docType: ExpenseDocType.UNINVOICED,
      firmName: 'Bursa Lastik Merkezi',
      autoCreateSupplierCari: true,
      amount: 9000,
      vatAmount: 0,
      paymentStatus: ExpensePaymentStatus.ODENMEDI,
    });

    assert.equal(txMock.customer.create.mock.callCount(), 0);
    const expenseCreate = txMock.expense.create.mock.calls[0]?.arguments[0] as {
      data: { cariId: string | null };
    };
    assert.equal(expenseCreate.data.cariId, 'cari-existing');
  });

  it('rejects invalid amounts and missing Cari references', async () => {
    const { service, txMock } = createExpensesHarness();

    await assert.rejects(
      () =>
        service.create({
          expenseDate: '2026-04-10',
          type: ExpenseType.EXPENSE,
          category: ExpenseCategory.YAKIT,
          docType: ExpenseDocType.UNSPECIFIED,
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
          category: ExpenseCategory.YAKIT,
          docType: ExpenseDocType.INVOICED,
          amount: 1000,
          vatAmount: 1500,
        }),
      BadRequestException,
    );

    txMock.customer.findUnique.mock.mockImplementationOnce(async () => null);
    await assert.rejects(
      () =>
        service.create({
          expenseDate: '2026-04-10',
          type: ExpenseType.EXPENSE,
          category: ExpenseCategory.YAKIT,
          docType: ExpenseDocType.UNSPECIFIED,
          cariId: 'cari-missing',
          amount: 1000,
          vatAmount: 0,
        }),
      NotFoundException,
    );
  });
});

describe('ExpensesService.markAsPaid and remove', () => {
  it('transitions ODENMEDI to ODENDI and upserts the outgoing supplier payment', async () => {
    const { service, txMock } = createExpensesHarness();
    const paidDate = new Date('2026-04-15T00:00:00.000Z');
    const paidRecord = makeExpenseRecord({
      paymentStatus: ExpensePaymentStatus.ODENDI,
      paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
      paidAt: paidDate,
    });

    txMock.expense.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'exp-1',
    }));
    txMock.expense.update.mock.mockImplementationOnce(async () => paidRecord);

    const result = await service.markAsPaid(
      'exp-1',
      {
        paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
        paidAt: '2026-04-15',
        note: 'Garanti EFT ile ödendi',
      },
      'user-finance',
    );

    assert.equal(result.paymentStatus, ExpensePaymentStatus.ODENDI);
    assert.equal(result.paymentMethod, CustomerPaymentMethod.HAVALE_EFT);

    const updateCall = txMock.expense.update.mock.calls[0]?.arguments[0] as {
      where: { id: string };
      data: {
        paymentStatus: ExpensePaymentStatus;
        paymentMethod: CustomerPaymentMethod;
        paidAt: Date;
      };
    };
    assert.deepEqual(updateCall.where, { id: 'exp-1' });
    assert.equal(updateCall.data.paymentStatus, ExpensePaymentStatus.ODENDI);
    assert.equal(
      updateCall.data.paymentMethod,
      CustomerPaymentMethod.HAVALE_EFT,
    );
    assert.deepEqual(updateCall.data.paidAt, paidDate);

    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 1);
    const upsertCall = txMock.customerPayment.upsert.mock.calls[0]
      ?.arguments[0] as {
      where: { sourceExpenseId: string };
      create: Record<string, unknown>;
    };
    assert.deepEqual(upsertCall.where, { sourceExpenseId: 'exp-1' });
    assert.equal(upsertCall.create.customerId, 'cari-servis');
    assert.equal(
      upsertCall.create.direction,
      CustomerPaymentDirection.OUTGOING,
    );
    assert.equal(
      upsertCall.create.paymentMethod,
      CustomerPaymentMethod.HAVALE_EFT,
    );
    assert.equal(upsertCall.create.note, 'Garanti EFT ile ödendi');
    assert.equal(upsertCall.create.createdById, 'user-finance');
  });

  it('throws NotFoundException when marking a non-existent expense as paid', async () => {
    const { service, txMock } = createExpensesHarness();
    txMock.expense.findUnique.mock.mockImplementationOnce(async () => null);

    await assert.rejects(
      () =>
        service.markAsPaid('missing-exp', {
          paymentMethod: CustomerPaymentMethod.NAKIT,
        }),
      NotFoundException,
    );
    assert.equal(txMock.expense.update.mock.callCount(), 0);
  });

  it('deletes the linked supplier CustomerPayment before deleting the expense', async () => {
    const { service, txMock, prismaMock } = createExpensesHarness();
    const callOrder: string[] = [];

    txMock.expense.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'exp-1',
    }));
    txMock.customerPayment.deleteMany.mock.mockImplementationOnce(async () => {
      callOrder.push('customerPayment.deleteMany');
      return { count: 1 };
    });
    txMock.expense.delete.mock.mockImplementationOnce(async () => {
      callOrder.push('expense.delete');
      return { id: 'exp-1' };
    });

    const removed = await service.remove('exp-1');

    assert.deepEqual(removed, { deleted: true, id: 'exp-1' });
    assert.equal(prismaMock.$transaction.mock.callCount(), 1);
    assert.deepEqual(callOrder, [
      'customerPayment.deleteMany',
      'expense.delete',
    ]);
    assert.deepEqual(txMock.customerPayment.deleteMany.mock.calls[0]?.arguments, [
      { where: { sourceExpenseId: 'exp-1' } },
    ]);
    assert.deepEqual(txMock.expense.delete.mock.calls[0]?.arguments, [
      { where: { id: 'exp-1' } },
    ]);
  });

  it('throws NotFoundException when removing a missing expense', async () => {
    const { service, txMock } = createExpensesHarness();
    txMock.expense.findUnique.mock.mockImplementationOnce(async () => null);

    await assert.rejects(() => service.remove('missing-exp'), NotFoundException);
    assert.equal(txMock.customerPayment.deleteMany.mock.callCount(), 0);
    assert.equal(txMock.expense.delete.mock.callCount(), 0);
  });

  it('skips supplier payment sync for autoSource TRIP_FUEL expenses during update', async () => {
    const { service, txMock } = createExpensesHarness();
    const tripFuelRecord = makeExpenseRecord({
      autoSource: 'TRIP_FUEL',
      category: ExpenseCategory.YAKIT,
      paymentStatus: ExpensePaymentStatus.ODENDI,
      paymentMethod: CustomerPaymentMethod.NAKIT,
    });

    txMock.expense.findUnique.mock.mockImplementationOnce(
      async () => tripFuelRecord,
    );
    txMock.expense.update.mock.mockImplementationOnce(
      async () => tripFuelRecord,
    );

    await service.update('exp-1', { description: 'Fiş no güncellendi' });

    assert.equal(txMock.customerPayment.upsert.mock.callCount(), 0);
    assert.equal(txMock.customerPayment.deleteMany.mock.callCount(), 0);
  });
});
