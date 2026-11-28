import { describe, it, expect } from "vitest";
import { TREES, buildContext, isFresh, runDiagnosis, type DiagnosisResult } from "@/lib/diagnosis";
import { m } from "../chemistry/helpers";

const NOW = new Date("2026-11-28T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

function done(outcome: ReturnType<typeof runDiagnosis>): DiagnosisResult {
  if (outcome.status !== "done") throw new Error(`pergunta pendente: ${outcome.question.id}`);
  return outcome.result;
}

describe("isFresh", () => {
  it("< 24 h é recente; ≥ 24 h ou futura não", () => {
    expect(isFresh(m({ measured_at: hoursAgo(23) }), NOW)).toBe(true);
    expect(isFresh(m({ measured_at: hoursAgo(24) }), NOW)).toBe(false);
    expect(isFresh(m({ measured_at: hoursAgo(-1) }), NOW)).toBe(false);
    expect(isFresh(null, NOW)).toBe(false);
  });
});

describe("água verde", () => {
  it("sem medição recente: pede medições e as causas ficam como prováveis", () => {
    const ctx = buildContext(m({ measured_at: hoursAgo(48), chlorine: 0 }), NOW);
    const first = runDiagnosis(TREES.green, ctx, {});
    expect(first).toMatchObject({ status: "question", question: { id: "green_filtration" } });
    const r = done(runDiagnosis(TREES.green, ctx, { green_filtration: false }));
    expect(r.missing).toContain("Medição das últimas 24 h");
    expect(r.causes.every((c) => c.confidence === "provavel")).toBe(true);
    expect(r.usePlan).toBe(true);
  });

  it("cloro baixo com CYA medido: sanitização insuficiente confirmada", () => {
    const ctx = buildContext(m({ measured_at: hoursAgo(2), chlorine: 0.2, cya: 40 }), NOW);
    const r = done(runDiagnosis(TREES.green, ctx, { green_filtration: false }));
    expect(r.causes[0]).toMatchObject({ confidence: "confirmado" });
    expect(r.causes[0].text).toMatch(/3 mg\/L/); // 7,5% de 40 = 3
  });

  it("pH fora da faixa: corrigir pH primeiro (plano)", () => {
    const ctx = buildContext(m({ measured_at: hoursAgo(1), ph: 8.2, chlorine: 2 }), NOW);
    const r = done(runDiagnosis(TREES.green, ctx, { green_filtration: true }));
    expect(r.actions[0]).toMatch(/pH primeiro/);
    expect(r.causes.map((c) => c.text)).toContain("Filtração insuficiente");
  });

  it("CYA alto: recomenda cloro não estabilizado", () => {
    const ctx = buildContext(m({ measured_at: hoursAgo(1), chlorine: 0.5, cya: 90 }), NOW);
    const r = done(runDiagnosis(TREES.green, ctx, { green_filtration: false }));
    expect(r.actions.some((a) => /NÃO estabilizado/.test(a))).toBe(true);
  });
});

describe("turva / metais", () => {
  it("suspeita de metais sem teste: proíbe choque e pede o teste", () => {
    const ctx = buildContext(m({ measured_at: hoursAgo(1) }), NOW);
    const r = done(
      runDiagnosis(TREES.cloudy, ctx, { cloudy_metal_signs: true, cloudy_metal_test: false, cloudy_filter: false })
    );
    expect(r.noShock).toBe(true);
    expect(r.measure).toContain("Teste de metais (ferro, cobre, manganês)");
    expect(r.alerts.some((a) => /NÃO faça cloração de choque/.test(a))).toBe(true);
  });

  it("metais confirmados: sequestrante antes de oxidar", () => {
    const ctx = buildContext(null, NOW);
    const r = done(
      runDiagnosis(TREES.cloudy, ctx, { cloudy_metal_signs: true, cloudy_metal_test: true, cloudy_metal_positive: true })
    );
    expect(r.causes[0].confidence).toBe("confirmado");
    expect(r.actions[0]).toMatch(/sequestrante/);
  });

  it("filtro saturado: retrolavar com alerta da válvula", () => {
    const ctx = buildContext(m({ measured_at: hoursAgo(1) }), NOW);
    const r = done(runDiagnosis(TREES.cloudy, ctx, { cloudy_metal_signs: false, cloudy_filter: true }));
    expect(r.alerts).toContain("SEMPRE DESLIGUE A BOMBA ANTES DE ALTERAR A POSIÇÃO DA VÁLVULA SELETORA.");
  });

  it("água equilibrada e filtro ok: clarificante", () => {
    const ctx = buildContext(m({ measured_at: hoursAgo(1) }), NOW);
    const r = done(runDiagnosis(TREES.cloudy, ctx, { cloudy_metal_signs: false, cloudy_filter: false }));
    expect(r.actions[0]).toMatch(/clarificante/);
    expect(r.usePlan).toBe(false);
  });
});

describe("cheiro de cloro / irritação", () => {
  it("sem cloro total: não confirma cloraminas e pede CT", () => {
    const ctx = buildContext(m({ measured_at: hoursAgo(1) }), NOW);
    const r = done(runDiagnosis(TREES.chlorine_smell, ctx, {}));
    expect(r.missing[0]).toMatch(/Cloro total/);
    expect(r.causes.some((c) => /Cloraminas/.test(c.text))).toBe(false);
  });

  it("CC acima do limite: cloraminas confirmadas, sem dose de supercloração", () => {
    const ctx = buildContext(m({ measured_at: hoursAgo(1), chlorine: 1, total_chlorine: 2 }), NOW);
    const r = done(runDiagnosis(TREES.chlorine_smell, ctx, {}));
    expect(r.causes[0]).toMatchObject({ confidence: "confirmado" });
    expect(r.causes[0].text).toMatch(/Cloraminas/);
    expect(r.actions.some((a) => /não calcula/.test(a))).toBe(true);
  });

  it("CC ok e pH fora: irritação por pH", () => {
    const ctx = buildContext(m({ measured_at: hoursAgo(1), ph: 8, chlorine: 1.5, total_chlorine: 1.6 }), NOW);
    const r = done(runDiagnosis(TREES.chlorine_smell, ctx, {}));
    expect(r.causes[0].text).toMatch(/pH/);
    expect(r.usePlan).toBe(true);
  });
});

describe("oleosidade", () => {
  it("checklist sem dose, adaptado ao revestimento", () => {
    const r = done(runDiagnosis(TREES.oily, buildContext(null, NOW, "vinil"), {}));
    expect(r.actions.some((a) => /vinil/.test(a))).toBe(true);
    expect(r.usePlan).toBe(false);
  });
});
