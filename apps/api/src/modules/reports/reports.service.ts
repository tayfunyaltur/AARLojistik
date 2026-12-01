import { BadRequestException, Injectable } from '@nestjs/common';
import {
  DriverLedgerType,
  ExpenseCategory,
  ExpenseDocType,
  ExpenseType,
  Prisma,
  TripStatus,
} from '@aar/database';
import {
  ReportPeriodMode,
  WithholdMode,
  calculateCustomerBalance,
  calculateDriverBalance,
  calculateExpenseNet,
  calculateFreightAndVat,
  calculateSimpleDiff,
  calculateVehicleEarnings,
  isDriverEarningType,
  plateKey,
  type ReportFilterDto,
  type VehicleEarningsMode,
  type VehicleReportFilterDto,
} from '@aar/shared-domain';
import { PrismaService } from '../../prisma/prisma.service';

export type VehicleReportMode =
  | 'month'
  | 'year'
  | 'day'
  | 'week'
  | 'range'
  | 'trip';

export interface VehicleEarningsFilterInput
  extends Partial<Omit<VehicleReportFilterDto, 'month'>> {
  plate?: string;
  mode?: VehicleReportMode;
  month?: number | string;
  date?: string;
  day?: string;
  startDate?: string;
  endDate?: string;
  tripId?: string;
  tripNo?: string;
}

export interface GeneralReportFilterInput
  extends Partial<Omit<ReportFilterDto, 'month'>> {
  mode?: Exclude<VehicleReportMode, 'trip'>;
  month?: number | string;
  date?: string;
  day?: string;
  startDate?: string;
  endDate?: string;
}

export interface VehicleEarningsRow {
  vehicleId: string;
  plate: string;
  driverName: string | null;
  tripCount: number;
  completedTripsFreight: number;
  otherIncome: number;
  invoicedNetExpense: number;
  uninvoicedExpense: number;
  unspecifiedExpense: number;
  rawUnspecifiedExpense: number;
  totalExpenses: number;
  driverEarnings: number;
  netEarnings: number;
}

export interface VehicleEarningsSummary {
  vehicleCount: number;
  tripCount: number;
  completedTripsFreight: number;
  otherIncome: number;
  invoicedNetExpense: number;
  uninvoicedExpense: number;
  unspecifiedExpense: number;
  rawUnspecifiedExpense: number;
  totalExpenses: number;
  driverEarnings: number;
  netEarnings: number;
}

export interface VehicleEarningsReport {
  mode: VehicleReportMode;
  plate: string | null;
  periodStart: string;
  periodEnd: string;
  earningsMode: VehicleEarningsMode;
  items: VehicleEarningsRow[];
  summary: VehicleEarningsSummary;
}

export interface ExpenseCategoryBreakdown {
  category: ExpenseCategory;
  amount: number;
  netAmount: number;
  vatAmount: number;
  count: number;
}

export interface MonthlyReportPoint {
  period: string;
  income: number;
  expenses: number;
  driverEarnings: number;
  simpleDiff: number;
}

export interface GeneralReport {
  periodStart: string;
  periodEnd: string;
  invoicesBase: number;
  invoicesVat: number;
  invoicesWithhold: number;
  invoicesNet: number;
  uninvoicedCompletedTripsFreight: number;
  otherIncome: number;
  totalIncome: number;
  invoicedNetExpenses: number;
  uninvoicedExpenses: number;
  unspecifiedExpenses: number;
  totalNetExpenses: number;
  driverEarnings: number;
  driverPayments: number;
  driverBalance: number;
  simpleDiff: number;
  customerPayments: number;
  customerReceivables: number;
  tripCount: number;
  completedTripCount: number;
  expensesByCategory: ExpenseCategoryBreakdown[];
  monthlySeries: MonthlyReportPoint[];
}

export type ReportExportKind = 'vehicle-earnings' | 'general';
export type ReportExportFormat = 'csv' | 'json';

export interface ReportExportPayload {
  content: string;
  fileName: string;
  contentType: string;
}

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

interface ResolvedPeriod {
  start: CalendarDate;
  end: CalendarDate;
  periodStart: string;
  periodEnd: string;
  tripStart: Date;
  tripEnd: Date;
  dateStart: Date;
  dateEnd: Date;
}

interface VehicleAccumulator {
  vehicleId: string;
  plate: string;
  plateKeyValue: string;
  driverName: string | null;
  tripCount: number;
  completedTripsFreight: number;
  otherIncome: number;
  invoicedNetExpense: number;
  uninvoicedExpense: number;
  rawUnspecifiedExpense: number;
  driverEarnings: number;
}

