import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DriverLedgerType, Prisma } from '@aar/database';
import { PrismaService } from '../../prisma/prisma.service';

const ISTANBUL_TIME_ZONE = 'Europe/Istanbul';
const PERIOD_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ISO_DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const REMINDER_WINDOW_DAYS = 3;

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

interface Period {
  year: number;
  month: number;
}

export interface AutoSalaryAccrualResult {
  runDate: string;
  scannedDrivers: number;
  createdCount: number;
  skippedCount: number;
}

export interface UpcomingSalaryReminder {
  driverId: string;
  driverName: string;
  period: string;
  dueDate: string;
  daysRemaining: number;
  amount: number;
  vehicleId: string | null;
  plateRef: string | null;
}

function getIstanbulCalendarDate(referenceDate: Date = new Date()): CalendarDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ISTANBUL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(referenceDate);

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

function resolveCalendarDate(input?: Date | string): CalendarDate {
  if (!input) {
    return getIstanbulCalendarDate();
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    const match = ISO_DATE_ONLY_REGEX.exec(trimmed);
    if (match && match[1] && match[2] && match[3]) {
      return {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
      };
    }
    return getIstanbulCalendarDate(new Date(trimmed));
  }

  return getIstanbulCalendarDate(input);
}

function fromDbDate(date: Date): CalendarDate {
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function toDbDate(date: CalendarDate): Date {
  return new Date(Date.UTC(date.year, date.month - 1, date.day));
}

function formatCalendarDate(date: CalendarDate): string {
  const month = String(date.month).padStart(2, '0');
  const day = String(date.day).padStart(2, '0');
  return `${date.year}-${month}-${day}`;
}

function formatPeriod(period: Period): string {
  return `${period.year}-${String(period.month).padStart(2, '0')}`;
}

function parsePeriod(value: string | null | undefined): Period | null {
  if (!value) {
    return null;
  }
  const match = PERIOD_REGEX.exec(value.trim());
  if (!match || !match[1] || !match[2]) {
    return null;
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
  };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function computeDueDate(period: Period, payDay: number): CalendarDate {
  const lastDay = daysInMonth(period.year, period.month);
  const clampedDay = Math.min(Math.max(1, payDay), lastDay);
  return {
    year: period.year,
    month: period.month,
    day: clampedDay,
  };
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

function addMonths(period: Period, deltaMonths: number): Period {
  const totalMonths = period.year * 12 + (period.month - 1) + deltaMonths;
  return {
    year: Math.floor(totalMonths / 12),
    month: (totalMonths % 12) + 1,
  };
}

function comparePeriods(a: Period, b: Period): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

function compareCalendarDates(a: CalendarDate, b: CalendarDate): number {
  if (a.year !== b.year) {
    return a.year - b.year;
  }
  if (a.month !== b.month) {
    return a.month - b.month;
  }
  return a.day - b.day;
}

function diffCalendarDays(later: CalendarDate, earlier: CalendarDate): number {
  const msLater = Date.UTC(later.year, later.month - 1, later.day);
  const msEarlier = Date.UTC(earlier.year, earlier.month - 1, earlier.day);
  return Math.round((msLater - msEarlier) / 86_400_000);
}

function resolveFirstPeriod(
  startDate: CalendarDate,
  firstAutoPeriod: string | null,
): Period {
  const baseFirst = addMonths(
    { year: startDate.year, month: startDate.month },
    1,
  );
  const explicitFirst = parsePeriod(firstAutoPeriod);

  if (explicitFirst && comparePeriods(explicitFirst, baseFirst) > 0) {
    return explicitFirst;
  }

  return baseFirst;
}

@Injectable()
export class SalaryCronService {
  private readonly logger = new Logger(SalaryCronService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('5 0 * * *', { timeZone: ISTANBUL_TIME_ZONE })
  async handleNightlySalaryAccrual(): Promise<void> {
    const result = await this.runAutoSalaryAccrual();
    this.logger.log(
      `Auto salary accrual finished for ${result.runDate}: created=${result.createdCount}, skipped=${result.skippedCount}, drivers=${result.scannedDrivers}`,
    );
  }

  async runAutoSalaryAccrual(
    referenceDate?: Date | string,
  ): Promise<AutoSalaryAccrualResult> {
    const today = resolveCalendarDate(referenceDate);

    const drivers = await this.prisma.driver.findMany({
      where: {
        currentSalary: { gt: 0 },
      },
      orderBy: { name: 'asc' },
    });

    let scannedDrivers = 0;
    let createdCount = 0;
    let skippedCount = 0;

    for (const driver of drivers) {
      if (!driver.startDate || Number(driver.currentSalary) <= 0) {
        continue;
      }
      scannedDrivers += 1;

      const startCal = fromDbDate(driver.startDate);
      const endCal = driver.endDate ? fromDbDate(driver.endDate) : null;
      const payDay = driver.payDay ?? startCal.day;

      const existingAccruals = await this.prisma.driverLedger.findMany({
        where: {
          driverId: driver.id,
          type: DriverLedgerType.SALARY_ACCRUAL,
          period: { not: null },
        },
        select: { period: true },
      });

      const accruedPeriods = new Set<string>();
      for (const row of existingAccruals) {
        if (row.period) {
          accruedPeriods.add(row.period.trim());
        }
      }

      let cursor = resolveFirstPeriod(startCal, driver.firstAutoPeriod);

      while (true) {
        const due = computeDueDate(cursor, payDay);
        if (endCal && compareCalendarDates(due, endCal) > 0) {
          break;
        }

        const post = addDays(due, 1);
        if (compareCalendarDates(post, today) > 0) {
          break;
        }

        const periodKey = formatPeriod(cursor);

        if (accruedPeriods.has(periodKey)) {
          skippedCount += 1;
          cursor = addMonths(cursor, 1);
          continue;
        }

        const dueDbDate = toDbDate(due);
        const salaryAmount = await this.resolveSalaryForDate(
          driver.id,
          dueDbDate,
          Number(driver.currentSalary),
        );

        if (salaryAmount <= 0) {
          skippedCount += 1;
          cursor = addMonths(cursor, 1);
          continue;
        }

        const activeVehicle = await this.resolveActiveVehicleForDate(
          driver.id,
          dueDbDate,
        );

        try {
          await this.prisma.driverLedger.create({
            data: {
              driverId: driver.id,
              entryDate: dueDbDate,
              type: DriverLedgerType.SALARY_ACCRUAL,
              vehicleId: activeVehicle?.vehicleId ?? null,
              plateRef: activeVehicle?.plateRef ?? null,
              amount: salaryAmount,
              period: periodKey,
              isAutoGenerated: true,
              note: `${periodKey} dönemi otomatik maaş tahakkuku`,
            },
          });
          accruedPeriods.add(periodKey);
          createdCount += 1;
        } catch (error: unknown) {
          // Concurrent cron runs rely on the partial unique index uniq_driver_salary_period.
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
          ) {
            accruedPeriods.add(periodKey);
            skippedCount += 1;
          } else {
            throw error;
          }
        }

        cursor = addMonths(cursor, 1);
      }
    }

    return {
      runDate: formatCalendarDate(today),
      scannedDrivers,
      createdCount,
      skippedCount,
    };
  }

  async getUpcomingSalaryReminders(
    today?: Date | string,
  ): Promise<UpcomingSalaryReminder[]> {
    const todayCal = resolveCalendarDate(today);

    const drivers = await this.prisma.driver.findMany({
      where: {
        currentSalary: { gt: 0 },
      },
      orderBy: { name: 'asc' },
    });

    const reminders: UpcomingSalaryReminder[] = [];

    for (const driver of drivers) {
      if (!driver.startDate || Number(driver.currentSalary) <= 0) {
        continue;
      }

      const startCal = fromDbDate(driver.startDate);
      const endCal = driver.endDate ? fromDbDate(driver.endDate) : null;
      const payDay = driver.payDay ?? startCal.day;

      let cursor = resolveFirstPeriod(startCal, driver.firstAutoPeriod);

      while (true) {
        const due = computeDueDate(cursor, payDay);
        if (endCal && compareCalendarDates(due, endCal) > 0) {
          break;
        }

        const daysRemaining = diffCalendarDays(due, todayCal);
        if (daysRemaining > REMINDER_WINDOW_DAYS) {
          break;
        }

        if (daysRemaining >= 0 && daysRemaining <= REMINDER_WINDOW_DAYS) {
          const periodKey = formatPeriod(cursor);
          const existing = await this.prisma.driverLedger.findFirst({
            where: {
              driverId: driver.id,
              type: DriverLedgerType.SALARY_ACCRUAL,
              period: periodKey,
            },
            select: { id: true },
          });

          if (!existing) {
            const dueDbDate = toDbDate(due);
            const amount = await this.resolveSalaryForDate(
              driver.id,
              dueDbDate,
              Number(driver.currentSalary),
            );

            if (amount > 0) {
              const activeVehicle = await this.resolveActiveVehicleForDate(
                driver.id,
                dueDbDate,
              );

              reminders.push({
                driverId: driver.id,
                driverName: driver.name,
                period: periodKey,
                dueDate: formatCalendarDate(due),
                daysRemaining,
                amount,
                vehicleId: activeVehicle?.vehicleId ?? null,
                plateRef: activeVehicle?.plateRef ?? null,
              });
            }
          }
        }

        cursor = addMonths(cursor, 1);
      }
    }

    reminders.sort((a, b) => {
      const dateOrder = a.dueDate.localeCompare(b.dueDate);
      if (dateOrder !== 0) {
        return dateOrder;
      }
      return a.driverName.localeCompare(b.driverName, 'tr');
    });

    return reminders;
  }

  private async resolveSalaryForDate(
    driverId: string,
    dueDate: Date,
    fallbackSalary: number,
  ): Promise<number> {
    const history = await this.prisma.driverSalaryHistory.findFirst({
      where: {
        driverId,
        effectiveFrom: { lte: dueDate },
      },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      select: { salary: true },
    });

    return history ? Number(history.salary) : fallbackSalary;
  }

  private async resolveActiveVehicleForDate(
    driverId: string,
    dueDate: Date,
  ): Promise<{ vehicleId: string; plateRef: string } | null> {
    const latestDriverAssignment =
      await this.prisma.vehicleAssignmentHistory.findFirst({
        where: {
          driverId,
          effectiveFrom: { lte: dueDate },
        },
        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
        include: {
          vehicle: {
            select: {
              id: true,
              plate: true,
            },
          },
        },
      });

    if (!latestDriverAssignment) {
      return null;
    }

    // Verify the vehicle was not reassigned or unassigned before the due date.
    const latestVehicleState =
      await this.prisma.vehicleAssignmentHistory.findFirst({
        where: {
          vehicleId: latestDriverAssignment.vehicleId,
          effectiveFrom: { lte: dueDate },
        },
        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
        select: { driverId: true },
      });

    if (latestVehicleState?.driverId !== driverId) {
      return null;
    }

    return {
      vehicleId: latestDriverAssignment.vehicle.id,
      plateRef: latestDriverAssignment.vehicle.plate,
    };
  }
}
