import assert from 'node:assert/strict';
import { describe, it, mock, type Mock } from 'node:test';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  CustomerPaymentDirection,
  CustomerPaymentMethod,
  CustomerType,
  ExpenseCategory,
  ExpenseType,
  Prisma,
  TripStatus,
  type Customer,
} from '@aar/database';
import type { PrismaService } from '../../prisma/prisma.service';
import { CustomersService } from './customers.service';

interface CustomersTxMock {
  expense: { deleteMany: ReturnType<typeof mock.fn> };
  invoice: { deleteMany: ReturnType<typeof mock.fn> };
  trip: { deleteMany: ReturnType<typeof mock.fn> };
  route: { deleteMany: ReturnType<typeof mock.fn> };
  customerPayment: { deleteMany: ReturnType<typeof mock.fn> };
  customer: { delete: ReturnType<typeof mock.fn> };
}

type CustomersTransactionFn = <T>(
  cb: (tx: CustomersTxMock) => Promise<T>,
) => Promise<T>;

interface CustomersPrismaMock {
  $transaction: Mock<CustomersTransactionFn>;
  customer: {
    findMany: ReturnType<typeof mock.fn>;
    findUnique: ReturnType<typeof mock.fn>;
    findFirst: ReturnType<typeof mock.fn>;
    create: ReturnType<typeof mock.fn>;
    update: ReturnType<typeof mock.fn>;
  };
  customerPayment: {
    create: ReturnType<typeof mock.fn>;
    findMany: ReturnType<typeof mock.fn>;
  };
  invoice: {
    findMany: ReturnType<typeof mock.fn>;
  };
  trip: {
    findMany: ReturnType<typeof mock.fn>;
  };
  expense: {
    findMany: ReturnType<typeof mock.fn>;
  };
}

function makeCustomer(overrides: Partial<Customer> = {}): Customer {
  const now = new Date('2026-04-01T08:00:00.000Z');
  return {
    id: 'cust-marmara',
    name: 'Marmara Gıda Lojistik A.Ş.',
    normalizedName: 'marmara gıda lojistik a.ş.',
    cariType: CustomerType.MUSTERI,
    phone: '0212 555 44 33',
    taxInfo: 'Büyük Mükellefler / 6120458910',
    note: 'Aylık fatura kesilir',
    createdById: 'user-admin',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createCustomersHarness() {
  const txMock: CustomersTxMock = {
    expense: { deleteMany: mock.fn() },
    invoice: { deleteMany: mock.fn() },
    trip: { deleteMany: mock.fn() },
    route: { deleteMany: mock.fn() },
    customerPayment: { deleteMany: mock.fn() },
    customer: { delete: mock.fn() },
  };

  const prismaMock: CustomersPrismaMock = {
    $transaction: mock.fn(async <T>(cb: (tx: CustomersTxMock) => Promise<T>) =>
      cb(txMock),
    ),
    customer: {
      findMany: mock.fn(),
      findUnique: mock.fn(),
      findFirst: mock.fn(),
      create: mock.fn(),
      update: mock.fn(),
    },
    customerPayment: {
      create: mock.fn(),
      findMany: mock.fn(),
    },
    invoice: {
      findMany: mock.fn(),
    },
    trip: {
      findMany: mock.fn(),
    },
    expense: {
      findMany: mock.fn(),
    },
  };

  const service = new CustomersService(prismaMock as unknown as PrismaService);
  return { service, prismaMock, txMock };
}

describe('CustomersService.remove', () => {
  it('deletes related expenses, invoices, trips, routes, and payments in a transaction before deleting the customer', async () => {
    const { service, prismaMock, txMock } = createCustomersHarness();
    const callOrder: string[] = [];
    const deletedCustomer = makeCustomer();

    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-marmara',
    }));
    txMock.expense.deleteMany.mock.mockImplementationOnce(async () => {
      callOrder.push('expense.deleteMany');
      return { count: 3 };
    });
    txMock.invoice.deleteMany.mock.mockImplementationOnce(async () => {
      callOrder.push('invoice.deleteMany');
      return { count: 2 };
    });
    txMock.trip.deleteMany.mock.mockImplementationOnce(async () => {
      callOrder.push('trip.deleteMany');
      return { count: 2 };
    });
    txMock.route.deleteMany.mock.mockImplementationOnce(async () => {
      callOrder.push('route.deleteMany');
      return { count: 1 };
    });
    txMock.customerPayment.deleteMany.mock.mockImplementationOnce(async () => {
      callOrder.push('customerPayment.deleteMany');
      return { count: 1 };
    });
    txMock.customer.delete.mock.mockImplementationOnce(async () => {
      callOrder.push('customer.delete');
      return deletedCustomer;
    });

    const result = await service.remove('cust-marmara');

    assert.deepEqual(result, deletedCustomer);
    assert.equal(prismaMock.$transaction.mock.callCount(), 1);
    assert.deepEqual(callOrder, [
      'expense.deleteMany',
      'invoice.deleteMany',
      'trip.deleteMany',
      'route.deleteMany',
      'customerPayment.deleteMany',
      'customer.delete',
    ]);
    assert.deepEqual(txMock.expense.deleteMany.mock.calls[0]?.arguments, [
      { where: { trip: { is: { customerId: 'cust-marmara' } } } },
    ]);
    assert.deepEqual(txMock.invoice.deleteMany.mock.calls[0]?.arguments, [
      {
        where: {
          OR: [
            { customerId: 'cust-marmara' },
            { trips: { some: { customerId: 'cust-marmara' } } },
          ],
        },
      },
    ]);
    assert.deepEqual(txMock.trip.deleteMany.mock.calls[0]?.arguments, [
      { where: { customerId: 'cust-marmara' } },
    ]);
    assert.deepEqual(txMock.route.deleteMany.mock.calls[0]?.arguments, [
      { where: { customerId: 'cust-marmara' } },
    ]);
    assert.deepEqual(txMock.customerPayment.deleteMany.mock.calls[0]?.arguments, [
      { where: { customerId: 'cust-marmara' } },
    ]);
    assert.deepEqual(txMock.customer.delete.mock.calls[0]?.arguments, [
      { where: { id: 'cust-marmara' } },
    ]);
  });

  it('throws NotFoundException when customer does not exist without starting a transaction', async () => {
    const { service, prismaMock } = createCustomersHarness();
    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => null);

    await assert.rejects(
      () => service.remove('missing-customer'),
      NotFoundException,
    );
    assert.equal(prismaMock.$transaction.mock.callCount(), 0);
  });
});

