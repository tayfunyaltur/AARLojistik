import assert from 'node:assert/strict';
import { describe, it, mock, type Mock } from 'node:test';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { CustomerType, type Customer } from '@aar/database';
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
    findUnique: ReturnType<typeof mock.fn>;
    findFirst: ReturnType<typeof mock.fn>;
    update: ReturnType<typeof mock.fn>;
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
      findUnique: mock.fn(),
      findFirst: mock.fn(),
      update: mock.fn(),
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
