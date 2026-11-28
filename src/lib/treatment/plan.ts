import type { DosageEffect, DosageRecommendation } from "@/types";

// ─── Treatment plan ─────────────────────────────────────────────────────────
// Turns the engine's ordered recommendations into a step-by-step plan and decides,
// from the step history and the clock, which step is released. Pure functions:
// the server action enforces the same rule before recording anything.

/**
 * Wait after a step when the source gives no timing (manufacturer rule, product
 * formula): referência — validar.
 */
export const DEFAULT_STEP_INTERVAL_MIN = 120;

/**
 * Minimum interval between an acid and a chlorine step, whatever the source says:
 * acid + chlorine can release chlorine gas (safety rule §6). Referência — validar.
 */
export const ACID_CHLORINE_MIN_INTERVAL_MIN = 240;

const ACID_EFFECTS = new Set<DosageEffect>(["ph_down", "alkalinity_down"]);
const CHLORINE_EFFECTS = new Set<DosageEffect>(["chlorine"]);

export type StepAction = "add" | "reduce";
export type StepStatus = "pending" | "done" | "skipped";

export interface PlanStepDraft {
  position: number;
  effect: DosageEffect | null;
  action: StepAction;
  product_name: string;
  product_id: string | null;
  amount: number;
  unit: string;
  blocked_reason: string | null;
  note: string | null;
  /** Minutes to wait after this step is done before the next one is released */
  wait_minutes: number;
  /** The dose depends on a projected value: measure again before applying */
  requires_retest: boolean;
  recommendation: DosageRecommendation;
}

/** Wait after a recommendation is applied, in minutes */
export function stepWaitMinutes(rec: DosageRecommendation): number {
  if (rec.action !== "add" || rec.blockedReason || rec.amount <= 0) return 0;
  const hours = rec.details?.retestAfterHours;
  return hours !== undefined && hours > 0 ? Math.round(hours * 60) : DEFAULT_STEP_INTERVAL_MIN;
}

export function buildPlanSteps(recs: DosageRecommendation[]): PlanStepDraft[] {
  return recs
    .filter((r) => r.action === "add" || r.action === "reduce")
    .map((r, i) => ({
      position: i + 1,
      effect: r.effect ?? null,
      action: r.action as StepAction,
      product_name: r.product,
      product_id: r.productId ?? null,
      amount: r.amount,
      unit: r.unit,
      blocked_reason: r.blockedReason ?? null,
      note: r.note ?? null,
      wait_minutes: stepWaitMinutes(r),
      requires_retest: r.requiresRetest === true,
      recommendation: r,
    }));
}

// ─── Release rule ───────────────────────────────────────────────────────────

export interface StepLike {
  id: string;
  position: number;
  effect: string | null;
  action: StepAction;
  amount: number;
  blocked_reason: string | null;
  status: StepStatus;
  finished_at: string | null;
  wait_minutes: number;
  requires_retest: boolean;
}

export type StepState =
  | { kind: "done" }
  | { kind: "skipped" }
  | { kind: "locked" }
  | { kind: "waiting"; releasesAt: string; reason: string }
  /** Projected dose and no newer measurement yet: measure the water */
  | { kind: "needs_retest" }
  /** Projected dose and a newer measurement exists: the plan must be recalculated */
  | { kind: "needs_update" }
  | { kind: "ready" };

/** A step finished in an earlier plan of the same pool (only the safety floor carries over) */
export interface CarryOverStep {
  effect: string | null;
  finished_at: string;
}

const MINUTE = 60_000;

function isAcidChlorinePair(a: string | null, b: string | null): boolean {
  return (
    (ACID_EFFECTS.has(a as DosageEffect) && CHLORINE_EFFECTS.has(b as DosageEffect)) ||
    (CHLORINE_EFFECTS.has(a as DosageEffect) && ACID_EFFECTS.has(b as DosageEffect))
  );
}