describe('CustomersService.update', () => {
  it('updates trimmed name, normalizedName, phone, taxInfo, and note', async () => {
    const { service, prismaMock } = createCustomersHarness();
    const updatedCustomer = makeCustomer({
      name: 'Anadolu Çelik Sanayi',
      normalizedName: 'anadolu çelik sanayi',
      phone: '0232 411 22 00',
      taxInfo: 'Konak VD / 1092837465',
      note: 'Vade 30 gün',
    });

    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-marmara',
      normalizedName: 'marmara gıda lojistik a.ş.',
    }));
    prismaMock.customer.findFirst.mock.mockImplementationOnce(async () => null);
    prismaMock.customer.update.mock.mockImplementationOnce(
      async () => updatedCustomer,
    );

    const result = await service.update('cust-marmara', {
      name: '  Anadolu Çelik Sanayi  ',
      phone: ' 0232 411 22 00 ',
      taxOffice: 'Konak VD',
      taxNumber: '1092837465',
      notes: '  Vade 30 gün ',
    });

    assert.deepEqual(result, updatedCustomer);
    assert.equal(prismaMock.customer.update.mock.callCount(), 1);
    assert.deepEqual(prismaMock.customer.update.mock.calls[0]?.arguments, [
      {
        where: { id: 'cust-marmara' },
        data: {
          name: 'Anadolu Çelik Sanayi',
          normalizedName: 'anadolu çelik sanayi',
          phone: '0232 411 22 00',
          taxInfo: 'Konak VD / 1092837465',
          note: 'Vade 30 gün',
        },
      },
    ]);
  });

  it('throws NotFoundException when updating a non-existent customer', async () => {
    const { service, prismaMock } = createCustomersHarness();
    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => null);

    await assert.rejects(
      () => service.update('missing-customer', { phone: '0212 000 00 00' }),
      NotFoundException,
    );
    assert.equal(prismaMock.customer.update.mock.callCount(), 0);
  });

  it('throws BadRequestException when name is blank', async () => {
    const { service, prismaMock } = createCustomersHarness();
    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-marmara',
      normalizedName: 'marmara gıda lojistik a.ş.',
    }));

    await assert.rejects(
      () => service.update('cust-marmara', { name: '   ' }),
      BadRequestException,
    );
    assert.equal(prismaMock.customer.update.mock.callCount(), 0);
  });

  it('throws ConflictException when normalizedName collides with another customer', async () => {
    const { service, prismaMock } = createCustomersHarness();
    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-marmara',
      normalizedName: 'marmara gıda lojistik a.ş.',
    }));
    prismaMock.customer.findFirst.mock.mockImplementationOnce(async () => ({
      id: 'cust-other',
    }));

    await assert.rejects(
      () => service.update('cust-marmara', { name: 'Ege Lojistik' }),
      ConflictException,
    );
    assert.equal(prismaMock.customer.update.mock.callCount(), 0);
  });
});

