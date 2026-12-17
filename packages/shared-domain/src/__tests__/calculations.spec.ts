import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Decimal from 'decimal.js';
import {
  DEFAULT_WITHHOLD_RATE,
  WITHHOLD_THRESHOLD,
  calculateCustomerBalance,
  calculateCustomerBalanceBreakdown,
  calculateDriverBalance,
  calculateExpenseNet,
  calculateFreightAndVat,
  calculateSimpleDiff,
  calculateVehicleEarnings,
  isDriverEarningType,
} from '../calculations';
import { DriverLedgerType, ExpenseDocType, WithholdMode } from '../enums';

describe('calculateFreightAndVat', () => {
  it('applies HALF_UP rounding to base, VAT, withholding, and net collectible', () => {
    const halfUpBase = calculateFreightAndVat({
      freightAmount: '100.005',
      vatRate: 0,
      withholdMode: WithholdMode.NONE,
    });
    assert.equal(halfUpBase.baseAmount, 100.01);
    assert.equal(halfUpBase.grossTotal, 100.01);
    assert.equal(halfUpBase.netCollectible, 100.01);

    const belowHalf = calculateFreightAndVat({
      freightAmount: '100.004',
      vatRate: 0,
      withholdMode: WithholdMode.NONE,
    });
    assert.equal(belowHalf.baseAmount, 100);

    const computedFromWeight = calculateFreightAndVat({
      weightKg: 3,
      ratePerKg: '33.335',
      vatRate: 20,
      withholdMode: WithholdMode.APPLY,
    });
    assert.equal(computedFromWeight.baseAmount, 100.01);
    assert.equal(computedFromWeight.vatAmount, 20);
    assert.equal(computedFromWeight.grossTotal, 120.01);
    assert.equal(computedFromWeight.withholdAmount, 4);
    assert.equal(computedFromWeight.netCollectible, 116.01);
  });

  it('does not apply withholding in AUTO mode when gross total is 11999.99', () => {
    const result = calculateFreightAndVat({
      freightAmount: '9999.99',
      vatRate: 20,
      withholdMode: WithholdMode.AUTO,
    });

    assert.deepEqual(result, {
      baseAmount: 9999.99,
      vatAmount: 2000,
      grossTotal: 11999.99,
      withholdRate: 0,
      withholdAmount: 0,
      netCollectible: 11999.99,
    });
  });

  it('applies 20% (2/10) withholding in AUTO mode at the exact 12000.00 threshold', () => {
    assert.equal(WITHHOLD_THRESHOLD, 12000);
    assert.equal(DEFAULT_WITHHOLD_RATE, 0.2);

    const result = calculateFreightAndVat({
      freightAmount: 10000,
      vatRate: 20,
    });

    assert.deepEqual(result, {
      baseAmount: 10000,
      vatAmount: 2000,
      grossTotal: 12000,
      withholdRate: 0.2,
      withholdAmount: 400,
      netCollectible: 11600,
    });
  });

  it('applies 20% withholding in APPLY mode even below the threshold', () => {
    const result = calculateFreightAndVat({
      freightAmount: 5000,
      vatRate: 20,
      withholdMode: WithholdMode.APPLY,
    });

    assert.deepEqual(result, {
      baseAmount: 5000,
      vatAmount: 1000,
      grossTotal: 6000,
      withholdRate: 0.2,
      withholdAmount: 200,
      netCollectible: 5800,
    });
  });

  it('skips withholding in NONE mode even above the threshold', () => {
    const result = calculateFreightAndVat({
      freightAmount: 20000,
      vatRate: 20,
      withholdMode: WithholdMode.NONE,
    });

    assert.deepEqual(result, {
      baseAmount: 20000,
      vatAmount: 4000,
      grossTotal: 24000,
      withholdRate: 0,
      withholdAmount: 0,
      netCollectible: 24000,
    });
  });

  it('prefers explicit freightAmount over weightKg and ratePerKg', () => {
    const result = calculateFreightAndVat({
      weightKg: 1000,
      ratePerKg: 5,
      freightAmount: 7500,
      vatRate: 10,
      withholdMode: WithholdMode.NONE,
    });

    assert.equal(result.baseAmount, 7500);
    assert.equal(result.vatAmount, 750);
    assert.equal(result.grossTotal, 8250);
  });

  it('returns zeroes when freight and weight inputs are omitted', () => {
    const result = calculateFreightAndVat({
      vatRate: 20,
    });

    assert.deepEqual(result, {
      baseAmount: 0,
      vatAmount: 0,
      grossTotal: 0,
      withholdRate: 0,
      withholdAmount: 0,
      netCollectible: 0,
    });
  });

  it('accepts Decimal instances as numeric inputs', () => {
    const result = calculateFreightAndVat({
      weightKg: new Decimal('24500'),
      ratePerKg: new Decimal('0.5'),
      vatRate: 20,
      withholdMode: WithholdMode.AUTO,
    });

    assert.equal(result.baseAmount, 12250);
    assert.equal(result.vatAmount, 2450);
    assert.equal(result.grossTotal, 14700);
    assert.equal(result.withholdRate, 0.2);
    assert.equal(result.withholdAmount, 490);
    assert.equal(result.netCollectible, 14210);
  });
});

