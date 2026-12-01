import { BadRequestException, Injectable } from '@nestjs/common';
import {
  ExpenseType,
  PaymentStatusLabel,
  Prisma,
  TripStatus,
} from '@aar/database';
import {
  WithholdMode,
  calculateCustomerBalance,
  calculateDriverBalance,
  calculateExpenseNet,
  calculateFreightAndVat,
  calculateSimpleDiff,
  isDriverEarningType,
} from '@aar/shared-domain';
import { PrismaService } from '../../prisma/prisma.service';
import {
  SalaryCronService,
  type AutoSalaryAccrualResult,
  type UpcomingSalaryReminder,
} from '../driver-ledger/salary-cron.service';

export interface DashboardSummaryQuery {
  dateFrom?: string;
  dateTo?: string;
  year?: number;
  month?: number;
}

export interface DashboardRecentTrip {
  id: string;
  tripNo: string;
  tripDate: string;
  customerName: string;
  origin: string;
  destination: string;
  plateSnapshot: string | null;
  driverNameSnapshot: string | null;
  freightAmount: number;
  status: TripStatus;
}

export interface DashboardUnpaidInvoice {
  id: string;
  invoiceNo: string;
  invoiceDate: string;
  dueDate: string | null;
  customerId: string;
  customerName: string;
  netCollectible: number;
  remainingAmount: number;
  paymentStatus: PaymentStatusLabel;
}

export interface DashboardMonthlyPoint {
  period: string;
  revenue: number;
  expenses: number;
  netProfit: number;
  tripCount: number;
}

export interface DashboardSummaryResponse {
  totalTripsCount: number;
  activeTripsCount: number;
  completedTripsCount: number;
  uninvoicedTripsCount: number;
  completedTripsFreight: number;
  totalRevenue: number;
  totalExpenses: number;
  netExpenses: number;
  driverEarnings: number;
  simpleDiff: number;
  netProfit: number;
  totalReceivables: number;
  pendingReceivables: number;
  driverPayables: number;
  unpaidInvoicesCount: number;
  overdueInvoicesCount: number;
  activeVehiclesCount: number;
  activeDriversCount: number;
  activeCustomersCount: number;
  upcomingSalaryReminders: UpcomingSalaryReminder[];
  autoSalaryAccrual: AutoSalaryAccrualResult;
  monthlyTrend: DashboardMonthlyPoint[];
  recentTrips: DashboardRecentTrip[];
  unpaidInvoices: DashboardUnpaidInvoice[];
}

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

interface ResolvedDateWindow {
  tripRange: Prisma.DateTimeFilter;
  dateRange: Prisma.DateTimeFilter;
}

const ISTANBUL_TIME_ZONE = 'Europe/Istanbul';
const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const OVERDUE_THRESHOLD_DAYS = 30;
const TREND_MONTHS_COUNT = 6;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function toWithholdMode(raw: string | null | undefined): WithholdMode {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === WithholdMode.AUTO) {
    return WithholdMode.AUTO;
  }
  if (normalized === WithholdMode.APPLY) {
    return WithholdMode.APPLY;
  }
  return WithholdMode.NONE;
}

function getIstanbulToday(): CalendarDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ISTANBUL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  let year = 0;
  let month = 0;
  let day = 0;

  for (const part of parts) {
    if (part.type === 'year') {
      year = Number(part.value);
    } else if (part.type === 'month') {
      month = Number(part.value);
    } else if (part.type === 'day') {
      day = Number(part.value);
    }
  }

  return { year, month, day };
}

function parseCalendarDate(value: string): CalendarDate {
  const trimmed = value.trim();
  const match = DATE_ONLY_REGEX.exec(trimmed);
  if (match && match[1] && match[2] && match[3]) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() + 1 !== month ||
      check.getUTCDate() !== day
    ) {
      throw new BadRequestException('Geçerli bir tarih giriniz.');
    }
    return { year, month, day };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException('Geçerli bir tarih giriniz.');
  }

  return {
    year: parsed.getUTCFullYear(),
    month: parsed.getUTCMonth() + 1,
    day: parsed.getUTCDate(),
  };
}