describe('CustomersService cariType creation and filtering', () => {
  it('creates customers with explicit cariType and defaults to MUSTERI', async () => {
    const { service, prismaMock } = createCustomersHarness();

    prismaMock.customer.findUnique.mock.mockImplementation(async () => null);
    prismaMock.customer.create.mock.mockImplementationOnce(async () =>
      makeCustomer({ cariType: CustomerType.MUSTERI }),
    );

    await service.create({ name: 'Trakya Gıda A.Ş.' }, 'user-admin');
    const defaultCreate = prismaMock.customer.create.mock.calls[0]
      ?.arguments[0] as { data: { cariType: CustomerType } };
    assert.equal(defaultCreate.data.cariType, CustomerType.MUSTERI);

    prismaMock.customer.create.mock.mockImplementationOnce(async () =>
      makeCustomer({
        id: 'cust-opet',
        name: 'Opet Akaryakıt',
        cariType: CustomerType.TEDARIKCI,
      }),
    );
    await service.create({
      name: 'Opet Akaryakıt',
      cariType: CustomerType.TEDARIKCI,
    });
    const supplierCreate = prismaMock.customer.create.mock.calls[1]
      ?.arguments[0] as { data: { cariType: CustomerType } };
    assert.equal(supplierCreate.data.cariType, CustomerType.TEDARIKCI);

    await assert.rejects(
      () =>
        service.create({
          name: 'Hatalı Cari',
          cariType: 'INVALID_TYPE' as unknown as CustomerType,
        }),
      BadRequestException,
    );
  });

  it('includes MUSTERI_TEDARIKCI when filtering by MUSTERI or TEDARIKCI', async () => {
    const { service, prismaMock } = createCustomersHarness();
    prismaMock.customer.findMany.mock.mockImplementation(async () => []);

    await service.findAll({ cariType: CustomerType.MUSTERI });
    assert.deepEqual(prismaMock.customer.findMany.mock.calls[0]?.arguments[0], {
      where: {
        cariType: {
          in: [CustomerType.MUSTERI, CustomerType.MUSTERI_TEDARIKCI],
        },
      },
      orderBy: { name: 'asc' },
    });

    await service.findAll({ cariType: CustomerType.TEDARIKCI });
    assert.deepEqual(prismaMock.customer.findMany.mock.calls[1]?.arguments[0], {
      where: {
        cariType: {
          in: [CustomerType.TEDARIKCI, CustomerType.MUSTERI_TEDARIKCI],
        },
      },
      orderBy: { name: 'asc' },
    });

    await service.findAll({ cariType: CustomerType.MUSTERI_TEDARIKCI });
    assert.deepEqual(prismaMock.customer.findMany.mock.calls[2]?.arguments[0], {
      where: {
        cariType: CustomerType.MUSTERI_TEDARIKCI,
      },
      orderBy: { name: 'asc' },
    });
  });
});