/** Minimum wait between a finished step `a` and the next step `b` */
function pairWaitMinutes(a: StepLike, b: StepLike): number {
  let wait = a.wait_minutes;
  if (isAcidChlorinePair(a.effect, b.effect)) wait = Math.max(wait, ACID_CHLORINE_MIN_INTERVAL_MIN);
  return wait;
}

/**
 * State of every step at `now`. Only the first pending step can be released:
 * - it waits for each earlier *done* step's interval (skipped steps applied nothing);
 * - the acid ↔ chlorine safety floor also applies to steps done in earlier plans of the
 *   same pool (`carryOver`), so cancelling/recreating a plan can't bypass it;
 * - a step whose dose was estimated from a projected value is never applied as is: it
 *   needs a new measurement, and then the plan must be recalculated.
 */
export function stepStates(
  steps: StepLike[],
  now: Date,
  lastMeasurementAt: string | null,
  carryOver: CarryOverStep[] = []
): Map<string, StepState> {
  const sorted = [...steps].sort((a, b) => a.position - b.position);
  const states = new Map<string, StepState>();
  let currentFound = false;

  for (let i = 0; i < sorted.length; i++) {
    const step = sorted[i];
    if (step.status === "done") {
      states.set(step.id, { kind: "done" });
      continue;
    }
    if (step.status === "skipped") {
      states.set(step.id, { kind: "skipped" });
      continue;
    }
    if (currentFound) {
      states.set(step.id, { kind: "locked" });
      continue;
    }
    currentFound = true;

    const previous = sorted.slice(0, i);
    let releasesAt = 0;
    let reason = "";
    for (const prev of previous) {
      if (prev.status !== "done" || !prev.finished_at) continue;
      const wait = pairWaitMinutes(prev, step);
      const at = new Date(prev.finished_at).getTime() + wait * MINUTE;
      if (at > releasesAt) {
        releasesAt = at;
        reason =
          wait === ACID_CHLORINE_MIN_INTERVAL_MIN && wait > prev.wait_minutes
            ? "Intervalo de segurança entre ácido e cloro"
            : "Recirculação da etapa anterior";
      }
    }

    for (const prev of carryOver) {
      if (!isAcidChlorinePair(prev.effect, step.effect)) continue;
      const at = new Date(prev.finished_at).getTime() + ACID_CHLORINE_MIN_INTERVAL_MIN * MINUTE;
      if (at > releasesAt) {
        releasesAt = at;
        reason = "Intervalo de segurança entre ácido e cloro (plano anterior)";
      }
    }

    if (releasesAt > now.getTime()) {
      states.set(step.id, { kind: "waiting", releasesAt: new Date(releasesAt).toISOString(), reason });
      continue;
    }

    if (step.requires_retest) {
      const lastFinished = previous.reduce(
        (max, p) => (p.finished_at ? Math.max(max, new Date(p.finished_at).getTime()) : max),
        0
      );
      const measured = lastMeasurementAt ? new Date(lastMeasurementAt).getTime() : 0;
      states.set(step.id, { kind: lastFinished > 0 && measured > lastFinished ? "needs_update" : "needs_retest" });
      continue;
    }

    states.set(step.id, { kind: "ready" });
  }

  return states;
}

/** True when every step is done or skipped */
export function isPlanFinished(steps: Pick<StepLike, "status">[]): boolean {
  return steps.length > 0 && steps.every((s) => s.status !== "pending");
}

/** A step can only be applied with stock debit when it has a positive, unblocked dose */
export function canApply(step: Pick<StepLike, "action" | "amount" | "blocked_reason">): boolean {
  return step.action === "add" && step.amount > 0 && !step.blocked_reason;
}

/** Window in which steps of earlier plans still matter (acid ↔ chlorine floor) */
export const CARRY_OVER_WINDOW_MIN = ACID_CHLORINE_MIN_INTERVAL_MIN;
