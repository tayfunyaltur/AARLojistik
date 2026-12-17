import Decimal from 'decimal.js';
import {
  DriverLedgerType,
  ExpenseDocType,
  type VatRate,
  WithholdMode,
} from './enums';

const MoneyDecimal = Decimal.clone({
  rounding: Decimal.ROUND_HALF_UP,
});

export type NumericInput = number | string | Decimal;

export const WITHHOLD_THRESHOLD = 12000;
export const DEFAULT_WITHHOLD_RATE = 0.2;

const ZERO = new MoneyDecimal(0);
const HUNDRED = new MoneyDecimal(100);
const WITHHOLD_THRESHOLD_DEC = new MoneyDecimal(WITHHOLD_THRESHOLD);
const DEFAULT_WITHHOLD_RATE_DEC = new MoneyDecimal(DEFAULT_WITHHOLD_RATE);

function toDec(value: NumericInput | null | undefined): Decimal {
  if (value === null || value === undefined || value === '') {
    return ZERO;
  }
  return new MoneyDecimal(value);
}

function round2(value: Decimal): Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export interface FreightAndVatInput {
  weightKg?: NumericInput | null;
  ratePerKg?: NumericInput | null;
  freightAmount?: NumericInput | null;
  vatRate: VatRate | NumericInput;
  withholdMode?: WithholdMode;
}

export interface FreightAndVatResult {
  baseAmount: number;
  vatAmount: number;
  grossTotal: number;
  withholdRate: number;
  withholdAmount: number;
  netCollectible: number;
}

export function calculateFreightAndVat(
  input: FreightAndVatInput,
): FreightAndVatResult {
  const hasExplicitFreight =
    input.freightAmount !== undefined &&
    input.freightAmount !== null &&
    input.freightAmount !== '';

  const baseAmount = hasExplicitFreight
    ? round2(toDec(input.freightAmount))
    : input.weightKg != null && input.ratePerKg != null
      ? round2(toDec(input.weightKg).mul(toDec(input.ratePerKg)))
      : ZERO;

  const vatAmount = round2(baseAmount.mul(toDec(input.vatRate)).div(HUNDRED));
  const grossTotal = round2(baseAmount.plus(vatAmount));

  const mode = input.withholdMode ?? WithholdMode.AUTO;
  let withholdRateDec = ZERO;

  if (mode === WithholdMode.AUTO) {
    withholdRateDec = grossTotal.gte(WITHHOLD_THRESHOLD_DEC)
      ? DEFAULT_WITHHOLD_RATE_DEC
      : ZERO;
  } else if (mode === WithholdMode.APPLY) {
    withholdRateDec = DEFAULT_WITHHOLD_RATE_DEC;
  }

  // Turkish freight VAT withholding (2/10 tevkifat) applies to the VAT portion.
  const withholdAmount = round2(vatAmount.mul(withholdRateDec));
  const netCollectible = round2(grossTotal.minus(withholdAmount));

  return {
    baseAmount: baseAmount.toNumber(),
    vatAmount: vatAmount.toNumber(),
    grossTotal: grossTotal.toNumber(),
    withholdRate: withholdRateDec.toNumber(),
    withholdAmount: withholdAmount.toNumber(),
    netCollectible: netCollectible.toNumber(),
  };
}

export interface ExpenseNetInput {
  docType: ExpenseDocType;
  amount: NumericInput;
  vatAmount?: NumericInput | null;
}

export function calculateExpenseNet(input: ExpenseNetInput): number {
  const amount = round2(toDec(input.amount));

  if (input.docType !== ExpenseDocType.INVOICED) {
    return amount.toNumber();
  }

  const nonNegativeVat = Decimal.max(ZERO, toDec(input.vatAmount));
  const deductibleVat = Decimal.min(amount, nonNegativeVat);
  return round2(amount.minus(deductibleVat)).toNumber();
}

export function isDriverEarningType(type: DriverLedgerType): boolean {
  return (
    type === DriverLedgerType.SALARY_ACCRUAL ||
    type === DriverLedgerType.TRIP_BONUS ||
    type === DriverLedgerType.PER_DIEM
  );
}

export interface DriverLedgerEntryInput {
  type: DriverLedgerType;
  amount: NumericInput;
}

export function calculateDriverBalance(
  entries: ReadonlyArray<DriverLedgerEntryInput>,
): number {
  let earnings = ZERO;
  let outflows = ZERO;

  for (const entry of entries) {
    const amount = toDec(entry.amount);
    if (isDriverEarningType(entry.type)) {
      earnings = earnings.plus(amount);
    } else if (
      entry.type === DriverLedgerType.ADVANCE ||
      entry.type === DriverLedgerType.SALARY_PAYMENT ||
      entry.type === DriverLedgerType.DEDUCTION
    ) {
      outflows = outflows.plus(amount);
    }
  }

  return round2(earnings.minus(outflows)).toNumber();
}

