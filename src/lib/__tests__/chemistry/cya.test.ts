import { describe, it, expect } from "vitest";
import { calcDosages, cyaFromApplication, estimateCya } from "@/lib/chemistry";
import { TRICHLOR_CYA_PER_PPM_CL, DICHLOR_CYA_PER_PPM_CL } from "@/lib/chemistry/constants";
import { m } from "./helpers";

const app = (o: Partial<Parameters<typeof cyaFromApplication>[0]> = {}) => ({
  quantity_used: 100,
  unit: "g",
  applied_at: "2026-11-20T10:00:00Z",
  catalog_key: "tricloro",
  concentration: 90,
  ...o,
});

describe("cyaFromApplication", () => {
  it("ida e volta: a dose de tricloro para Δ ppm devolve ≈ Δ × 0,607 de CYA", () => {
    const [rec] = calcDosages(m({ chlorine: 0.5, cya: 30 }), 50_000);
    const delta = Number(rec.details!.inputs["Δ cloro livre (ppm)"]);
    expect(delta).toBeGreaterThan(0);
    const cya = cyaFromApplication(app({ quantity_used: rec.amount }), 50_000)!;
    // amount é arredondado para cima (ceil): tolerância de 1 g
    expect(cya).toBeCloseTo(delta * TRICHLOR_CYA_PER_PPM_CL, 1);
  });

  it("estoque em kg é convertido para g", () => {
    const g = cyaFromApplication(app({ quantity_used: 100, unit: "g" }), 50_000)!;
    const kg = cyaFromApplication(app({ quantity_used: 0.1, unit: "kg" }), 50_000)!;
    expect(kg).toBeCloseTo(g, 6);
  });

  it("100 g de tricloro 90% em 50 m³ → 1,8 ppm de cloro → ~1,09 ppm de CYA", () => {
    expect(cyaFromApplication(app(), 50_000)).toBeCloseTo(1.8 * TRICHLOR_CYA_PER_PPM_CL, 3);
  });

  it("dicloro usa o fator próprio; estabilizante soma 1 ppm por g/m³", () => {
    expect(cyaFromApplication(app({ catalog_key: "dicloro", concentration: 56 }), 50_000)).toBeCloseTo(
      ((100 * 0.56) / 50) * DICHLOR_CYA_PER_PPM_CL,
      3
    );
    expect(cyaFromApplication(app({ catalog_key: "acido_cianurico", concentration: 100 }), 50_000)).toBeCloseTo(2, 6);
  });

  it("produtos sem CYA ou sem vínculo → null", () => {
    expect(cyaFromApplication(app({ catalog_key: "hipoclorito_calcio" }), 50_000)).toBeNull();
    expect(cyaFromApplication(app({ catalog_key: null }), 50_000)).toBeNull();
  });

  it("unidade incompatível (ml de produto sólido) → NaN (contabilizado como ignorado)", () => {
    expect(cyaFromApplication(app({ unit: "ml" }), 50_000)).toBeNaN();
  });

  it("sem concentração usa o valor típico do produto de referência", () => {
    expect(cyaFromApplication(app({ concentration: null }), 50_000)).toBeCloseTo(
      cyaFromApplication(app({ concentration: 90 }), 50_000)!,
      6
    );
  });
});

describe("estimateCya", () => {
  it("soma só as aplicações depois da última medição de CYA", () => {
    const e = estimateCya({
      lastCya: { value: 30, measured_at: "2026-11-15T00:00:00Z" },
      applications: [
        app({ applied_at: "2026-11-10T00:00:00Z" }), // antes: ignorada
        app({ applied_at: "2026-11-20T00:00:00Z" }),
        app({ applied_at: "2026-11-25T00:00:00Z" }),
        app({ catalog_key: "hipoclorito_calcio", applied_at: "2026-11-26T00:00:00Z" }),
      ],
      volumeLiters: 50_000,
    });
    expect(e.contributions).toHaveLength(2);
    expect(e.added).toBeCloseTo(2.2, 1);
    expect(e.estimated).toBeCloseTo(32.2, 1);
    expect(e.baseline).toBe(30);
  });

  it("sem medição de CYA: o estimado é o mínimo adicionado e há premissa explícita", () => {
    const e = estimateCya({ lastCya: null, applications: [app()], volumeLiters: 50_000 });
    expect(e.baseline).toBeNull();
    expect(e.estimated).toBe(e.added);
    expect(e.assumptions[0]).toMatch(/nunca foi medido/);
  });

  it("conta as aplicações que não puderam ser convertidas", () => {
    const e = estimateCya({ lastCya: null, applications: [app({ unit: "L" })], volumeLiters: 50_000 });
    expect(e.skipped).toBe(1);
    expect(e.added).toBe(0);
  });
});
