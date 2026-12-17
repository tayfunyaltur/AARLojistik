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
  Prisma,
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
    findFirst: ReturnType<typeof mock.fn>;
    findMany: ReturnType<typeof mock.fn>;
    delete: ReturnType<typeof mock.fn>;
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
      findFirst: mock.fn(),
      findMany: mock.fn(),
      delete: mock.fn(),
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

describe('CustomersService.create and cariType filtering', () => {
  it('defaults cariType to MUSTERI and persists explicit TEDARIKCI or MUSTERI_TEDARIKCI types', async () => {
    const { service, prismaMock } = createCustomersHarness();

    prismaMock.customer.findUnique.mock.mockImplementation(async () => null);
    prismaMock.customer.create.mock.mockImplementation(
      async (args: { data: Partial<Customer> }) => makeCustomer(args.data),
    );

    const defaultCustomer = await service.create(
      { name: '  Trakya Gıda Nakliyat  ' },
      'user-admin',
    );
    assert.equal(defaultCustomer.cariType, CustomerType.MUSTERI);
    assert.equal(defaultCustomer.name, 'Trakya Gıda Nakliyat');

    const supplier = await service.create(
      {
        name: 'Opet Akaryakıt İstasyonu',
        cariType: CustomerType.TEDARIKCI,
        phone: '0262 331 10 20',
      },
      'user-admin',
    );
    assert.equal(supplier.cariType, CustomerType.TEDARIKCI);

    const createData = (
      prismaMock.customer.create.mock.calls[1]?.arguments[0] as {
        data: { cariType: CustomerType; normalizedName: string };
      }
    ).data;
    assert.equal(createData.cariType, CustomerType.TEDARIKCI);
    assert.equal(createData.normalizedName, 'opet akaryakıt istasyonu');
  });

  it('filters findAll by cariType including MUSTERI_TEDARIKCI for MUSTERI and TEDARIKCI queries', async () => {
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
  it('records OUTGOING supplier payments with HAVALE_EFT and rejects manual FUEL_OFFSET', async () => {
    const { service, prismaMock } = createCustomersHarness();
    prismaMock.customer.findUnique.mock.mockImplementation(async () => ({
      id: 'cust-lastik',
    }));
    prismaMock.customerPayment.create.mock.mockImplementation(
      async (args: { data: Record<string, unknown> }) => ({
        id: 'pay-out-1',
        ...args.data,
      }),
    );

    const payment = await service.recordPayment(
      'cust-lastik',
      {
        paymentDate: '2026-04-12',
        amount: 14500.5,
        direction: CustomerPaymentDirection.OUTGOING,
        paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
        note: '  Nisan lastik faturası ödemesi  ',
      },
      'user-finance',
    );

    assert.equal(payment.id, 'pay-out-1');
    const createArg = prismaMock.customerPayment.create.mock.calls[0]
      ?.arguments[0] as {
      data: {
        customerId: string;
        direction: CustomerPaymentDirection;
        paymentMethod: CustomerPaymentMethod;
        amount: Prisma.Decimal;
        note: string | null;
        createdById: string | null;
      };
    };
    assert.equal(createArg.data.customerId, 'cust-lastik');
    assert.equal(createArg.data.direction, CustomerPaymentDirection.OUTGOING);
    assert.equal(createArg.data.paymentMethod, CustomerPaymentMethod.HAVALE_EFT);
    assert.equal(createArg.data.amount.toString(), '14500.5');
    assert.equal(createArg.data.note, 'Nisan lastik faturası ödemesi');
    assert.equal(createArg.data.createdById, 'user-finance');

    await assert.rejects(
      () =>
        service.recordPayment('cust-lastik', {
          paymentDate: '2026-04-12',
          amount: 5000,
          paymentMethod: CustomerPaymentMethod.FUEL_OFFSET,
        }),
      BadRequestException,
    );

    await assert.rejects(
      () =>
        service.recordPayment('cust-lastik', {
          paymentDate: '2026-04-12',
          amount: 0,
        }),
      BadRequestException,
    );
  });
});

describe('CustomersService.listWithBalances and getStatement reconciliation', () => {
  it('computes negative supplier payable balances in listWithBalances and excludes auto-generated expenses', async () => {
    const { service, prismaMock } = createCustomersHarness();
    const supplier = makeCustomer({
      id: 'cust-lastik',
      name: 'Kocaeli Lastik Servisi Ltd. Şti.',
      normalizedName: 'kocaeli lastik servisi ltd. şti.',
      cariType: CustomerType.TEDARIKCI,
    });

    prismaMock.customer.findMany.mock.mockImplementationOnce(async () => [
      {
        ...supplier,
        invoices: [],
        trips: [],
        payments: [
          {
            amount: new Prisma.Decimal('12000.00'),
            direction: CustomerPaymentDirection.OUTGOING,
          },
        ],
        supplierExpenses: [
          { amount: new Prisma.Decimal('24000.00') },
          { amount: new Prisma.Decimal('6500.50') },
        ],
      },
    ]);

    const balances = await service.listWithBalances({
      cariType: CustomerType.TEDARIKCI,
    });

    const queryArg = prismaMock.customer.findMany.mock.calls[0]?.arguments[0] as {
      select: { supplierExpenses: { where: { autoSourceType: null } } };
    };
    assert.deepEqual(queryArg.select.supplierExpenses.where, {
      autoSourceType: null,
    });

    assert.equal(balances.length, 1);
    const row = balances[0]!;
    assert.equal(row.cariType, CustomerType.TEDARIKCI);
    assert.equal(row.supplierExpensesTotal, 30500.5);
    assert.equal(row.outgoingPaymentsTotal, 12000);
    assert.equal(row.totalDebit, 12000);
    assert.equal(row.totalCredit, 30500.5);
    assert.equal(row.balance, -18500.5);
    assert.equal(row.remainingReceivable, 0);
    assert.equal(row.remainingPayable, 18500.5);
  });

  it('reconciles getStatement with real customer name, unified entries, openingBalance, inclusive date boundaries, and exact listWithBalances parity', async () => {
    const { service, prismaMock } = createCustomersHarness();
    const hybridCustomer = makeCustomer({
      id: 'cust-dorteller',
      name: 'Dörteller Demir Çelik A.Ş.',
      normalizedName: 'dörteller demir çelik a.ş.',
      cariType: CustomerType.MUSTERI_TEDARIKCI,
      phone: '0262 658 44 00',
      taxInfo: 'Gebze VD / 3110224455',
    });

    const allInvoices = [
      {
        id: 'inv-pre',
        invoiceDate: new Date('2026-03-25T10:00:00.000Z'),
        invoiceNo: 'FTR-2026-010',
        baseAmount: new Prisma.Decimal('10000.00'),
        vatRate: 20,
        withholdMode: 'auto',
        createdAt: new Date('2026-03-25T10:00:00.000Z'),
        trips: [
          {
            id: 'trip-pre',
            tripNo: 'NK-2026-000010',
            tripDate: new Date('2026-03-24T00:00:00.000Z'),
            fromLocation: 'Gebze',
            toLocation: 'Ankara',
            status: 'COMPLETED',
            plateSnapshot: '41 DRT 01',
            vehicle: { plate: '41 DRT 01' },
          },
        ],
      },
      {
        id: 'inv-in',
        invoiceDate: new Date('2026-04-01T00:00:00.000Z'),
        invoiceNo: 'FTR-2026-021',
        baseAmount: new Prisma.Decimal('20000.00'),
        vatRate: 20,
        withholdMode: 'auto',
        createdAt: new Date('2026-04-01T08:00:00.000Z'),
        trips: [
          {
            id: 'trip-in-1',
            tripNo: 'NK-2026-000021',
            tripDate: new Date('2026-04-01T00:00:00.000Z'),
            fromLocation: 'Kocaeli',
            toLocation: 'İzmir',
            status: 'COMPLETED',
            plateSnapshot: '34 ABC 123',
            vehicle: { plate: '34 ABC 123' },
          },
        ],
      },
    ];

    const allUninvoicedTrips = [
      {
        id: 'trip-uninv',
        tripNo: 'NK-2026-000025',
        tripDate: new Date('2026-04-10T12:00:00.000Z'),
        fromLocation: 'Bursa',
        toLocation: 'Konya',
        plateSnapshot: '34 ABC 123',
        weightKg: null,
        ratePerKg: null,
        freightAmount: new Prisma.Decimal('5000.00'),
        vatRate: 20,
        withholdMode: 'auto',
        createdAt: new Date('2026-04-10T12:00:00.000Z'),
        vehicle: { plate: '34 ABC 123' },
      },
    ];

    const allPayments = [
      {
        id: 'pay-pre',
        paymentDate: new Date('2026-03-28T09:00:00.000Z'),
        amount: new Prisma.Decimal('4000.00'),
        direction: CustomerPaymentDirection.INCOMING,
        paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
        tripId: null,
        linkedExpenseId: null,
        note: 'Mart avans tahsilatı',
        createdAt: new Date('2026-03-28T09:00:00.000Z'),
        trip: null,
      },
      {
        id: 'pay-fuel',
        paymentDate: new Date('2026-04-12T14:00:00.000Z'),
        amount: new Prisma.Decimal('8000.00'),
        direction: CustomerPaymentDirection.INCOMING,
        paymentMethod: CustomerPaymentMethod.FUEL_OFFSET,
        tripId: 'trip-in-1',
        linkedExpenseId: 'exp-trip-fuel-1',
        note: 'NK-2026-000021 nolu sefer yakıt mahsubu',
        createdAt: new Date('2026-04-12T14:00:00.000Z'),
        trip: { plateSnapshot: '34 ABC 123', vehicle: { plate: '34 ABC 123' } },
      },
      {
        id: 'pay-out',
        paymentDate: new Date('2026-04-30T23:59:59.000Z'),
        amount: new Prisma.Decimal('3500.00'),
        direction: CustomerPaymentDirection.OUTGOING,
        paymentMethod: CustomerPaymentMethod.HAVALE_EFT,
        tripId: null,
        linkedExpenseId: 'exp-sup-1',
        note: 'Tedarikçi bakım ödemesi',
        createdAt: new Date('2026-04-30T23:59:59.000Z'),
        trip: null,
      },
    ];

    const allSupplierExpenses = [
      {
        id: 'exp-pre',
        expenseDate: new Date('2026-03-29T00:00:00.000Z'),
        category: ExpenseCategory.LASTIK,
        invoiceNo: 'LST-100',
        plateRef: '41 DRT 01',
        amount: new Prisma.Decimal('2000.00'),
        vatAmount: new Prisma.Decimal('333.33'),
        description: 'Ön lastik değişimi',
        createdAt: new Date('2026-03-29T00:00:00.000Z'),
        vehicle: { plate: '41 DRT 01' },
      },
      {
        id: 'exp-sup-1',
        expenseDate: new Date('2026-04-15T00:00:00.000Z'),
        category: ExpenseCategory.BAKIM_ONARIM,
        invoiceNo: 'BKM-204',
        plateRef: '34 ABC 123',
        amount: new Prisma.Decimal('9500.00'),
        vatAmount: new Prisma.Decimal('1583.33'),
        description: 'Fren balatası yenileme',
        createdAt: new Date('2026-04-15T00:00:00.000Z'),
        vehicle: { plate: '34 ABC 123' },
      },
    ];

    prismaMock.customer.findUnique.mock.mockImplementation(async () => ({
      id: hybridCustomer.id,
      name: hybridCustomer.name,
      cariType: hybridCustomer.cariType,
      phone: hybridCustomer.phone,
      taxInfo: hybridCustomer.taxInfo,
      note: hybridCustomer.note,
    }));
    prismaMock.invoice.findMany.mock.mockImplementation(async () => allInvoices);
    prismaMock.trip.findMany.mock.mockImplementation(
      async () => allUninvoicedTrips,
    );
    prismaMock.customerPayment.findMany.mock.mockImplementation(
      async () => allPayments,
    );
    prismaMock.expense.findMany.mock.mockImplementation(
      async () => allSupplierExpenses,
    );

    // Filtered statement using Turkish DD.MM.YYYY dateFrom and ISO dateTo boundaries.
    const ranged = await service.getStatement('cust-dorteller', {
      dateFrom: '01.04.2026',
      dateTo: '2026-04-30',
    });

    assert.equal(ranged.customer.name, 'Dörteller Demir Çelik A.Ş.');
    assert.deepEqual(ranged.dateRange, {
      from: new Date('2026-04-01T00:00:00.000Z'),
      to: new Date('2026-04-30T23:59:59.999Z'),
    });

    // Opening balance from March entries: inv-pre (11600) - pay-pre (4000) - exp-pre (2000) = 5600.
    assert.equal(ranged.openingBalance, 5600);
    assert.deepEqual(
      ranged.rows.map((r) => r.type),
      ['INVOICE', 'TRIP', 'PAYMENT', 'EXPENSE', 'OUTGOING_PAYMENT'],
    );
    assert.equal(ranged.rows[0]!.runningBalance, 28800); // 5600 + 23200
    assert.equal(ranged.rows[1]!.runningBalance, 34800); // + 6000
    assert.equal(ranged.rows[2]!.paymentMethod, CustomerPaymentMethod.FUEL_OFFSET);
    assert.equal(ranged.rows[2]!.runningBalance, 26800); // - 8000
    assert.equal(ranged.rows[3]!.runningBalance, 17300); // - 9500
    assert.equal(ranged.rows[4]!.runningBalance, 20800); // + 3500
    assert.equal(ranged.balance, 20800);
    assert.equal(ranged.remainingReceivable, 20800);
    assert.equal(ranged.remainingPayable, 0);

    // Unfiltered statement must exactly match listWithBalances on the same dataset.
    const fullStatement = await service.getStatement('cust-dorteller');
    prismaMock.customer.findMany.mock.mockImplementationOnce(async () => [
      {
        ...hybridCustomer,
        invoices: allInvoices.map((inv) => ({
          baseAmount: inv.baseAmount,
          vatRate: inv.vatRate,
          withholdMode: inv.withholdMode,
        })),
        trips: allUninvoicedTrips.map((trip) => ({
          weightKg: trip.weightKg,
          ratePerKg: trip.ratePerKg,
          freightAmount: trip.freightAmount,
          vatRate: trip.vatRate,
          withholdMode: trip.withholdMode,
        })),
        payments: allPayments.map((pay) => ({
          amount: pay.amount,
          direction: pay.direction,
        })),
        supplierExpenses: allSupplierExpenses.map((exp) => ({
          amount: exp.amount,
        })),
      },
    ]);

    const [listed] = await service.listWithBalances();
    assert.equal(fullStatement.openingBalance, 0);
    assert.equal(fullStatement.balance, listed!.balance);
    assert.equal(fullStatement.totalDebit, listed!.totalDebit);
    assert.equal(fullStatement.totalCredit, listed!.totalCredit);
    assert.equal(fullStatement.supplierExpensesTotal, listed!.supplierExpensesTotal);
    assert.equal(fullStatement.outgoingPaymentsTotal, listed!.outgoingPaymentsTotal);

    await assert.rejects(
      () =>
        service.getStatement('cust-dorteller', {
          dateFrom: '2026-05-01',
          dateTo: '2026-04-30',
        }),
      BadRequestException,
    );
  });
});
