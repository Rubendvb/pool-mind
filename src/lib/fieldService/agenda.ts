// Agenda helpers. Days are calendar days in Brazil (America/Sao_Paulo, UTC−3
// without daylight saving since 2019), as "YYYY-MM-DD".

const TZ = "America/Sao_Paulo";
const OFFSET = "-03:00";

export type VisitStatus = "scheduled" | "in_progress" | "done" | "cancelled";

export const VISIT_STATUSES = ["scheduled", "in_progress", "done", "cancelled"] as const satisfies readonly VisitStatus[];

/** Label + icon + tone: status is never shown by color alone */
export const VISIT_STATUS_META: Record<VisitStatus, { label: string; icon: string; tone: "info" | "warning" | "ok" | "muted" }> = {
  scheduled: { label: "Agendado", icon: "🗓️", tone: "info" },
  in_progress: { label: "Em andamento", icon: "⏱️", tone: "warning" },
  done: { label: "Concluído", icon: "✅", tone: "ok" },
  cancelled: { label: "Cancelado", icon: "✖️", tone: "muted" },
};

/** Calendar day (Brazil) of an instant */
export function dayKey(iso: string | Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
}

/** "YYYY-MM-DD" + n days */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Instant of 00:00 of a day in Brazil */
export function startOfDay(day: string): string {
  return new Date(`${day}T00:00:00${OFFSET}`).toISOString();
}

/** Monday of the week of `day` */
export function weekStart(day: string): string {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, weekday === 0 ? -6 : 1 - weekday);
}

/** [from, to) instants covering `days` calendar days from `day` */
export function dayRange(day: string, days = 1): { from: string; to: string } {
  return { from: startOfDay(day), to: startOfDay(addDays(day, days)) };
}

/** "seg., 30/11" */
export function formatDayLabel(day: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" }).format(
    new Date(`${day}T12:00:00Z`)
  );
}

/** "14:05" in Brazil */
export function formatTimeBR(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

/**
 * Value for <input type="datetime-local"> ("YYYY-MM-DDTHH:mm") in Brazil, and back.
 * The input has no timezone, so the form always means Brazilian time.
 */
export function toLocalInput(iso: string): string {
  return `${dayKey(iso)}T${formatTimeBR(iso)}`;
}

export function fromLocalInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(`${value}:00${OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Groups visits by day (ascending), each day sorted by time */
export function groupByDay<T extends { scheduled_for: string }>(visits: T[]): { day: string; visits: T[] }[] {
  const map = new Map<string, T[]>();
  for (const v of [...visits].sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for))) {
    const key = dayKey(v.scheduled_for);
    map.set(key, [...(map.get(key) ?? []), v]);
  }
  return [...map.entries()].map(([day, list]) => ({ day, visits: list }));
}

/** A scheduled visit whose day already passed without check-in */
export function isOverdue(visit: { status: VisitStatus; scheduled_for: string }, today: string): boolean {
  return visit.status === "scheduled" && dayKey(visit.scheduled_for) < today;
}

/** Minutes between check-in and check-out (null while open) */
export function visitDurationMin(checkIn: string | null, checkOut: string | null): number | null {
  if (!checkIn || !checkOut) return null;
  return Math.max(0, Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 60_000));
}