function sumNumericInputs(values?: ReadonlyArray<NumericInput>): Decimal {
  if (!values || values.length === 0) {
    return ZERO;
  }
  return values.reduce<Decimal>((acc, value) => acc.plus(toDec(value)), ZERO);
}

export interface CustomerBalanceInput {
  invoicesNet: NumericInput;
  completedUninvoicedTripsNet: NumericInput;
  payments: NumericInput;
  supplierExpenses?: ReadonlyArray<NumericInput>;
  outgoingPayments?: ReadonlyArray<NumericInput>;
  fuelOffsets?: ReadonlyArray<NumericInput>;
}

export interface CustomerBalanceBreakdown {
  invoicesNet: number;
  completedUninvoicedTripsNet: number;
  paymentsTotal: number;
  outgoingPaymentsTotal: number;
  supplierExpensesTotal: number;
  fuelOffsetsTotal: number;
  balance: number;
  remainingReceivable: number;
  remainingPayable: number;
}

export function calculateCustomerBalanceBreakdown(
  input: CustomerBalanceInput,
): CustomerBalanceBreakdown {
  const invoicesNet = round2(toDec(input.invoicesNet));
  const completedUninvoicedTripsNet = round2(
    toDec(input.completedUninvoicedTripsNet),
  );
  const paymentsTotal = round2(toDec(input.payments));
  const outgoingPaymentsTotal = round2(
    sumNumericInputs(input.outgoingPayments),
  );
  const supplierExpensesTotal = round2(
    sumNumericInputs(input.supplierExpenses),
  );
  const fuelOffsetsTotal = round2(sumNumericInputs(input.fuelOffsets));

  const balance = round2(
    invoicesNet
      .plus(completedUninvoicedTripsNet)
      .plus(outgoingPaymentsTotal)
      .minus(paymentsTotal)
      .minus(supplierExpensesTotal)
      .minus(fuelOffsetsTotal),
  );

  const remainingReceivable = Decimal.max(ZERO, balance);
  const remainingPayable = Decimal.max(ZERO, balance.negated());

  return {
    invoicesNet: invoicesNet.toNumber(),
    completedUninvoicedTripsNet: completedUninvoicedTripsNet.toNumber(),
    paymentsTotal: paymentsTotal.toNumber(),
    outgoingPaymentsTotal: outgoingPaymentsTotal.toNumber(),
    supplierExpensesTotal: supplierExpensesTotal.toNumber(),
    fuelOffsetsTotal: fuelOffsetsTotal.toNumber(),
    balance: balance.toNumber(),
    remainingReceivable: remainingReceivable.toNumber(),
    remainingPayable: remainingPayable.toNumber(),
  };
}

export function calculateCustomerBalance(input: CustomerBalanceInput): number {
  return calculateCustomerBalanceBreakdown(input).balance;
}

export type VehicleEarningsMode = 'full' | 'trip';

export interface VehicleEarningsInput {
  completedTripsFreight: NumericInput;
  otherIncome?: NumericInput | null;
  invoicedNetExpense?: NumericInput | null;
  uninvoicedExpense?: NumericInput | null;
  unspecifiedExpense?: NumericInput | null;
  driverEarnings?: NumericInput | null;
  mode?: VehicleEarningsMode;
}

export function calculateVehicleEarnings(input: VehicleEarningsInput): number {
  const revenue = toDec(input.completedTripsFreight).plus(
    toDec(input.otherIncome),
  );
  const expenses = toDec(input.invoicedNetExpense)
    .plus(toDec(input.uninvoicedExpense))
    .plus(toDec(input.unspecifiedExpense));
  const driverCost =
    input.mode === 'trip' ? ZERO : toDec(input.driverEarnings);

  return round2(revenue.minus(expenses).minus(driverCost)).toNumber();
}

export interface SimpleDiffInput {
  invoicesBase: NumericInput;
  uninvoicedCompletedTripsFreight?: NumericInput | null;
  otherIncome?: NumericInput | null;
  netExpenses?: NumericInput | null;
  driverEarnings?: NumericInput | null;
}

export function calculateSimpleDiff(input: SimpleDiffInput): number {
  const income = toDec(input.invoicesBase)
    .plus(toDec(input.uninvoicedCompletedTripsFreight))
    .plus(toDec(input.otherIncome));
  const costs = toDec(input.netExpenses).plus(toDec(input.driverEarnings));

  return round2(income.minus(costs)).toNumber();
}