describe('CustomersService.recordPayment', () => {
  it('records an OUTGOING payment with paymentMethod, referenceNo, and note', async () => {
    const { service, prismaMock } = createCustomersHarness();
    const expectedPayment = {
      id: 'pay-out-1',
      customerId: 'cust-opet',
      paymentDate: new Date('2026-04-15T00:00:00.000Z'),
      amount: new Prisma.Decimal('4500.00'),
      direction: CustomerPaymentDirection.OUTGOING,
      paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
      referenceNo: 'DEK-2026-88',
      note: 'Nisan ayı yakıt ödemesi',
      createdById: 'user-finance',
    };

    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-opet',
    }));
    prismaMock.customerPayment.create.mock.mockImplementationOnce(
      async () => expectedPayment,
    );

    const result = await service.recordPayment(
      'cust-opet',
      {
        paymentDate: '2026-04-15',
        amount: 4500,
        direction: CustomerPaymentDirection.OUTGOING,
        paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
        referenceNo: '  DEK-2026-88  ',
        note: '  Nisan ayı yakıt ödemesi ',
      },
      'user-finance',
    );

    assert.deepEqual(result, expectedPayment);
    const createCall = prismaMock.customerPayment.create.mock.calls[0]
      ?.arguments[0] as {
      data: {
        customerId: string;
        paymentDate: Date;
        amount: Prisma.Decimal;
        direction: CustomerPaymentDirection;
        paymentMethod: CustomerPaymentMethod | null;
        referenceNo: string | null;
        note: string | null;
        createdById: string | null;
      };
    };
    assert.equal(createCall.data.customerId, 'cust-opet');
    assert.deepEqual(
      createCall.data.paymentDate,
      new Date('2026-04-15T00:00:00.000Z'),
    );
    assert.equal(createCall.data.amount.toString(), '4500');
    assert.equal(createCall.data.direction, CustomerPaymentDirection.OUTGOING);
    assert.equal(
      createCall.data.paymentMethod,
      CustomerPaymentMethod.HAVALE_EFT,
    );
    assert.equal(createCall.data.referenceNo, 'DEK-2026-88');
    assert.equal(createCall.data.note, 'Nisan ayı yakıt ödemesi');
    assert.equal(createCall.data.createdById, 'user-finance');
  });

  it('rejects non-positive amounts and missing customers', async () => {
    const { service, prismaMock } = createCustomersHarness();

    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => null);
    await assert.rejects(
      () =>
        service.recordPayment('missing', {
          paymentDate: '2026-04-15',
          amount: 1000,
        }),
      NotFoundException,
    );

    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-opet',
    }));
    await assert.rejects(
      () =>
        service.recordPayment('cust-opet', {
          paymentDate: '2026-04-15',
          amount: 0,
        }),
      BadRequestException,
    );
  });
});

