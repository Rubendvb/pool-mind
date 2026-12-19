// ─── Manufacturer dose tables ──────────────────────────────────────────────
// A label table maps the measured value to a dose per reference volume, e.g.
// alkalinity increaser (Hidroazul): TA 0 → 204 g, 10 → 187 g … 70 → 85 g per 1000 L.
// The dose is linearly interpolated between the two surrounding points. Outside
// the table, linear extrapolation along the edge segment is allowed for at most
// one segment width (e.g. up to TA 80 for the table above); farther than that
// the engine refuses to guess.

export interface DoseTablePoint {
  /** Measured value (ppm, mg/L or pH) */
  reading: number;
  /** Dose per reference volume, in the rule's unit */
  amount: number;
}

export const DOSE_TABLE_MIN_POINTS = 2;
export const DOSE_TABLE_MAX_POINTS = 30;

export type DoseTableResult =
  | { ok: true; amount: number; extrapolated: boolean }
  | { ok: false; error: "OUT_OF_RANGE" };

/** Points sorted by reading. Assumes a validated table (≥ 2 points, distinct readings). */
export function sortDoseTable(points: DoseTablePoint[]): DoseTablePoint[] {
  return [...points].sort((a, b) => a.reading - b.reading);
}

export function interpolateDoseTable(points: DoseTablePoint[], reading: number): DoseTableResult {
  // A non-finite reading matches no segment and used to fall through to the last dose
  if (!Number.isFinite(reading)) return { ok: false, error: "OUT_OF_RANGE" };
  const t = sortDoseTable(points);
  const first = t[0];
  const last = t[t.length - 1];

  const along = (a: DoseTablePoint, b: DoseTablePoint) =>
    a.amount + ((reading - a.reading) / (b.reading - a.reading)) * (b.amount - a.amount);

  if (reading < first.reading) {
    const [a, b] = [t[0], t[1]];
    if (first.reading - reading > b.reading - a.reading) return { ok: false, error: "OUT_OF_RANGE" };
    return { ok: true, amount: Math.max(0, along(a, b)), extrapolated: true };
  }
  if (reading > last.reading) {
    const [a, b] = [t[t.length - 2], t[t.length - 1]];
    if (reading - last.reading > b.reading - a.reading) return { ok: false, error: "OUT_OF_RANGE" };
    return { ok: true, amount: Math.max(0, along(a, b)), extrapolated: true };
  }
  for (let i = 0; i < t.length - 1; i++) {
    const [a, b] = [t[i], t[i + 1]];
    if (reading >= a.reading && reading <= b.reading) {
      return { ok: true, amount: Math.max(0, along(a, b)), extrapolated: false };
    }
  }
  return { ok: true, amount: last.amount, extrapolated: false };
}

// ─── Text parsing (paste from the label / site) ─────────────────────────────
// One point per line: "<leitura> <quantidade>", separated by tab, spaces or ";".
// Units after the number ("204g", "7,2 ml") and header lines are ignored.

const NUMBER_RE = /-?\d+(?:[.,]\d+)?/g;

export type ParsedDoseTable = { ok: true; points: DoseTablePoint[] } | { ok: false; error: string };

export function parseDoseTableText(text: string): ParsedDoseTable {
  const points: DoseTablePoint[] = [];
  for (const line of text.split(/\r?\n/)) {
    const nums = line.match(NUMBER_RE);
    if (!nums || nums.length < 2) continue; // header or blank line
    const [reading, amount] = nums.slice(0, 2).map((n) => Number(n.replace(",", ".")));
    points.push({ reading, amount });
  }
  return validateDoseTable(points);
}

export function validateDoseTable(points: DoseTablePoint[]): ParsedDoseTable {
  if (points.length < DOSE_TABLE_MIN_POINTS) {
    return { ok: false, error: `Tabela: informe pelo menos ${DOSE_TABLE_MIN_POINTS} linhas (leitura e quantidade)` };
  }
  if (points.length > DOSE_TABLE_MAX_POINTS) {
    return { ok: false, error: `Tabela: no máximo ${DOSE_TABLE_MAX_POINTS} linhas` };
  }
  for (const p of points) {
    if (!Number.isFinite(p.reading) || !Number.isFinite(p.amount)) {
      return { ok: false, error: "Tabela: valores inválidos" };
    }
    if (p.reading < 0 || p.amount < 0) {
      return { ok: false, error: "Tabela: leitura e quantidade não podem ser negativas" };
    }
  }
  const sorted = sortDoseTable(points);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].reading === sorted[i - 1].reading) {
      return { ok: false, error: `Tabela: a leitura ${sorted[i].reading} aparece mais de uma vez` };
    }
  }
  if (!sorted.some((p) => p.amount > 0)) {
    return { ok: false, error: "Tabela: pelo menos uma quantidade deve ser maior que zero" };
  }
  return { ok: true, points: sorted };
}
