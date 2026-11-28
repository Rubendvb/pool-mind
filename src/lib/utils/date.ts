// Returns today's date as "YYYY-MM-DD" in Brazil's timezone (America/Sao_Paulo).
// Servers typically run in UTC; without this helper, "today" can be off by up to 3 hours
// for users in UTC-3, causing tasks and products to appear with wrong dates.
export function getTodayBrazil(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
}

/** "28/11, 14:05" in Brazil's timezone (server and client render the same text) */
export function formatDateTimeBR(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Remaining time as "2 h 05 min" / "12 min" / "menos de 1 min" */
export function formatRemaining(ms: number): string {
  if (ms < 60_000) return "menos de 1 min";
  const totalMin = Math.ceil(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return `${h} h ${String(m).padStart(2, "0")} min`;
}