describe('CustomersService.getStatement and findAllWithBalances reconciliation', () => {
  it('returns customerName, openingBalance, chronological rows across all entry types, excludes TRIP_FUEL expenses, and reconciles 100% with findAllWithBalances', async () => {
    const { service, prismaMock } = createCustomersHarness();
    const hybridCustomer = makeCustomer({
      id: 'cust-hybrid',
      name: 'Ege Petrol ve Lojistik A.Ş.',
      normalizedName: 'ege petrol ve lojistik a.ş.',
      cariType: CustomerType.MUSTERI_TEDARIKCI,
    });

    const invoices = [
      {
        id: 'inv-open',
        invoiceDate: new Date('2026-03-10T00:00:00.000Z'),
        invoiceNo: 'FTR-2026-010',
        baseAmount: new Prisma.Decimal('10000.00'),
        vatRate: 20,
        withholdMode: 'AUTO',
        createdAt: new Date('2026-03-10T09:00:00.000Z'),
        trips: [],
      },
      {
        id: 'inv-1',
        invoiceDate: new Date('2026-04-02T00:00:00.000Z'),
        invoiceNo: 'FTR-2026-041',
        baseAmount: new Prisma.Decimal('15000.00'),
        vatRate: 20,
        withholdMode: 'AUTO',
        createdAt: new Date('2026-04-02T09:00:00.000Z'),
        trips: [
          {
            id: 'trip-inv-1',
            tripNo: 'NK-2026-000011',
            tripDate: new Date('2026-04-01T00:00:00.000Z'),
            fromLocation: 'İzmir',
            toLocation: 'İstanbul',
            status: TripStatus.COMPLETED,
            plateSnapshot: '35 EGE 35',
            vehicle: { plate: '35 EGE 35' },
          },
        ],
      },
    ];

    const uninvoicedTrips = [
      {
        id: 'trip-uninv-1',
        tripNo: 'NK-2026-000018',
        tripDate: new Date('2026-04-05T00:00:00.000Z'),
        fromLocation: 'Manisa',
        toLocation: 'Bursa',
        plateSnapshot: '35 EGE 35',
        vehicle: { plate: '35 EGE 35' },
        weightKg: null,
        ratePerKg: null,
        freightAmount: new Prisma.Decimal('5000.00'),
        vatRate: 20,
        withholdMode: 'NONE',
        createdAt: new Date('2026-04-05T10:00:00.000Z'),
      },
    ];

    const payments = [
      {
        id: 'pay-open-in',
        paymentDate: new Date('2026-03-20T00:00:00.000Z'),
        amount: new Prisma.Decimal('4000.00'),
        direction: CustomerPaymentDirection.INCOMING,
        paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
        referenceNo: 'HAV-0320',
        sourceTripId: null,
        note: 'Mart tahsilatı',
        createdAt: new Date('2026-03-20T11:00:00.000Z'),
        sourceTrip: null,
        sourceExpense: null,
      },
      {
        id: 'pay-out-1',
        paymentDate: new Date('2026-04-15T00:00:00.000Z'),
        amount: new Prisma.Decimal('4500.00'),
        direction: CustomerPaymentDirection.OUTGOING,
        paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
        referenceNo: 'DEK-0415',
        sourceTripId: null,
        note: 'Bakım faturası ödemesi',
        createdAt: new Date('2026-04-15T14:00:00.000Z'),
        sourceTrip: null,
        sourceExpense: {
          invoiceNo: 'SRV-0408',
          plateRef: '35 EGE 35',
          vehicle: { plate: '35 EGE 35' },
        },
      },
      {
        id: 'pay-in-1',
        paymentDate: new Date('2026-04-12T00:00:00.000Z'),
        amount: new Prisma.Decimal('10000.00'),
        direction: CustomerPaymentDirection.INCOMING,
        paymentMethod: CustomerPaymentMethod.NAKIT,
        referenceNo: 'TAH-0412',
        sourceTripId: null,
        note: 'Nisan kısmi tahsilat',
        createdAt: new Date('2026-04-12T12:00:00.000Z'),
        sourceTrip: null,
        sourceExpense: null,
      },
      {
        id: 'pay-fuel-1',
        paymentDate: new Date('2026-04-10T00:00:00.000Z'),
        amount: new Prisma.Decimal('3500.00'),
        direction: CustomerPaymentDirection.INCOMING,
        paymentMethod: CustomerPaymentMethod.CARI_MAHSUP,
        referenceNo: 'YKT-0410',
        sourceTripId: 'trip-fuel-1',
        note: 'Sefer Yakıt Mahsubu (NK-2026-000019)',
        createdAt: new Date('2026-04-10T10:00:00.000Z'),
        sourceTrip: {
          tripNo: 'NK-2026-000019',
          plateSnapshot: '35 EGE 35',
          fuelReceiptNo: 'YKT-0410',
          vehicle: { plate: '35 EGE 35' },
        },
        sourceExpense: null,
      },
    ];

    const supplierExpenses = [
      {
        id: 'exp-open',
        expenseDate: new Date('2026-03-25T00:00:00.000Z'),
        category: ExpenseCategory.LASTIK,
        plateRef: '35 EGE 35',
        vehicle: { plate: '35 EGE 35' },
        invoiceNo: 'LST-0325',
        amount: new Prisma.Decimal('2600.00'),
        description: 'Stepne değişimi',
        paymentMethod: null,
        createdAt: new Date('2026-03-25T15:00:00.000Z'),
      },
      {
        id: 'exp-supp-1',
        expenseDate: new Date('2026-04-08T00:00:00.000Z'),
        category: ExpenseCategory.BAKIM_ONARIM,
        plateRef: '35 EGE 35',
        vehicle: { plate: '35 EGE 35' },
        invoiceNo: 'SRV-0408',
        amount: new Prisma.Decimal('4500.00'),
        description: 'Yağ ve filtre bakımı',
        paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
        createdAt: new Date('2026-04-08T10:00:00.000Z'),
      },
    ];

    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: hybridCustomer.id,
      name: hybridCustomer.name,
      cariType: hybridCustomer.cariType,
      phone: hybridCustomer.phone,
      taxInfo: hybridCustomer.taxInfo,
      note: hybridCustomer.note,
    }));
    prismaMock.invoice.findMany.mock.mockImplementationOnce(
      async () => invoices,
    );
    prismaMock.trip.findMany.mock.mockImplementationOnce(
      async () => uninvoicedTrips,
    );
    prismaMock.customerPayment.findMany.mock.mockImplementationOnce(
      async () => payments,
    );
    prismaMock.expense.findMany.mock.mockImplementationOnce(
      async () => supplierExpenses,
    );

    const statement = await service.getStatement('cust-hybrid', {
      dateFrom: '2026-04-01',
      dateTo: '2026-04-30',
    });

    assert.equal(statement.customerName, 'Ege Petrol ve Lojistik A.Ş.');
    assert.equal(statement.openingBalance, 5000);
    assert.equal(statement.totalDebit, 27900);
    assert.equal(statement.totalCredit, 18000);
    assert.equal(statement.closingBalance, 14900);
    assert.equal(statement.balance, 14900);
    assert.equal(statement.remainingReceivable, 14900);
    assert.equal(statement.remainingPayable, 0);

    const expenseQuery = prismaMock.expense.findMany.mock.calls[0]
      ?.arguments[0] as { where: Record<string, unknown> };
    assert.equal(expenseQuery.where.cariId, 'cust-hybrid');
    assert.equal(expenseQuery.where.type, ExpenseType.EXPENSE);
    assert.deepEqual(expenseQuery.where.OR, [
      { autoSource: null },
      { autoSource: { not: 'TRIP_FUEL' } },
    ]);

    assert.deepEqual(
      statement.rows.map((row) => ({
        type: row.type,
        debit: row.debit,
        credit: row.credit,
        runningBalance: row.runningBalance,
      })),
      [
        { type: 'INVOICE', debit: 17400, credit: 0, runningBalance: 22400 },
        { type: 'TRIP', debit: 6000, credit: 0, runningBalance: 28400 },
        {
          type: 'SUPPLIER_EXPENSE',
          debit: 0,
          credit: 4500,
          runningBalance: 23900,
        },
        { type: 'FUEL_OFFSET', debit: 0, credit: 3500, runningBalance: 20400 },
        { type: 'PAYMENT', debit: 0, credit: 10000, runningBalance: 10400 },
        {
          type: 'OUTGOING_PAYMENT',
          debit: 4500,
          credit: 0,
          runningBalance: 14900,
        },
      ],
    );

    prismaMock.customer.findMany.mock.mockImplementationOnce(async () => [
      {
        ...hybridCustomer,
        invoices: invoices.map((inv) => ({
          baseAmount: inv.baseAmount,
          vatRate: inv.vatRate,
          withholdMode: inv.withholdMode,
        })),
        trips: uninvoicedTrips.map((trip) => ({
          weightKg: trip.weightKg,
          ratePerKg: trip.ratePerKg,
          freightAmount: trip.freightAmount,
          vatRate: trip.vatRate,
          withholdMode: trip.withholdMode,
        })),
        payments: payments.map((payment) => ({
          amount: payment.amount,
          direction: payment.direction,
          sourceTripId: payment.sourceTripId,
        })),
        expenses: supplierExpenses.map((expense) => ({
          amount: expense.amount,
        })),
      },
    ]);

    const balances = await service.findAllWithBalances();
    assert.equal(balances.length, 1);
    const listBalance = balances[0]!;

    assert.equal(listBalance.balance, statement.closingBalance);
    assert.equal(
      listBalance.remainingReceivable,
      statement.remainingReceivable,
    );
    assert.equal(listBalance.remainingPayable, statement.remainingPayable);
    assert.equal(listBalance.fuelOffsetsTotal, 3500);
    assert.equal(listBalance.supplierExpensesTotal, 7100);
    assert.equal(listBalance.outgoingPaymentsTotal, 4500);
  });

  it('rejects reversed date ranges in getStatement', async () => {
    const { service, prismaMock } = createCustomersHarness();
    prismaMock.customer.findUnique.mock.mockImplementationOnce(async () => ({
      id: 'cust-marmara',
      name: 'Marmara Gıda Lojistik A.Ş.',
      cariType: CustomerType.MUSTERI,
      phone: null,
      taxInfo: null,
      note: null,
    }));

    await assert.rejects(
      () =>
        service.getStatement('cust-marmara', {
          dateFrom: '2026-05-01',
          dateTo: '2026-04-01',
        }),
      BadRequestException,
    );
  });
});
