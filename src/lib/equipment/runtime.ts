// ─── Pump runtime ───────────────────────────────────────────────────────────
// Accumulated hours = hours already on the pump when tracking started
// (hour_meter_offset) + sum of the daily logs. The sum comes from the database
// (view pump_runtime_totals) when available, since only recent rows are fetched.

export interface RuntimeLogLike {
  run_date: string; // YYYY-MM-DD
  hours: number;
}

export interface PumpHours {
  totalHours: number;
  loggedHours: number;
  /** Average hours/day over the last `windowDays` days that have a log */
  recentAverage: number | null;
  recentDays: number;
}

export function pumpHours(
  offset: number,
  logs: RuntimeLogLike[],
  today: string,
  { windowDays = 7, loggedTotal }: { windowDays?: number; loggedTotal?: number | null } = {}
): PumpHours {
  const loggedHours = round1(
    loggedTotal !== undefined && loggedTotal !== null
      ? Number(loggedTotal)
      : logs.reduce((sum, l) => sum + Number(l.hours), 0)
  );
  const from = shiftDate(today, -(windowDays - 1));
  const recent = logs.filter((l) => l.run_date >= from && l.run_date <= today);
  const recentAverage = recent.length
    ? round1(recent.reduce((s, l) => s + Number(l.hours), 0) / recent.length)
    : null;
  return {
    totalHours: round1(Number(offset) + loggedHours),
    loggedHours,
    recentAverage,
    recentDays: recent.length,
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Adds `days` to a YYYY-MM-DD date (calendar arithmetic in UTC, no timezone drift). */
export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
