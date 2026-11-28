import { describe, it, expect } from "vitest";
import type { DosageRecommendation } from "@/types";
import { calcDosages } from "@/lib/chemistry";
import {
  ACID_CHLORINE_MIN_INTERVAL_MIN,
  DEFAULT_STEP_INTERVAL_MIN,
  buildPlanSteps,
  canApply,
  isPlanFinished,
  stepStates,
  stepWaitMinutes,
  type StepLike,
} from "../../treatment/plan";
import { m } from "../chemistry/helpers";

const T0 = new Date("2026-11-28T10:00:00Z");
const min = (n: number) => new Date(T0.getTime() + n * 60_000);

function step(overrides: Partial<StepLike> & { id: string; position: number }): StepLike {
  return {
    effect: null,
    action: "add",
    amount: 100,
    blocked_reason: null,
    status: "pending",
    finished_at: null,
    wait_minutes: 60,
    requires_retest: false,
    ...overrides,
  };
}

describe("buildPlanSteps", () => {
  it("TA baixa + pH baixo: etapas na ordem e pH exige remedição (TA projetada)", () => {
    const recs = calcDosages(m({ alkalinity: 50, ph: 6.8 }), 50_000);
    const steps = buildPlanSteps(recs);
    expect(steps.map((s) => s.effect)).toEqual(["alkalinity_up", "ph_up"]);
    expect(steps.map((s) => s.position)).toEqual([1, 2]);
    expect(steps[0].requires_retest).toBe(false);
    expect(steps[1].requires_retest).toBe(true);
    // bicarbonato: retestAfterHours = 6
    expect(steps[0].wait_minutes).toBe(360);
    expect(steps[0].recommendation).toBe(recs[0]);
  });

  it("pH com TA medida (sem projeção) não exige remedição", () => {
    const steps = buildPlanSteps(calcDosages(m({ ph: 7.9 }), 50_000));
    expect(steps).toHaveLength(1);
    expect(steps[0].effect).toBe("ph_down");
    expect(steps[0].requires_retest).toBe(false);
  });

  it("etapas de redução e bloqueadas não têm espera", () => {
    const steps = buildPlanSteps(calcDosages(m({ chlorine: 8 }), 50_000));
    expect(steps[0].action).toBe("reduce");
    expect(steps[0].wait_minutes).toBe(0);
  });
});

describe("stepWaitMinutes", () => {
  const base: DosageRecommendation = { product: "X", amount: 10, unit: "g", action: "add", priority: "soon" };
  it("sem retestAfterHours (regra do fabricante) usa o padrão", () => {
    expect(stepWaitMinutes(base)).toBe(DEFAULT_STEP_INTERVAL_MIN);
  });
  it("bloqueada ou quantidade zero → 0", () => {
    expect(stepWaitMinutes({ ...base, amount: 0, blockedReason: "x" })).toBe(0);
  });
});