describe('calculateExpenseNet', () => {
  it('deducts VAT for INVOICED expenses', () => {
    assert.equal(
      calculateExpenseNet({
        docType: ExpenseDocType.INVOICED,
        amount: 1200,
        vatAmount: 200,
      }),
      1000,
    );
  });

  it('returns full amount for UNINVOICED and UNSPECIFIED expenses even when vatAmount is provided', () => {
    assert.equal(
      calculateExpenseNet({
        docType: ExpenseDocType.UNINVOICED,
        amount: 1200,
        vatAmount: 200,
      }),
      1200,
    );

    assert.equal(
      calculateExpenseNet({
        docType: ExpenseDocType.UNSPECIFIED,
        amount: 850.5,
        vatAmount: 141.75,
      }),
      850.5,
    );
  });

  it('clamps negative or oversized vatAmount on INVOICED expenses', () => {
    assert.equal(
      calculateExpenseNet({
        docType: ExpenseDocType.INVOICED,
        amount: 500,
        vatAmount: -50,
      }),
      500,
    );

    assert.equal(
      calculateExpenseNet({
        docType: ExpenseDocType.INVOICED,
        amount: 500,
        vatAmount: 750,
      }),
      0,
    );

    assert.equal(
      calculateExpenseNet({
        docType: ExpenseDocType.INVOICED,
        amount: 500,
        vatAmount: null,
      }),
      500,
    );
  });
});

describe('calculateDriverBalance', () => {
  it('classifies only SALARY_ACCRUAL, TRIP_BONUS, and PER_DIEM as driver earnings', () => {
    assert.equal(isDriverEarningType(DriverLedgerType.SALARY_ACCRUAL), true);
    assert.equal(isDriverEarningType(DriverLedgerType.TRIP_BONUS), true);
    assert.equal(isDriverEarningType(DriverLedgerType.PER_DIEM), true);

    assert.equal(isDriverEarningType(DriverLedgerType.ADVANCE), false);
    assert.equal(isDriverEarningType(DriverLedgerType.SALARY_PAYMENT), false);
    assert.equal(isDriverEarningType(DriverLedgerType.DEDUCTION), false);
  });

  it('computes net driver balance from earnings minus outflows', () => {
    const balance = calculateDriverBalance([
      { type: DriverLedgerType.SALARY_ACCRUAL, amount: 35000 },
      { type: DriverLedgerType.TRIP_BONUS, amount: 4250.5 },
      { type: DriverLedgerType.PER_DIEM, amount: 1750.25 },
      { type: DriverLedgerType.ADVANCE, amount: 5000 },
      { type: DriverLedgerType.SALARY_PAYMENT, amount: 25000 },
      { type: DriverLedgerType.DEDUCTION, amount: 450.75 },
    ]);

    assert.equal(balance, 10550);
  });

  it('returns 0 for empty entries and supports negative balances when outflows exceed earnings', () => {
    assert.equal(calculateDriverBalance([]), 0);
    assert.equal(
      calculateDriverBalance([
        { type: DriverLedgerType.TRIP_BONUS, amount: 1500 },
        { type: DriverLedgerType.ADVANCE, amount: 2000 },
      ]),
      -500,
    );
  });
});

