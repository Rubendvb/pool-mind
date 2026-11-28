import { describe, it, expect } from "vitest";
import { acidDemand, sodaAshDemand, isCarbonateError } from "../../chemistry/carbonate";

function ok(r: ReturnType<typeof acidDemand>) {
  if (isCarbonateError(r)) throw new Error(r.error);
  return r;
}

describe("acidDemand", () => {
  it("pH 7,8 → 7,4 com TA 100 e sem CYA → ~0,102 mmol/L", () => {
    const r = ok(acidDemand(7.8, 7.4, 100));
    expect(r.mmolPerL).toBeCloseTo(0.1022, 3);
    // 1 mmol/L de ácido consome 50 ppm de alcalinidade
    expect(r.taAfter).toBeCloseTo(100 - 0.1022 * 50.045, 1);
  });

  it("mais alcalinidade exige mais ácido (efeito tampão)", () => {
    const low = ok(acidDemand(7.8, 7.4, 60)).mmolPerL;
    const mid = ok(acidDemand(7.8, 7.4, 100)).mmolPerL;
    const high = ok(acidDemand(7.8, 7.4, 150)).mmolPerL;
    expect(low).toBeLessThan(mid);
    expect(mid).toBeLessThan(high);
  });

  it("estabilizante aumenta a demanda (tampão do cianurato)", () => {
    expect(ok(acidDemand(7.8, 7.4, 100, 40)).mmolPerL).toBeGreaterThan(ok(acidDemand(7.8, 7.4, 100, 0)).mmolPerL);
  });

  it("alvo igual ou acima do pH atual → dose zero", () => {
    expect(ok(acidDemand(7.4, 7.4, 100)).mmolPerL).toBe(0);
    expect(ok(acidDemand(7.2, 7.4, 100)).mmolPerL).toBe(0);
  });

  it("alcalinidade zero → erro LOW_ALKALINITY (não chuta número)", () => {
    expect(acidDemand(7.8, 7.4, 0)).toEqual({ error: "LOW_ALKALINITY" });
  });

  it("entrada inválida → erro", () => {
    expect(acidDemand(NaN, 7.4, 100)).toEqual({ error: "INVALID_INPUT" });
    expect(acidDemand(7.8, 7.4, -5)).toEqual({ error: "INVALID_INPUT" });
  });
});

describe("sodaAshDemand", () => {
  it("pH 7,0 → 7,4 com TA 100 → ~0,23 mmol/L e eleva a alcalinidade", () => {
    const r = ok(sodaAshDemand(7.0, 7.4, 100));
    expect(r.mmolPerL).toBeCloseTo(0.2304, 3);
    expect(r.taAfter).toBeGreaterThan(100);
  });

  it("mais alcalinidade exige mais barrilha", () => {
    expect(ok(sodaAshDemand(7.0, 7.4, 60)).mmolPerL).toBeLessThan(ok(sodaAshDemand(7.0, 7.4, 100)).mmolPerL);
  });

  it("alvo abaixo do pH atual → dose zero", () => {
    expect(ok(sodaAshDemand(7.6, 7.4, 100)).mmolPerL).toBe(0);
  });
});