describe("stepStates", () => {
  it("primeira etapa pendente fica liberada; as seguintes, bloqueadas", () => {
    const s = stepStates([step({ id: "a", position: 1 }), step({ id: "b", position: 2 })], T0, null);
    expect(s.get("a")).toEqual({ kind: "ready" });
    expect(s.get("b")).toEqual({ kind: "locked" });
  });

  it("aguarda o intervalo da etapa anterior concluída", () => {
    const steps = [
      step({ id: "a", position: 1, status: "done", finished_at: T0.toISOString(), wait_minutes: 60 }),
      step({ id: "b", position: 2 }),
    ];
    const waiting = stepStates(steps, min(30), null).get("b");
    expect(waiting).toMatchObject({ kind: "waiting", releasesAt: min(60).toISOString() });
    expect(stepStates(steps, min(60), null).get("b")).toEqual({ kind: "ready" });
  });

  it("etapa pulada não impõe espera", () => {
    const steps = [
      step({ id: "a", position: 1, status: "skipped", finished_at: T0.toISOString(), wait_minutes: 360 }),
      step({ id: "b", position: 2 }),
    ];
    expect(stepStates(steps, min(1), null).get("b")).toEqual({ kind: "ready" });
  });

  it("espera de uma etapa concluída vale mesmo com uma pulada no meio", () => {
    const steps = [
      step({ id: "a", position: 1, status: "done", finished_at: T0.toISOString(), wait_minutes: 120 }),
      step({ id: "b", position: 2, status: "skipped", finished_at: min(5).toISOString() }),
      step({ id: "c", position: 3 }),
    ];
    expect(stepStates(steps, min(60), null).get("c")).toMatchObject({ kind: "waiting" });
  });

  it("ácido → cloro: intervalo mínimo de segurança, mesmo com espera menor na fonte", () => {
    const steps = [
      step({ id: "a", position: 1, effect: "ph_down", status: "done", finished_at: T0.toISOString(), wait_minutes: 30 }),
      step({ id: "b", position: 2, effect: "chlorine" }),
    ];
    const s = stepStates(steps, min(60), null).get("b");
    expect(s).toMatchObject({
      kind: "waiting",
      releasesAt: min(ACID_CHLORINE_MIN_INTERVAL_MIN).toISOString(),
      reason: "Intervalo de segurança entre ácido e cloro",
    });
  });

  it("dose com valor projetado nunca fica liberada: pede medição e depois atualização do plano", () => {
    const steps = [
      step({ id: "a", position: 1, status: "done", finished_at: T0.toISOString(), wait_minutes: 0 }),
      step({ id: "b", position: 2, requires_retest: true }),
    ];
    expect(stepStates(steps, min(10), min(-60).toISOString()).get("b")).toEqual({ kind: "needs_retest" });
    expect(stepStates(steps, min(10), null).get("b")).toEqual({ kind: "needs_retest" });
    expect(stepStates(steps, min(10), min(5).toISOString()).get("b")).toEqual({ kind: "needs_update" });
  });

  it("etapa 1 pulada: a dose projetada da etapa 2 também exige atualização", () => {
    const steps = [
      step({ id: "a", position: 1, status: "skipped", finished_at: T0.toISOString() }),
      step({ id: "b", position: 2, requires_retest: true }),
    ];
    expect(stepStates(steps, min(1), null).get("b")).toEqual({ kind: "needs_retest" });
  });

  it("ácido feito em um plano anterior: cloro do plano novo espera o intervalo de segurança", () => {
    const steps = [step({ id: "c", position: 1, effect: "chlorine" })];
    const carry = [{ effect: "ph_down", finished_at: T0.toISOString() }];
    expect(stepStates(steps, min(10), null, carry).get("c")).toMatchObject({
      kind: "waiting",
      releasesAt: min(ACID_CHLORINE_MIN_INTERVAL_MIN).toISOString(),
    });
    expect(stepStates(steps, min(ACID_CHLORINE_MIN_INTERVAL_MIN), null, carry).get("c")).toEqual({ kind: "ready" });
  });

  it("plano anterior só transmite o intervalo ácido↔cloro (não a espera longa de outros produtos)", () => {
    const steps = [step({ id: "c", position: 1, effect: "chlorine" })];
    const carry = [{ effect: "stabilizer", finished_at: T0.toISOString() }];
    expect(stepStates(steps, min(10), null, carry).get("c")).toEqual({ kind: "ready" });
  });

  it("o tempo de espera vem antes da remedição", () => {
    const steps = [
      step({ id: "a", position: 1, status: "done", finished_at: T0.toISOString(), wait_minutes: 120 }),
      step({ id: "b", position: 2, requires_retest: true }),
    ];
    expect(stepStates(steps, min(30), min(20).toISOString()).get("b")).toMatchObject({ kind: "waiting" });
  });
});

describe("helpers", () => {
  it("isPlanFinished", () => {
    expect(isPlanFinished([])).toBe(false);
    expect(isPlanFinished([{ status: "done" }, { status: "skipped" }])).toBe(true);
    expect(isPlanFinished([{ status: "done" }, { status: "pending" }])).toBe(false);
  });
  it("canApply só com dose positiva e não bloqueada", () => {
    expect(canApply({ action: "add", amount: 10, blocked_reason: null })).toBe(true);
    expect(canApply({ action: "add", amount: 0, blocked_reason: "x" })).toBe(false);
    expect(canApply({ action: "reduce", amount: 0, blocked_reason: null })).toBe(false);
  });
});