const ISTANBUL_TIME_ZONE = 'Europe/Istanbul';
const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const YEAR_MONTH_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;
const UTF8_BOM = '\uFEFF';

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

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function addDays(date: CalendarDate, deltaDays: number): CalendarDate {
  const shifted = new Date(
    Date.UTC(date.year, date.month - 1, date.day + deltaDays),
  );
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function formatCalendarDate(date: CalendarDate): string {
  return `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

function formatPeriodKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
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

function buildPeriod(start: CalendarDate, end: CalendarDate): ResolvedPeriod {
  if (toUtcDateOnly(start).getTime() > toUtcDateOnly(end).getTime()) {
    throw new BadRequestException(
      'Başlangıç tarihi bitiş tarihinden sonra olamaz.',
    );
  }

  return {
    start,
    end,
    periodStart: formatCalendarDate(start),
    periodEnd: formatCalendarDate(end),
    tripStart: toIstanbulStart(start),
    tripEnd: toIstanbulEnd(end),
    dateStart: toUtcDateOnly(start),
    dateEnd: toUtcDateOnly(end),
  };
}

function parseMonthFilter(
  yearInput: number | undefined,
  monthInput: number | string | undefined,
  fallback: CalendarDate,
): { year: number; month: number } {
  if (typeof monthInput === 'string') {
    const ymMatch = YEAR_MONTH_REGEX.exec(monthInput.trim());
    if (ymMatch && ymMatch[1] && ymMatch[2]) {
      return { year: Number(ymMatch[1]), month: Number(ymMatch[2]) };
    }
  }

  const year = yearInput !== undefined ? Number(yearInput) : fallback.year;
  const month = monthInput !== undefined ? Number(monthInput) : fallback.month;

  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new BadRequestException('Geçerli bir yıl giriniz.');
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new BadRequestException('Ay değeri 1 ile 12 arasında olmalıdır.');
  }

  return { year, month };
}

function resolveVehicleMode(
  filters: VehicleEarningsFilterInput,
): VehicleReportMode {
  if (filters.mode) {
    return filters.mode;
  }
  if (filters.earningsMode === 'trip' || filters.tripId || filters.tripNo) {
    return 'trip';
  }
  if (filters.periodMode === ReportPeriodMode.YEARLY) {
    return 'year';
  }
  if (
    filters.periodMode === ReportPeriodMode.CUSTOM ||
    filters.periodMode === ReportPeriodMode.QUARTERLY ||
    filters.dateFrom ||
    filters.dateTo ||
    filters.startDate ||
    filters.endDate
  ) {
    return 'range';
  }
  return 'month';
}

function resolvePeriodFromFilters(
  filters: VehicleEarningsFilterInput | GeneralReportFilterInput,
  resolvedMode: VehicleReportMode,
): ResolvedPeriod {
  const today = getIstanbulToday();
  const rawFrom = filters.dateFrom ?? filters.startDate;
  const rawTo = filters.dateTo ?? filters.endDate;

  if (resolvedMode === 'day') {
    const targetRaw = filters.date ?? filters.day ?? rawFrom;
    const target = targetRaw ? parseCalendarDate(targetRaw) : today;
    return buildPeriod(target, target);
  }

  if (resolvedMode === 'week') {
    const startRaw = filters.date ?? filters.day ?? rawFrom;
    const start = startRaw ? parseCalendarDate(startRaw) : today;
    const end = addDays(start, 6);
    return buildPeriod(start, end);
  }

  if (resolvedMode === 'year') {
    const year = filters.year !== undefined ? Number(filters.year) : today.year;
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('Geçerli bir yıl giriniz.');
    }
    return buildPeriod(
      { year, month: 1, day: 1 },
      { year, month: 12, day: 31 },
    );
  }

  if (filters.periodMode === ReportPeriodMode.QUARTERLY && !rawFrom && !rawTo) {
    const year = filters.year !== undefined ? Number(filters.year) : today.year;
    const quarter =
      filters.quarter !== undefined
        ? Number(filters.quarter)
        : Math.floor((today.month - 1) / 3) + 1;
    if (!Number.isInteger(quarter) || quarter < 1 || quarter > 4) {
      throw new BadRequestException('Çeyrek değeri 1 ile 4 arasında olmalıdır.');
    }
    const startMonth = (quarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    return buildPeriod(
      { year, month: startMonth, day: 1 },
      { year, month: endMonth, day: daysInMonth(year, endMonth) },
    );
  }

  if (resolvedMode === 'range' || (rawFrom && rawTo)) {
    const start = rawFrom
      ? parseCalendarDate(rawFrom)
      : { year: today.year, month: today.month, day: 1 };
    const end = rawTo ? parseCalendarDate(rawTo) : today;
    return buildPeriod(start, end);
  }

  if (resolvedMode === 'trip' && (rawFrom || rawTo)) {
    const start = rawFrom
      ? parseCalendarDate(rawFrom)
      : { year: today.year, month: today.month, day: 1 };
    const end = rawTo ? parseCalendarDate(rawTo) : today;
    return buildPeriod(start, end);
  }

  const { year, month } = parseMonthFilter(filters.year, filters.month, today);
  return buildPeriod(
    { year, month, day: 1 },
    { year, month, day: daysInMonth(year, month) },
  );
}

function enumerateMonths(start: CalendarDate, end: CalendarDate): string[] {
  const months: string[] = [];
  let cursorYear = start.year;
  let cursorMonth = start.month;

  while (
    cursorYear < end.year ||
    (cursorYear === end.year && cursorMonth <= end.month)
  ) {
    months.push(formatPeriodKey(cursorYear, cursorMonth));
    cursorMonth += 1;
    if (cursorMonth > 12) {
      cursorMonth = 1;
      cursorYear += 1;
    }
  }

  return months;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  if (
    str.includes(',') ||
    str.includes('"') ||
    str.includes('\n') ||
    str.includes('\r')
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsvLine(cells: ReadonlyArray<string | number | null | undefined>): string {
  return cells.map(escapeCsvCell).join(',');
}

function isDriverOutflowType(type: DriverLedgerType): boolean {
  return (
    type === DriverLedgerType.ADVANCE ||
    type === DriverLedgerType.SALARY_PAYMENT ||
    type === DriverLedgerType.DEDUCTION
  );
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getVehicleEarnings(
    filters: VehicleEarningsFilterInput = {},
  ): Promise<VehicleEarningsReport> {
    const mode = resolveVehicleMode(filters);
    const isTripMode = mode === 'trip';
    const earningsMode: VehicleEarningsMode = isTripMode ? 'trip' : 'full';

    const rawPlate = filters.plate?.trim();
    const isAllPlates =
      !rawPlate || rawPlate.toUpperCase() === 'ALL' || rawPlate.toUpperCase() === 'TUMU';
    const filterPlateKey = isAllPlates ? null : plateKey(rawPlate);

    const vehicles = await this.prisma.vehicle.findMany({
      include: {
        currentDriver: { select: { name: true } },
      },
      orderBy: { plate: 'asc' },
    });

    const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
    const vehicleByPlateKey = new Map(vehicles.map((v) => [v.plateKey, v]));

    let targetVehicleId: string | null = filters.vehicleId?.trim() || null;
    let targetPlateKey: string | null = filterPlateKey;

    if (targetVehicleId) {
      const matched = vehicleById.get(targetVehicleId);
      if (matched) {
        targetPlateKey = matched.plateKey;
      }
    } else if (targetPlateKey) {
      const matched = vehicleByPlateKey.get(targetPlateKey);
      if (matched) {
        targetVehicleId = matched.id;
      }
    }

    const specificTripId = filters.tripId?.trim() || null;
    const specificTripNo = filters.tripNo?.trim() || null;

    let period = resolvePeriodFromFilters(filters, mode);

    const tripWhere: Prisma.TripWhereInput = {
      status: TripStatus.COMPLETED,
    };

    if (isTripMode && (specificTripId || specificTripNo)) {
      if (specificTripId) {
        tripWhere.id = specificTripId;
      }
      if (specificTripNo) {
        tripWhere.tripNo = specificTripNo;
      }
    } else {
      tripWhere.tripDate = {
        gte: period.tripStart,
        lte: period.tripEnd,
      };
    }

    const completedTrips = await this.prisma.trip.findMany({
      where: tripWhere,
      select: {
        id: true,
        tripNo: true,
        tripDate: true,
        vehicleId: true,
        plateSnapshot: true,
        freightAmount: true,
      },
    });

    if (isTripMode && (specificTripId || specificTripNo) && completedTrips[0]) {
      const singleDate = completedTrips[0].tripDate;
      const singleCal = parseCalendarDate(
        new Intl.DateTimeFormat('en-CA', {
          timeZone: ISTANBUL_TIME_ZONE,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(singleDate),
      );
      period = buildPeriod(singleCal, singleCal);
    }

    const accumulators = new Map<string, VehicleAccumulator>();

    const ensureAccumulator = (
      vehicleId: string | null,
      plateRaw: string | null,
    ): VehicleAccumulator | null => {
      const knownVehicle =
        (vehicleId ? vehicleById.get(vehicleId) : undefined) ??
        (plateRaw ? vehicleByPlateKey.get(plateKey(plateRaw)) : undefined);

      const resolvedKey = knownVehicle
        ? knownVehicle.plateKey
        : plateRaw?.trim()
          ? plateKey(plateRaw)
          : null;

      if (!resolvedKey) {
        return null;
      }

      if (targetPlateKey && resolvedKey !== targetPlateKey) {
        return null;
      }
      if (targetVehicleId && knownVehicle && knownVehicle.id !== targetVehicleId) {
        return null;
      }

      let acc = accumulators.get(resolvedKey);
      if (!acc) {
        acc = {
          vehicleId: knownVehicle?.id ?? resolvedKey,
          plate: knownVehicle?.plate ?? plateRaw!.trim().toUpperCase(),
          plateKeyValue: resolvedKey,
          driverName: knownVehicle?.currentDriver?.name ?? null,
          tripCount: 0,
          completedTripsFreight: 0,
          otherIncome: 0,
          invoicedNetExpense: 0,
          uninvoicedExpense: 0,
          rawUnspecifiedExpense: 0,
          driverEarnings: 0,
        };
        accumulators.set(resolvedKey, acc);
      }
      return acc;
    };

    // Pre-seed registered vehicles so zero-activity vehicles still appear in fleet reports.
    for (const vehicle of vehicles) {
      if (targetVehicleId && vehicle.id !== targetVehicleId) {
        continue;
      }
      if (targetPlateKey && vehicle.plateKey !== targetPlateKey) {
        continue;
      }
      ensureAccumulator(vehicle.id, vehicle.plate);
    }

    const matchedTripIds: string[] = [];
    const matchedTripVehicleMap = new Map<
      string,
      { vehicleId: string | null; plateSnapshot: string | null }
    >();

    for (const trip of completedTrips) {
      const acc = ensureAccumulator(trip.vehicleId, trip.plateSnapshot);
      if (!acc) {
        continue;
      }
      acc.tripCount += 1;
      acc.completedTripsFreight += Number(trip.freightAmount);
      matchedTripIds.push(trip.id);
      matchedTripVehicleMap.set(trip.id, {
        vehicleId: trip.vehicleId,
        plateSnapshot: trip.plateSnapshot,
      });
    }

    const expenses = isTripMode
      ? matchedTripIds.length > 0
        ? await this.prisma.expense.findMany({
            where: {
              tripId: { in: matchedTripIds },
            },
            select: {
              type: true,
              docType: true,
              vehicleId: true,
              plateRef: true,
              tripId: true,
              amount: true,
              vatAmount: true,
            },
          })
        : []
      : await this.prisma.expense.findMany({
          where: {
            expenseDate: {
              gte: period.dateStart,
              lte: period.dateEnd,
            },
            OR: [
              { vehicleId: { not: null } },
              { plateRef: { not: null } },
              { tripId: { not: null } },
            ],
          },
          select: {
            type: true,
            docType: true,
            vehicleId: true,
            plateRef: true,
            tripId: true,
            amount: true,
            vatAmount: true,
            trip: {
              select: {
                vehicleId: true,
                plateSnapshot: true,
              },
            },
          },
        });

    for (const exp of expenses) {
      const hasPlateRef = Boolean(exp.plateRef && exp.plateRef.trim().length > 0);
      if (!exp.vehicleId && !hasPlateRef && !exp.tripId) {
        continue;
      }

      if (isTripMode && !exp.tripId) {
        continue;
      }

      let tripRef: { vehicleId: string | null; plateSnapshot: string | null } | null = null;
      if (exp.tripId) {
        const matched = matchedTripVehicleMap.get(exp.tripId);
        if (matched) {
          tripRef = matched;
        } else if (
          'trip' in exp &&
          exp.trip !== null &&
          typeof exp.trip === 'object' &&
          'vehicleId' in exp.trip &&
          'plateSnapshot' in exp.trip
        ) {
          tripRef = {
            vehicleId:
              typeof exp.trip.vehicleId === 'string' ? exp.trip.vehicleId : null,
            plateSnapshot:
              typeof exp.trip.plateSnapshot === 'string'
                ? exp.trip.plateSnapshot
                : null,
          };
        }
      }

      const acc = ensureAccumulator(
        exp.vehicleId ?? tripRef?.vehicleId ?? null,
        exp.plateRef ?? tripRef?.plateSnapshot ?? null,
      );
      if (!acc) {
        continue;
      }

      const amount = Number(exp.amount);
      if (exp.type === ExpenseType.INCOME) {
        acc.otherIncome += amount;
        continue;
      }

      if (exp.docType === ExpenseDocType.INVOICED) {
        acc.invoicedNetExpense += calculateExpenseNet({
          docType: ExpenseDocType.INVOICED,
          amount,
          vatAmount: Number(exp.vatAmount),
        });
      } else if (exp.docType === ExpenseDocType.UNINVOICED) {
        acc.uninvoicedExpense += amount;
      } else {
        acc.rawUnspecifiedExpense += amount;
      }
    }

    if (!isTripMode) {
      const driverLedgers = await this.prisma.driverLedger.findMany({
        where: {
          entryDate: {
            gte: period.dateStart,
            lte: period.dateEnd,
          },
          OR: [{ vehicleId: { not: null } }, { plateRef: { not: null } }],
        },
        select: {
          type: true,
          vehicleId: true,
          plateRef: true,
          amount: true,
        },
      });

      for (const entry of driverLedgers) {
        if (!isDriverEarningType(entry.type)) {
          continue;
        }
        const acc = ensureAccumulator(entry.vehicleId, entry.plateRef);
        if (!acc) {
          continue;
        }
        acc.driverEarnings += Number(entry.amount);
      }
    }

    const items: VehicleEarningsRow[] = Array.from(accumulators.values())
      .sort((a, b) => a.plate.localeCompare(b.plate, 'tr'))
      .map((acc) => {
        const completedTripsFreight = round2(acc.completedTripsFreight);
        const otherIncome = round2(acc.otherIncome);
        const invoicedNetExpense = round2(acc.invoicedNetExpense);
        const uninvoicedExpense = round2(acc.uninvoicedExpense);
        const rawUnspecifiedExpense = round2(acc.rawUnspecifiedExpense);
        const driverEarnings = isTripMode ? 0 : round2(acc.driverEarnings);
        const unspecifiedExpense = round2(
          rawUnspecifiedExpense + driverEarnings,
        );
        const totalExpenses = round2(
          invoicedNetExpense + uninvoicedExpense + unspecifiedExpense,
        );
        const netEarnings = calculateVehicleEarnings({
          completedTripsFreight,
          otherIncome,
          invoicedNetExpense,
          uninvoicedExpense,
          unspecifiedExpense: rawUnspecifiedExpense,
          driverEarnings,
          mode: earningsMode,
        });

        return {
          vehicleId: acc.vehicleId,
          plate: acc.plate,
          driverName: acc.driverName,
          tripCount: acc.tripCount,
          completedTripsFreight,
          otherIncome,
          invoicedNetExpense,
          uninvoicedExpense,
          unspecifiedExpense,
          rawUnspecifiedExpense,
          totalExpenses,
          driverEarnings,
          netEarnings,
        };
      });

    const summary: VehicleEarningsSummary = {
      vehicleCount: items.length,
      tripCount: items.reduce((sum, row) => sum + row.tripCount, 0),
      completedTripsFreight: round2(
        items.reduce((sum, row) => sum + row.completedTripsFreight, 0),
      ),
      otherIncome: round2(
        items.reduce((sum, row) => sum + row.otherIncome, 0),
      ),
      invoicedNetExpense: round2(
        items.reduce((sum, row) => sum + row.invoicedNetExpense, 0),
      ),
      uninvoicedExpense: round2(
        items.reduce((sum, row) => sum + row.uninvoicedExpense, 0),
      ),
      unspecifiedExpense: round2(
        items.reduce((sum, row) => sum + row.unspecifiedExpense, 0),
      ),
      rawUnspecifiedExpense: round2(
        items.reduce((sum, row) => sum + row.rawUnspecifiedExpense, 0),
      ),
      totalExpenses: round2(
        items.reduce((sum, row) => sum + row.totalExpenses, 0),
      ),
      driverEarnings: round2(
        items.reduce((sum, row) => sum + row.driverEarnings, 0),
      ),
      netEarnings: round2(
        items.reduce((sum, row) => sum + row.netEarnings, 0),
      ),
    };

    return {
      mode,
      plate: targetPlateKey,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      earningsMode,
      items,
      summary,
    };
  }

  async getGeneralReport(
    filters: GeneralReportFilterInput = {},
  ): Promise<GeneralReport> {
    const resolvedMode: VehicleReportMode =
      filters.mode ??
      (filters.periodMode === ReportPeriodMode.YEARLY
        ? 'year'
        : filters.periodMode === ReportPeriodMode.CUSTOM ||
            filters.periodMode === ReportPeriodMode.QUARTERLY ||
            filters.dateFrom ||
            filters.dateTo ||
            filters.startDate ||
            filters.endDate
          ? 'range'
          : 'month');

    const period = resolvePeriodFromFilters(filters, resolvedMode);

    const [invoices, trips, expenses, driverLedgers, customerPayments] =
      await Promise.all([
        this.prisma.invoice.findMany({
          where: {
            invoiceDate: {
              gte: period.dateStart,
              lte: period.dateEnd,
            },
          },
          select: {
            invoiceDate: true,
            baseAmount: true,
            vatRate: true,
            withholdMode: true,
          },
        }),
        this.prisma.trip.findMany({
          where: {
            tripDate: {
              gte: period.tripStart,
              lte: period.tripEnd,
            },
          },
          select: {
            tripDate: true,
            status: true,
            freightAmount: true,
            vatRate: true,
            withholdMode: true,
            invoice: { select: { id: true } },
          },
        }),
        this.prisma.expense.findMany({
          where: {
            expenseDate: {
              gte: period.dateStart,
              lte: period.dateEnd,
            },
          },
          select: {
            expenseDate: true,
            type: true,
            category: true,
            docType: true,
            amount: true,
            vatAmount: true,
          },
        }),
        this.prisma.driverLedger.findMany({
          where: {
            entryDate: {
              gte: period.dateStart,
              lte: period.dateEnd,
            },
          },
          select: {
            entryDate: true,
            type: true,
            amount: true,
          },
        }),
        this.prisma.customerPayment.findMany({
          where: {
            paymentDate: {
              gte: period.dateStart,
              lte: period.dateEnd,
            },
          },
          select: {
            amount: true,
          },
        }),
      ]);

    const months = enumerateMonths(period.start, period.end);
    const seriesMap = new Map<
      string,
      {
        invoicesBase: number;
        uninvoicedFreight: number;
        otherIncome: number;
        netExpenses: number;
        driverEarnings: number;
      }
    >();
    for (const monthKey of months) {
      seriesMap.set(monthKey, {
        invoicesBase: 0,
        uninvoicedFreight: 0,
        otherIncome: 0,
        netExpenses: 0,
        driverEarnings: 0,
      });
    }

    let invoicesBase = 0;
    let invoicesVat = 0;
    let invoicesWithhold = 0;
    let invoicesNet = 0;

    for (const inv of invoices) {
      const calc = calculateFreightAndVat({
        freightAmount: Number(inv.baseAmount),
        vatRate: inv.vatRate,
        withholdMode: toWithholdMode(inv.withholdMode),
      });
      invoicesBase += calc.baseAmount;
      invoicesVat += calc.vatAmount;
      invoicesWithhold += calc.withholdAmount;
      invoicesNet += calc.netCollectible;

      const bucket = seriesMap.get(getUtcPeriodKey(inv.invoiceDate));
      if (bucket) {
        bucket.invoicesBase += calc.baseAmount;
      }
    }

    let completedTripCount = 0;
    let uninvoicedCompletedTripsFreight = 0;
    let uninvoicedCompletedTripsNet = 0;

    for (const trip of trips) {
      if (trip.status === TripStatus.COMPLETED) {
        completedTripCount += 1;
        if (!trip.invoice) {
          const freight = Number(trip.freightAmount);
          uninvoicedCompletedTripsFreight += freight;
          const calc = calculateFreightAndVat({
            freightAmount: freight,
            vatRate: trip.vatRate,
            withholdMode: toWithholdMode(trip.withholdMode),
          });
          uninvoicedCompletedTripsNet += calc.netCollectible;

          const bucket = seriesMap.get(getIstanbulPeriodKey(trip.tripDate));
          if (bucket) {
            bucket.uninvoicedFreight += freight;
          }
        }
      }
    }

    let otherIncome = 0;
    let invoicedNetExpenses = 0;
    let uninvoicedExpenses = 0;
    let unspecifiedExpenses = 0;

    const categoryMap = new Map<ExpenseCategory, ExpenseCategoryBreakdown>();

    for (const exp of expenses) {
      const amount = Number(exp.amount);
      const vatAmount = Number(exp.vatAmount);
      const bucket = seriesMap.get(getUtcPeriodKey(exp.expenseDate));

      if (exp.type === ExpenseType.INCOME) {
        otherIncome += amount;
        if (bucket) {
          bucket.otherIncome += amount;
        }
        continue;
      }

      const netAmount = calculateExpenseNet({
        docType: exp.docType,
        amount,
        vatAmount,
      });

      if (exp.docType === ExpenseDocType.INVOICED) {
        invoicedNetExpenses += netAmount;
      } else if (exp.docType === ExpenseDocType.UNINVOICED) {
        uninvoicedExpenses += netAmount;
      } else {
        unspecifiedExpenses += netAmount;
      }

      if (bucket) {
        bucket.netExpenses += netAmount;
      }

      const existingCat = categoryMap.get(exp.category);
      if (existingCat) {
        existingCat.amount = round2(existingCat.amount + amount);
        existingCat.netAmount = round2(existingCat.netAmount + netAmount);
        existingCat.vatAmount = round2(existingCat.vatAmount + vatAmount);
        existingCat.count += 1;
      } else {
        categoryMap.set(exp.category, {
          category: exp.category,
          amount: round2(amount),
          netAmount: round2(netAmount),
          vatAmount: round2(vatAmount),
          count: 1,
        });
      }
    }

    let driverEarnings = 0;
    let driverPayments = 0;
    const ledgerInputs: Array<{ type: DriverLedgerType; amount: number }> = [];

    for (const entry of driverLedgers) {
      const amount = Number(entry.amount);
      ledgerInputs.push({ type: entry.type, amount });

      if (isDriverEarningType(entry.type)) {
        driverEarnings += amount;
        const bucket = seriesMap.get(getUtcPeriodKey(entry.entryDate));
        if (bucket) {
          bucket.driverEarnings += amount;
        }
      } else if (isDriverOutflowType(entry.type)) {
        driverPayments += amount;
      }
    }

    let totalCustomerPayments = 0;
    for (const payment of customerPayments) {
      totalCustomerPayments += Number(payment.amount);
    }

    const totalNetExpenses = round2(
      invoicedNetExpenses + uninvoicedExpenses + unspecifiedExpenses,
    );
    const totalIncome = round2(
      invoicesBase + uninvoicedCompletedTripsFreight + otherIncome,
    );
    const simpleDiff = calculateSimpleDiff({
      invoicesBase: round2(invoicesBase),
      uninvoicedCompletedTripsFreight: round2(uninvoicedCompletedTripsFreight),
      otherIncome: round2(otherIncome),
      netExpenses: totalNetExpenses,
      driverEarnings: round2(driverEarnings),
    });

    const driverBalance = calculateDriverBalance(ledgerInputs);
    const customerReceivables = calculateCustomerBalance({
      invoicesNet: round2(invoicesNet),
      completedUninvoicedTripsNet: round2(uninvoicedCompletedTripsNet),
      payments: round2(totalCustomerPayments),
    });

    const expensesByCategory = Array.from(categoryMap.values()).sort(
      (a, b) => b.netAmount - a.netAmount,
    );

    const monthlySeries: MonthlyReportPoint[] = months.map((monthKey) => {
      const bucket = seriesMap.get(monthKey)!;
      const income = round2(
        bucket.invoicesBase + bucket.uninvoicedFreight + bucket.otherIncome,
      );
      const monthExpenses = round2(bucket.netExpenses);
      const monthDriverEarnings = round2(bucket.driverEarnings);
      const monthDiff = calculateSimpleDiff({
        invoicesBase: round2(bucket.invoicesBase),
        uninvoicedCompletedTripsFreight: round2(bucket.uninvoicedFreight),
        otherIncome: round2(bucket.otherIncome),
        netExpenses: monthExpenses,
        driverEarnings: monthDriverEarnings,
      });

      return {
        period: monthKey,
        income,
        expenses: monthExpenses,
        driverEarnings: monthDriverEarnings,
        simpleDiff: monthDiff,
      };
    });

    return {
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      invoicesBase: round2(invoicesBase),
      invoicesVat: round2(invoicesVat),
      invoicesWithhold: round2(invoicesWithhold),
      invoicesNet: round2(invoicesNet),
      uninvoicedCompletedTripsFreight: round2(uninvoicedCompletedTripsFreight),
      otherIncome: round2(otherIncome),
      totalIncome,
      invoicedNetExpenses: round2(invoicedNetExpenses),
      uninvoicedExpenses: round2(uninvoicedExpenses),
      unspecifiedExpenses: round2(unspecifiedExpenses),
      totalNetExpenses,
      driverEarnings: round2(driverEarnings),
      driverPayments: round2(driverPayments),
      driverBalance,
      simpleDiff,
      customerPayments: round2(totalCustomerPayments),
      customerReceivables,
      tripCount: trips.length,
      completedTripCount,
      expensesByCategory,
      monthlySeries,
    };
  }

  async exportVehicleEarningsCsv(
    filters: VehicleEarningsFilterInput = {},
  ): Promise<ReportExportPayload> {
    const report = await this.getVehicleEarnings(filters);
    const lines: string[] = [
      toCsvLine([
        'Plaka',
        'Sürücü',
        'Sefer Sayısı',
        'Tamamlanan Navlun (KDV Hariç)',
        'Diğer Gelir',
        'Faturalı Net Gider',
        'Faturasız Gider',
        'Belirsiz Gider',
        'Şoför Hakedişi',
        'Toplam Gider',
        'Net Kazanç',
      ]),
    ];

    for (const row of report.items) {
      lines.push(
        toCsvLine([
          row.plate,
          row.driverName ?? '',
          row.tripCount,
          row.completedTripsFreight.toFixed(2),
          row.otherIncome.toFixed(2),
          row.invoicedNetExpense.toFixed(2),
          row.uninvoicedExpense.toFixed(2),
          row.unspecifiedExpense.toFixed(2),
          row.driverEarnings.toFixed(2),
          row.totalExpenses.toFixed(2),
          row.netEarnings.toFixed(2),
        ]),
      );
    }

    lines.push(
      toCsvLine([
        'TOPLAM',
        '',
        report.summary.tripCount,
        report.summary.completedTripsFreight.toFixed(2),
        report.summary.otherIncome.toFixed(2),
        report.summary.invoicedNetExpense.toFixed(2),
        report.summary.uninvoicedExpense.toFixed(2),
        report.summary.unspecifiedExpense.toFixed(2),
        report.summary.driverEarnings.toFixed(2),
        report.summary.totalExpenses.toFixed(2),
        report.summary.netEarnings.toFixed(2),
      ]),
    );

    const suffix = report.plate ? `-${report.plate}` : '';
    return {
      content: `${UTF8_BOM}${lines.join('\r\n')}`,
      fileName: `arac-kazanc${suffix}-${report.periodStart}_${report.periodEnd}.csv`,
      contentType: 'text/csv; charset=utf-8',
    };
  }

  async exportVehicleEarningsJson(
    filters: VehicleEarningsFilterInput = {},
  ): Promise<ReportExportPayload> {
    const report = await this.getVehicleEarnings(filters);
    const suffix = report.plate ? `-${report.plate}` : '';
    return {
      content: JSON.stringify(report, null, 2),
      fileName: `arac-kazanc${suffix}-${report.periodStart}_${report.periodEnd}.json`,
      contentType: 'application/json; charset=utf-8',
    };
  }

  async exportGeneralReportCsv(
    filters: GeneralReportFilterInput = {},
  ): Promise<ReportExportPayload> {
    const report = await this.getGeneralReport(filters);
    const lines: string[] = [
      toCsvLine(['Kalem', 'Tutar (TL)']),
      toCsvLine(['Dönem Başlangıç', report.periodStart]),
      toCsvLine(['Dönem Bitiş', report.periodEnd]),
      toCsvLine(['Faturalar Matrah', report.invoicesBase.toFixed(2)]),
      toCsvLine(['Faturalar KDV', report.invoicesVat.toFixed(2)]),
      toCsvLine(['Faturalar Tevkifat', report.invoicesWithhold.toFixed(2)]),
      toCsvLine(['Faturalar Net Tahsil Edilebilir', report.invoicesNet.toFixed(2)]),
      toCsvLine([
        'Faturalanmamış Tamamlanan Sefer Navlunu',
        report.uninvoicedCompletedTripsFreight.toFixed(2),
      ]),
      toCsvLine(['Diğer Gelirler', report.otherIncome.toFixed(2)]),
      toCsvLine(['Toplam Gelir', report.totalIncome.toFixed(2)]),
      toCsvLine(['Faturalı Net Giderler', report.invoicedNetExpenses.toFixed(2)]),
      toCsvLine(['Faturasız Giderler', report.uninvoicedExpenses.toFixed(2)]),
      toCsvLine(['Belirsiz Giderler', report.unspecifiedExpenses.toFixed(2)]),
      toCsvLine(['Toplam Net Giderler', report.totalNetExpenses.toFixed(2)]),
      toCsvLine(['Şoför Hakedişleri', report.driverEarnings.toFixed(2)]),
      toCsvLine(['Şoför Ödemeleri', report.driverPayments.toFixed(2)]),
      toCsvLine(['Basit Fark', report.simpleDiff.toFixed(2)]),
      toCsvLine(['Müşteri Tahsilatları', report.customerPayments.toFixed(2)]),
      toCsvLine(['Müşteri Alacak Bakiyesi', report.customerReceivables.toFixed(2)]),
      toCsvLine(['Toplam Sefer Sayısı', report.tripCount]),
      toCsvLine(['Tamamlanan Sefer Sayısı', report.completedTripCount]),
    ];

    return {
      content: `${UTF8_BOM}${lines.join('\r\n')}`,
      fileName: `genel-rapor-${report.periodStart}_${report.periodEnd}.csv`,
      contentType: 'text/csv; charset=utf-8',
    };
  }

  async exportGeneralReportJson(
    filters: GeneralReportFilterInput = {},
  ): Promise<ReportExportPayload> {
    const report = await this.getGeneralReport(filters);
    return {
      content: JSON.stringify(report, null, 2),
      fileName: `genel-rapor-${report.periodStart}_${report.periodEnd}.json`,
      contentType: 'application/json; charset=utf-8',
    };
  }

  async exportReport(
    type: ReportExportKind,
    format: ReportExportFormat,
    filters: VehicleEarningsFilterInput = {},
  ): Promise<ReportExportPayload> {
    if (type === 'vehicle-earnings') {
      return format === 'csv'
        ? this.exportVehicleEarningsCsv(filters)
        : this.exportVehicleEarningsJson(filters);
    }

    if (type === 'general') {
      const generalFilters: GeneralReportFilterInput = {
        ...filters,
        mode: filters.mode === 'trip' ? undefined : filters.mode,
      };
      return format === 'csv'
        ? this.exportGeneralReportCsv(generalFilters)
        : this.exportGeneralReportJson(generalFilters);
    }

    throw new BadRequestException('Desteklenmeyen rapor türü.');
  }
}