describe('calculateCustomerBalance', () => {
  it('adds invoiced net and completed uninvoiced trips net, then subtracts payments', () => {
    assert.equal(
      calculateCustomerBalance({
        invoicesNet: 48500.5,
        completedUninvoicedTripsNet: 12000.25,
        payments: 30000.75,
      }),
      30500,
    );
  });

  it('handles overpayments as negative balances', () => {
    assert.equal(
      calculateCustomerBalance({
        invoicesNet: 10000,
        completedUninvoicedTripsNet: 0,
        payments: 12500.5,
      }),
      -2500.5,
    );
  });

  it('produces a negative payable (Borçluyuz) balance from supplierExpenses and settles it with outgoingPayments', () => {
    const unpaidSupplierBalance = calculateCustomerBalance({
      invoicesNet: 0,
      completedUninvoicedTripsNet: 0,
      payments: 0,
      supplierExpenses: [18500.45, '6499.55'],
    });
    assert.equal(unpaidSupplierBalance, -25000);

    const partiallyPaidSupplierBalance = calculateCustomerBalance({
      invoicesNet: 0,
      completedUninvoicedTripsNet: 0,
      payments: 0,
      supplierExpenses: [18500.45, '6499.55'],
      outgoingPayments: [10000, new Decimal('5000.25')],
    });
    assert.equal(partiallyPaidSupplierBalance, -9999.75);

    const settledSupplierBalance = calculateCustomerBalance({
      invoicesNet: 0,
      completedUninvoicedTripsNet: 0,
      payments: 0,
      supplierExpenses: [25000],
      outgoingPayments: [25000],
    });
    assert.equal(settledSupplierBalance, 0);
  });

  it('matches calculateCustomerBalanceBreakdown when optional supplier fields are omitted or empty', () => {
    const omitted = calculateCustomerBalanceBreakdown({
      invoicesNet: 48500.5,
      completedUninvoicedTripsNet: 12000.25,
      payments: 30000.75,
    });

    assert.deepEqual(omitted, {
      invoicesNet: 48500.5,
      completedUninvoicedTripsNet: 12000.25,
      paymentsTotal: 30000.75,
      supplierExpensesTotal: 0,
      outgoingPaymentsTotal: 0,
      fuelOffsetsTotal: 0,
      balance: 30500,
    });

    const emptyArrays = calculateCustomerBalanceBreakdown({
      invoicesNet: 48500.5,
      completedUninvoicedTripsNet: 12000.25,
      payments: 30000.75,
      supplierExpenses: [],
      outgoingPayments: [],
      fuelOffsets: [],
    });

    assert.deepEqual(emptyArrays, omitted);
    assert.equal(
      calculateCustomerBalance({
        invoicesNet: 48500.5,
        completedUninvoicedTripsNet: 12000.25,
        payments: 30000.75,
      }),
      omitted.balance,
    );
  });

  it('computes full breakdown across invoices, uninvoiced trips, payments, supplierExpenses, outgoingPayments, and fuelOffsets', () => {
    const input = {
      invoicesNet: '30000.105',
      completedUninvoicedTripsNet: new Decimal('12000.40'),
      payments: 15000,
      supplierExpenses: [18000.25, '4500.25'],
      outgoingPayments: [8000, '2500.50'],
      fuelOffsets: [6000, new Decimal('1500.25')],
    };

    const breakdown = calculateCustomerBalanceBreakdown(input);

    assert.deepEqual(breakdown, {
      invoicesNet: 30000.11,
      completedUninvoicedTripsNet: 12000.4,
      paymentsTotal: 15000,
      supplierExpensesTotal: 22500.5,
      outgoingPaymentsTotal: 10500.5,
      fuelOffsetsTotal: 7500.25,
      balance: 7500.26,
    });
    assert.equal(calculateCustomerBalance(input), breakdown.balance);
  });
});

describe('calculateVehicleEarnings', () => {
  it('subtracts expenses and driver earnings in full mode (default)', () => {
    assert.equal(
      calculateVehicleEarnings({
        completedTripsFreight: 120000,
        otherIncome: 5000,
        invoicedNetExpense: 32000,
        uninvoicedExpense: 4500,
        unspecifiedExpense: 1500,
        driverEarnings: 28000,
      }),
      59000,
    );
  });

  it('excludes driver earnings when mode is trip', () => {
    assert.equal(
      calculateVehicleEarnings({
        completedTripsFreight: 120000,
        otherIncome: 5000,
        invoicedNetExpense: 32000,
        uninvoicedExpense: 4500,
        unspecifiedExpense: 1500,
        driverEarnings: 28000,
        mode: 'trip',
      }),
      87000,
    );
  });

  it('treats omitted optional fields as zero', () => {
    assert.equal(
      calculateVehicleEarnings({
        completedTripsFreight: 15000,
      }),
      15000,
    );
  });
});

describe('calculateSimpleDiff', () => {
  it('calculates total income minus net expenses and driver earnings', () => {
    assert.equal(
      calculateSimpleDiff({
        invoicesBase: 250000,
        uninvoicedCompletedTripsFreight: 45000,
        otherIncome: 5000,
        netExpenses: 110000.45,
        driverEarnings: 65000.55,
      }),
      124999,
    );
  });

  it('handles omitted optional fields and negative results', () => {
    assert.equal(
      calculateSimpleDiff({
        invoicesBase: 10000,
        netExpenses: 12500.25,
      }),
      -2500.25,
    );
  });
});
