import Decimal from 'decimal.js';
import {
  DEFAULT_WITHHOLD_RATE,
  WITHHOLD_THRESHOLD,
  calculateCustomerBalance,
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
    expect(halfUpBase.baseAmount).toBe(100.01);
    expect(halfUpBase.grossTotal).toBe(100.01);
    expect(halfUpBase.netCollectible).toBe(100.01);

    const belowHalf = calculateFreightAndVat({
      freightAmount: '100.004',
      vatRate: 0,
      withholdMode: WithholdMode.NONE,
    });
    expect(belowHalf.baseAmount).toBe(100);

    const computedFromWeight = calculateFreightAndVat({
      weightKg: 3,
      ratePerKg: '33.335',
      vatRate: 20,
      withholdMode: WithholdMode.APPLY,
    });
    expect(computedFromWeight.baseAmount).toBe(100.01);
    expect(computedFromWeight.vatAmount).toBe(20);
    expect(computedFromWeight.grossTotal).toBe(120.01);
    expect(computedFromWeight.withholdAmount).toBe(4);
    expect(computedFromWeight.netCollectible).toBe(116.01);
  });

  it('does not apply withholding in AUTO mode when gross total is 11999.99', () => {
    const result = calculateFreightAndVat({
      freightAmount: '9999.99',
      vatRate: 20,
      withholdMode: WithholdMode.AUTO,
    });

    expect(result).toEqual({
      baseAmount: 9999.99,
      vatAmount: 2000,
      grossTotal: 11999.99,
      withholdRate: 0,
      withholdAmount: 0,
      netCollectible: 11999.99,
    });
  });

  it('applies 20% (2/10) withholding in AUTO mode at the exact 12000.00 threshold', () => {
    expect(WITHHOLD_THRESHOLD).toBe(12000);
    expect(DEFAULT_WITHHOLD_RATE).toBe(0.2);

    const result = calculateFreightAndVat({
      freightAmount: 10000,
      vatRate: 20,
    });

    expect(result).toEqual({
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

    expect(result).toEqual({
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

    expect(result).toEqual({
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

    expect(result.baseAmount).toBe(7500);
    expect(result.vatAmount).toBe(750);
    expect(result.grossTotal).toBe(8250);
  });

  it('returns zeroes when freight and weight inputs are omitted', () => {
    const result = calculateFreightAndVat({
      vatRate: 20,
    });

    expect(result).toEqual({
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

    expect(result.baseAmount).toBe(12250);
    expect(result.vatAmount).toBe(2450);
    expect(result.grossTotal).toBe(14700);
    expect(result.withholdRate).toBe(0.2);
    expect(result.withholdAmount).toBe(490);
    expect(result.netCollectible).toBe(14210);
  });
});

describe('calculateExpenseNet', () => {
  it('deducts VAT for INVOICED expenses', () => {
    expect(
      calculateExpenseNet({
        docType: ExpenseDocType.INVOICED,
        amount: 1200,
        vatAmount: 200,
      }),
    ).toBe(1000);
  });

  it('returns full amount for UNINVOICED and UNSPECIFIED expenses even when vatAmount is provided', () => {
    expect(
      calculateExpenseNet({
        docType: ExpenseDocType.UNINVOICED,
        amount: 1200,
        vatAmount: 200,
      }),
    ).toBe(1200);

    expect(
      calculateExpenseNet({
        docType: ExpenseDocType.UNSPECIFIED,
        amount: 850.5,
        vatAmount: 141.75,
      }),
    ).toBe(850.5);
  });

  it('clamps negative or oversized vatAmount on INVOICED expenses', () => {
    expect(
      calculateExpenseNet({
        docType: ExpenseDocType.INVOICED,
        amount: 500,
        vatAmount: -50,
      }),
    ).toBe(500);

    expect(
      calculateExpenseNet({
        docType: ExpenseDocType.INVOICED,
        amount: 500,
        vatAmount: 750,
      }),
    ).toBe(0);

    expect(
      calculateExpenseNet({
        docType: ExpenseDocType.INVOICED,
        amount: 500,
        vatAmount: null,
      }),
    ).toBe(500);
  });
});

describe('calculateDriverBalance', () => {
  it('classifies only SALARY_ACCRUAL, TRIP_BONUS, and PER_DIEM as driver earnings', () => {
    expect(isDriverEarningType(DriverLedgerType.SALARY_ACCRUAL)).toBe(true);
    expect(isDriverEarningType(DriverLedgerType.TRIP_BONUS)).toBe(true);
    expect(isDriverEarningType(DriverLedgerType.PER_DIEM)).toBe(true);

    expect(isDriverEarningType(DriverLedgerType.ADVANCE)).toBe(false);
    expect(isDriverEarningType(DriverLedgerType.SALARY_PAYMENT)).toBe(false);
    expect(isDriverEarningType(DriverLedgerType.DEDUCTION)).toBe(false);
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

    expect(balance).toBe(10550);
  });

  it('returns 0 for empty entries and supports negative balances when outflows exceed earnings', () => {
    expect(calculateDriverBalance([])).toBe(0);
    expect(
      calculateDriverBalance([
        { type: DriverLedgerType.TRIP_BONUS, amount: 1500 },
        { type: DriverLedgerType.ADVANCE, amount: 2000 },
      ]),
    ).toBe(-500);
  });
});

describe('calculateCustomerBalance', () => {
  it('adds invoiced net and completed uninvoiced trips net, then subtracts payments', () => {
    expect(
      calculateCustomerBalance({
        invoicesNet: 48500.5,
        completedUninvoicedTripsNet: 12000.25,
        payments: 30000.75,
      }),
    ).toBe(30500);
  });

  it('handles overpayments as negative balances', () => {
    expect(
      calculateCustomerBalance({
        invoicesNet: 10000,
        completedUninvoicedTripsNet: 0,
        payments: 12500.5,
      }),
    ).toBe(-2500.5);
  });
});

describe('calculateVehicleEarnings', () => {
  it('subtracts expenses and driver earnings in full mode (default)', () => {
    expect(
      calculateVehicleEarnings({
        completedTripsFreight: 120000,
        otherIncome: 5000,
        invoicedNetExpense: 32000,
        uninvoicedExpense: 4500,
        unspecifiedExpense: 1500,
        driverEarnings: 28000,
      }),
    ).toBe(59000);
  });

  it('excludes driver earnings when mode is trip', () => {
    expect(
      calculateVehicleEarnings({
        completedTripsFreight: 120000,
        otherIncome: 5000,
        invoicedNetExpense: 32000,
        uninvoicedExpense: 4500,
        unspecifiedExpense: 1500,
        driverEarnings: 28000,
        mode: 'trip',
      }),
    ).toBe(87000);
  });

  it('treats omitted optional fields as zero', () => {
    expect(
      calculateVehicleEarnings({
        completedTripsFreight: 15000,
      }),
    ).toBe(15000);
  });
});

describe('calculateSimpleDiff', () => {
  it('calculates total income minus net expenses and driver earnings', () => {
    expect(
      calculateSimpleDiff({
        invoicesBase: 250000,
        uninvoicedCompletedTripsFreight: 45000,
        otherIncome: 5000,
        netExpenses: 110000.45,
        driverEarnings: 65000.55,
      }),
    ).toBe(124999);
  });

  it('handles omitted optional fields and negative results', () => {
    expect(
      calculateSimpleDiff({
        invoicesBase: 10000,
        netExpenses: 12500.25,
      }),
    ).toBe(-2500.25);
  });
});