function formatCalendarDate(date: CalendarDate): string {
  return `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

function formatPeriodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function getIstanbulPeriodKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ISTANBUL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);

  let year = 0;
  let month = 0;
  for (const part of parts) {
    if (part.type === 'year') {
      year = Number(part.value);
    } else if (part.type === 'month') {
      month = Number(part.value);
    }
  }
  return formatPeriodKey(year, month);
}

function getUtcPeriodKey(date: Date): string {
  return formatPeriodKey(date.getUTCFullYear(), date.getUTCMonth() + 1);
}

function toUtcDateOnly(date: CalendarDate): Date {
  return new Date(Date.UTC(date.year, date.month - 1, date.day));
}

function toIstanbulStart(date: CalendarDate): Date {
  return new Date(`${formatCalendarDate(date)}T00:00:00.000+03:00`);
}

function toIstanbulEnd(date: CalendarDate): Date {
  return new Date(`${formatCalendarDate(date)}T23:59:59.999+03:00`);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function resolveDateWindow(
  query?: DashboardSummaryQuery,
): ResolvedDateWindow | null {
  if (!query) {
    return null;
  }

  if (query.dateFrom || query.dateTo) {
    const start = query.dateFrom ? parseCalendarDate(query.dateFrom) : null;
    const end = query.dateTo ? parseCalendarDate(query.dateTo) : null;

    if (
      start &&
      end &&
      toUtcDateOnly(start).getTime() > toUtcDateOnly(end).getTime()
    ) {
      throw new BadRequestException(
        'Başlangıç tarihi bitiş tarihinden sonra olamaz.',
      );
    }

    return {
      tripRange: {
        ...(start ? { gte: toIstanbulStart(start) } : {}),
        ...(end ? { lte: toIstanbulEnd(end) } : {}),
      },
      dateRange: {
        ...(start ? { gte: toUtcDateOnly(start) } : {}),
        ...(end ? { lte: toUtcDateOnly(end) } : {}),
      },
    };
  }

  if (query.year !== undefined) {
    const year = Number(query.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('Geçerli bir yıl giriniz.');
    }

    if (query.month !== undefined) {
      const month = Number(query.month);
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        throw new BadRequestException('Ay değeri 1 ile 12 arasında olmalıdır.');
      }
      const start: CalendarDate = { year, month, day: 1 };
      const end: CalendarDate = { year, month, day: daysInMonth(year, month) };
      return {
        tripRange: { gte: toIstanbulStart(start), lte: toIstanbulEnd(end) },
        dateRange: { gte: toUtcDateOnly(start), lte: toUtcDateOnly(end) },
      };
    }

    const start: CalendarDate = { year, month: 1, day: 1 };
    const end: CalendarDate = { year, month: 12, day: 31 };
    return {
      tripRange: { gte: toIstanbulStart(start), lte: toIstanbulEnd(end) },
      dateRange: { gte: toUtcDateOnly(start), lte: toUtcDateOnly(end) },
    };
  }

  return null;
}

function buildTrendMonths(today: CalendarDate): string[] {
  const months: string[] = [];
  const totalBase = today.year * 12 + (today.month - 1);
  for (let i = TREND_MONTHS_COUNT - 1; i >= 0; i -= 1) {
    const idx = totalBase - i;
    const year = Math.floor(idx / 12);
    const month = (idx % 12) + 1;
    months.push(formatPeriodKey(year, month));
  }
  return months;
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salaryCronService: SalaryCronService,
  ) {}

  async getSummary(
    query?: DashboardSummaryQuery,
  ): Promise<DashboardSummaryResponse> {
    const autoSalaryAccrual =
      await this.salaryCronService.runAutoSalaryAccrual();
    const upcomingSalaryReminders =
      await this.salaryCronService.getUpcomingSalaryReminders();

    const window = resolveDateWindow(query);
    const today = getIstanbulToday();
    const trendMonths = buildTrendMonths(today);
    const firstTrendPeriod = trendMonths[0] ?? formatPeriodKey(today.year, today.month);
    const [trendStartYear, trendStartMonth] = firstTrendPeriod
      .split('-')
      .map(Number);
    const trendStartCal: CalendarDate = {
      year: trendStartYear ?? today.year,
      month: trendStartMonth ?? today.month,
      day: 1,
    };
    const trendEndCal: CalendarDate = {
      year: today.year,
      month: today.month,
      day: daysInMonth(today.year, today.month),
    };

    const tripWhere: Prisma.TripWhereInput = window
      ? { tripDate: window.tripRange }
      : {};
    const invoiceWhere: Prisma.InvoiceWhereInput = window
      ? { invoiceDate: window.dateRange }
      : {};
    const expenseWhere: Prisma.ExpenseWhereInput = window
      ? { expenseDate: window.dateRange }
      : {};
    const driverLedgerWhere: Prisma.DriverLedgerWhereInput = window
      ? { entryDate: window.dateRange }
      : {};

    const [
      activeTripsCount,
      scopedTrips,
      scopedInvoices,
      scopedExpenses,
      scopedDriverLedgers,
      allInvoicesForReceivables,
      allUninvoicedCompletedTrips,
      allCustomerPayments,
      allDriverLedgers,
      unpaidInvoicesRaw,
      activeVehiclesCount,
      activeDriversCount,
      activeCustomersCount,
      recentTripsRaw,
      trendInvoices,
      trendUninvoicedTrips,
      trendTripsForCount,
      trendExpenses,
      trendDriverLedgers,
    ] = await Promise.all([
      this.prisma.trip.count({
        where: {
          status: { in: [TripStatus.WAITING, TripStatus.ON_ROAD] },
        },
      }),
      this.prisma.trip.findMany({
        where: tripWhere,
        select: {
          id: true,
          status: true,
          freightAmount: true,
          invoice: { select: { id: true } },
        },
      }),
      this.prisma.invoice.findMany({
        where: invoiceWhere,
        select: {
          baseAmount: true,
        },
      }),
      this.prisma.expense.findMany({
        where: expenseWhere,
        select: {
          type: true,
          docType: true,
          amount: true,
          vatAmount: true,
        },
      }),
      this.prisma.driverLedger.findMany({
        where: driverLedgerWhere,
        select: {
          type: true,
          amount: true,
        },
      }),
      this.prisma.invoice.findMany({
        where: {
          paymentStatusLabel: { not: PaymentStatusLabel.PAID },
        },
        select: {
          customerId: true,
          baseAmount: true,
          vatRate: true,
          withholdMode: true,
        },
      }),
      this.prisma.trip.findMany({
        where: {
          status: TripStatus.COMPLETED,
          invoice: null,
        },
        select: {
          customerId: true,
          freightAmount: true,
          vatRate: true,
          withholdMode: true,
        },
      }),
      this.prisma.customerPayment.findMany({
        select: {
          customerId: true,
          amount: true,
        },
      }),
      this.prisma.driverLedger.findMany({
        select: {
          driverId: true,
          type: true,
          amount: true,
        },
      }),
      this.prisma.invoice.findMany({
        where: {
          paymentStatusLabel: { not: PaymentStatusLabel.PAID },
        },
        include: {
          customer: {
            select: { id: true, name: true },
          },
        },
        orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.vehicle.count(),
      this.prisma.driver.count({
        where: { endDate: null },
      }),
      this.prisma.customer.count(),
      this.prisma.trip.findMany({
        include: {
          customer: { select: { name: true } },
        },
        orderBy: [{ tripDate: 'desc' }, { createdAt: 'desc' }],
        take: 10,
      }),
      this.prisma.invoice.findMany({
        where: {
          invoiceDate: {
            gte: toUtcDateOnly(trendStartCal),
            lte: toUtcDateOnly(trendEndCal),
          },
        },
        select: {
          invoiceDate: true,
          baseAmount: true,
        },
      }),
      this.prisma.trip.findMany({
        where: {
          status: TripStatus.COMPLETED,
          invoice: null,
          tripDate: {
            gte: toIstanbulStart(trendStartCal),
            lte: toIstanbulEnd(trendEndCal),
          },
        },
        select: {
          tripDate: true,
          freightAmount: true,
        },
      }),
      this.prisma.trip.findMany({
        where: {
          tripDate: {
            gte: toIstanbulStart(trendStartCal),
            lte: toIstanbulEnd(trendEndCal),
          },
        },
        select: {
          tripDate: true,
        },
      }),
      this.prisma.expense.findMany({
        where: {
          expenseDate: {
            gte: toUtcDateOnly(trendStartCal),
            lte: toUtcDateOnly(trendEndCal),
          },
        },
        select: {
          expenseDate: true,
          type: true,
          docType: true,
          amount: true,
          vatAmount: true,
        },
      }),
      this.prisma.driverLedger.findMany({
        where: {
          entryDate: {
            gte: toUtcDateOnly(trendStartCal),
            lte: toUtcDateOnly(trendEndCal),
          },
        },
        select: {
          entryDate: true,
          type: true,
          amount: true,
        },
      }),
    ]);

    let completedTripsCount = 0;
    let uninvoicedTripsCount = 0;
    let completedTripsFreight = 0;
    let uninvoicedCompletedTripsFreight = 0;

    for (const trip of scopedTrips) {
      if (trip.status === TripStatus.COMPLETED) {
        completedTripsCount += 1;
        const freight = Number(trip.freightAmount);
        completedTripsFreight += freight;
        if (!trip.invoice) {
          uninvoicedTripsCount += 1;
          uninvoicedCompletedTripsFreight += freight;
        }
      }
    }

    let invoicesBase = 0;
    for (const inv of scopedInvoices) {
      invoicesBase += Number(inv.baseAmount);
    }

    let otherIncome = 0;
    let netExpenses = 0;
    for (const exp of scopedExpenses) {
      if (exp.type === ExpenseType.INCOME) {
        otherIncome += Number(exp.amount);
      } else {
        netExpenses += calculateExpenseNet({
          docType: exp.docType,
          amount: Number(exp.amount),
          vatAmount: Number(exp.vatAmount),
        });
      }
    }

    let driverEarnings = 0;
    for (const entry of scopedDriverLedgers) {
      if (isDriverEarningType(entry.type)) {
        driverEarnings += Number(entry.amount);
      }
    }

    const totalRevenue = round2(
      invoicesBase + uninvoicedCompletedTripsFreight + otherIncome,
    );
    const totalExpenses = round2(netExpenses + driverEarnings);
    const simpleDiff = calculateSimpleDiff({
      invoicesBase: round2(invoicesBase),
      uninvoicedCompletedTripsFreight: round2(uninvoicedCompletedTripsFreight),
      otherIncome: round2(otherIncome),
      netExpenses: round2(netExpenses),
      driverEarnings: round2(driverEarnings),
    });

    const customerTotals = new Map<
      string,
      { invoicesNet: number; tripsNet: number; payments: number }
    >();
    const ensureCustomer = (customerId: string) => {
      let bucket = customerTotals.get(customerId);
      if (!bucket) {
        bucket = { invoicesNet: 0, tripsNet: 0, payments: 0 };
        customerTotals.set(customerId, bucket);
      }
      return bucket;
    };

    for (const inv of allInvoicesForReceivables) {
      const calc = calculateFreightAndVat({
        freightAmount: Number(inv.baseAmount),
        vatRate: inv.vatRate,
        withholdMode: toWithholdMode(inv.withholdMode),
      });
      ensureCustomer(inv.customerId).invoicesNet += calc.netCollectible;
    }

    for (const trip of allUninvoicedCompletedTrips) {
      const calc = calculateFreightAndVat({
        freightAmount: Number(trip.freightAmount),
        vatRate: trip.vatRate,
        withholdMode: toWithholdMode(trip.withholdMode),
      });
      ensureCustomer(trip.customerId).tripsNet += calc.netCollectible;
    }

    for (const payment of allCustomerPayments) {
      ensureCustomer(payment.customerId).payments += Number(payment.amount);
    }

    let totalReceivables = 0;
    for (const bucket of customerTotals.values()) {
      const balance = calculateCustomerBalance({
        invoicesNet: bucket.invoicesNet,
        completedUninvoicedTripsNet: bucket.tripsNet,
        payments: bucket.payments,
      });
      if (balance > 0) {
        totalReceivables += balance;
      }
    }
    totalReceivables = round2(totalReceivables);

    const driverLedgerGroups = new Map<
      string,
      Array<{ type: (typeof allDriverLedgers)[number]['type']; amount: number }>
    >();
    for (const entry of allDriverLedgers) {
      let entries = driverLedgerGroups.get(entry.driverId);
      if (!entries) {
        entries = [];
        driverLedgerGroups.set(entry.driverId, entries);
      }
      entries.push({ type: entry.type, amount: Number(entry.amount) });
    }

    let driverPayables = 0;
    for (const entries of driverLedgerGroups.values()) {
      const balance = calculateDriverBalance(entries);
      if (balance > 0) {
        driverPayables += balance;
      }
    }
    driverPayables = round2(driverPayables);

    const todayUtcMs = toUtcDateOnly(today).getTime();
    let overdueInvoicesCount = 0;
    const unpaidInvoices: DashboardUnpaidInvoice[] = [];

    for (const inv of unpaidInvoicesRaw) {
      const calc = calculateFreightAndVat({
        freightAmount: Number(inv.baseAmount),
        vatRate: inv.vatRate,
        withholdMode: toWithholdMode(inv.withholdMode),
      });
      const ageDays = Math.floor(
        (todayUtcMs - inv.invoiceDate.getTime()) / 86_400_000,
      );
      if (ageDays > OVERDUE_THRESHOLD_DAYS) {
        overdueInvoicesCount += 1;
      }

      if (unpaidInvoices.length < 10) {
        unpaidInvoices.push({
          id: inv.id,
          invoiceNo: inv.invoiceNo,
          invoiceDate: inv.invoiceDate.toISOString().slice(0, 10),
          dueDate: null,
          customerId: inv.customerId,
          customerName: inv.customer.name,
          netCollectible: calc.netCollectible,
          remainingAmount: calc.netCollectible,
          paymentStatus: inv.paymentStatusLabel,
        });
      }
    }

    const recentTrips: DashboardRecentTrip[] = recentTripsRaw.map((trip) => ({
      id: trip.id,
      tripNo: trip.tripNo,
      tripDate: trip.tripDate.toISOString(),
      customerName: trip.customer.name,
      origin: trip.fromLocation,
      destination: trip.toLocation,
      plateSnapshot: trip.plateSnapshot,
      driverNameSnapshot: trip.driverNameSnapshot,
      freightAmount: round2(Number(trip.freightAmount)),
      status: trip.status,
    }));

    const trendMap = new Map<
      string,
      {
        invoicesBase: number;
        uninvoicedFreight: number;
        otherIncome: number;
        netExpenses: number;
        driverEarnings: number;
        tripCount: number;
      }
    >();
    for (const period of trendMonths) {
      trendMap.set(period, {
        invoicesBase: 0,
        uninvoicedFreight: 0,
        otherIncome: 0,
        netExpenses: 0,
        driverEarnings: 0,
        tripCount: 0,
      });
    }

    for (const inv of trendInvoices) {
      const bucket = trendMap.get(getUtcPeriodKey(inv.invoiceDate));
      if (bucket) {
        bucket.invoicesBase += Number(inv.baseAmount);
      }
    }

    for (const trip of trendUninvoicedTrips) {
      const bucket = trendMap.get(getIstanbulPeriodKey(trip.tripDate));
      if (bucket) {
        bucket.uninvoicedFreight += Number(trip.freightAmount);
      }
    }

    for (const trip of trendTripsForCount) {
      const bucket = trendMap.get(getIstanbulPeriodKey(trip.tripDate));
      if (bucket) {
        bucket.tripCount += 1;
      }
    }

    for (const exp of trendExpenses) {
      const bucket = trendMap.get(getUtcPeriodKey(exp.expenseDate));
      if (!bucket) {
        continue;
      }
      if (exp.type === ExpenseType.INCOME) {
        bucket.otherIncome += Number(exp.amount);
      } else {
        bucket.netExpenses += calculateExpenseNet({
          docType: exp.docType,
          amount: Number(exp.amount),
          vatAmount: Number(exp.vatAmount),
        });
      }
    }

    for (const entry of trendDriverLedgers) {
      if (!isDriverEarningType(entry.type)) {
        continue;
      }
      const bucket = trendMap.get(getUtcPeriodKey(entry.entryDate));
      if (bucket) {
        bucket.driverEarnings += Number(entry.amount);
      }
    }

    const monthlyTrend: DashboardMonthlyPoint[] = trendMonths.map((period) => {
      const bucket = trendMap.get(period)!;
      const revenue = round2(
        bucket.invoicesBase + bucket.uninvoicedFreight + bucket.otherIncome,
      );
      const expenses = round2(bucket.netExpenses + bucket.driverEarnings);
      const netProfit = calculateSimpleDiff({
        invoicesBase: round2(bucket.invoicesBase),
        uninvoicedCompletedTripsFreight: round2(bucket.uninvoicedFreight),
        otherIncome: round2(bucket.otherIncome),
        netExpenses: round2(bucket.netExpenses),
        driverEarnings: round2(bucket.driverEarnings),
      });
      return {
        period,
        revenue,
        expenses,
        netProfit,
        tripCount: bucket.tripCount,
      };
    });

    return {
      totalTripsCount: scopedTrips.length,
      activeTripsCount,
      completedTripsCount,
      uninvoicedTripsCount,
      completedTripsFreight: round2(completedTripsFreight),
      totalRevenue,
      totalExpenses,
      netExpenses: round2(netExpenses),
      driverEarnings: round2(driverEarnings),
      simpleDiff,
      netProfit: simpleDiff,
      totalReceivables,
      pendingReceivables: totalReceivables,
      driverPayables,
      unpaidInvoicesCount: unpaidInvoicesRaw.length,
      overdueInvoicesCount,
      activeVehiclesCount,
      activeDriversCount,
      activeCustomersCount,
      upcomingSalaryReminders,
      autoSalaryAccrual,
      monthlyTrend,
      recentTrips,
      unpaidInvoices,
    };
  }
}
