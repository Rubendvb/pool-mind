import { describe, expect, it } from "vitest";
import { calcLsi, lsiStatus, resolveRanges, TYPICAL_TDS } from "@/lib/chemistry";

// Hand-computed with pHs = (9.3 + A + B) − (C + D), TDS 1000 → A = 0.2:
//   B = −13.12·log10(T + 273) + 34.55, C = log10(Ca) − 0.4, D = log10(alk)
describe("calcLsi", () => {
  it("matches hand-computed cases", () => {
    // B = 2.0883, C = 1.9979, D = 2 → pHs = 7.5904
    const balanced = calcLsi({ ph: 7.5, alkalinity: 100, hardness: 250, temperature: 25 });
    expect(balanced).toMatchObject({ ok: true, value: -0.09, status: "balanced" });

    // B = 1.9935, C = 2.2021, D = 2.0792 → pHs = 7.2123
    const scaling = calcLsi({ ph: 7.8, alkalinity: 120, hardness: 400, temperature: 30 });
    expect(scaling).toMatchObject({ ok: true, value: 0.59, status: "scaling" });

    // B = 2.1847, C = 1.6, D = 1.7782 → pHs = 8.3066
    const corrosive = calcLsi({ ph: 7.0, alkalinity: 60, hardness: 100, temperature: 20 });
    expect(corrosive).toMatchObject({ ok: true, value: -1.31, status: "corrosive" });
  });

  it("never guesses missing hardness or temperature", () => {
    expect(calcLsi({ ph: 7.5, alkalinity: 100, hardness: null, temperature: 25 })).toEqual({ ok: false, missing: ["hardness"] });
    expect(calcLsi({ ph: 7.5, alkalinity: 100, hardness: 250, temperature: null })).toEqual({ ok: false, missing: ["temperature"] });
    expect(calcLsi({ ph: 7.5, alkalinity: 100, hardness: null })).toEqual({ ok: false, missing: ["hardness", "temperature"] });
  });

  it("uses carbonate alkalinity: CYA lowers the index", () => {
    const base = { ph: 7.5, alkalinity: 100, hardness: 250, temperature: 25 };
    const without = calcLsi(base);
    const withCya = calcLsi({ ...base, cya: 50 });
    if (!without.ok || !withCya.ok) throw new Error("expected results");
    expect(withCya.value).toBeLessThan(without.value);
    // ~15.6 ppm of the 100 is cyanurate at pH 7.5 → D = log10(84.4)
    expect(withCya.value).toBeCloseTo(-0.16, 2);
  });

  it("refuses when CYA leaves no carbonate alkalinity", () => {
    expect(calcLsi({ ph: 7.8, alkalinity: 20, hardness: 250, temperature: 25, cya: 100 })).toMatchObject({
      ok: false,
      reason: "LOW_CARBONATE_ALKALINITY",
    });
  });

  it("states its assumptions", () => {
    const r = calcLsi({ ph: 7.5, alkalinity: 100, hardness: 250, temperature: 25 });
    if (!r.ok) throw new Error("expected a result");
    expect(r.details.assumptions.join(" ")).toContain(`${TYPICAL_TDS} mg/L`);
    expect(r.details.assumptions.join(" ")).toContain("Sem CYA medido");
  });
});

describe("lsiStatus", () => {
  it("counts the limits as balanced", () => {
    expect(lsiStatus(-0.3)).toBe("balanced");
    expect(lsiStatus(0.3)).toBe("balanced");
    expect(lsiStatus(-0.31)).toBe("corrosive");
    expect(lsiStatus(0.31)).toBe("scaling");
  });
});

// Pins how the LSI band and the parameter ranges fit together (pH 7.4, TA 100, CYA 40,
// mid-range hardness). Masonry in range is balanced; vinyl/fibra, with less calcium,
// reads slightly corrosive in cooler water — LsiCard softens that message for them.
describe("calcLsi with mid-range parameters", () => {
  const at = (poolType: "vinil" | "alvenaria", temperature: number) => {
    const { min, max } = resolveRanges({ poolType }).hardness;
    const r = calcLsi({ ph: 7.4, alkalinity: 100, hardness: (min + max) / 2, temperature, cya: 40 });
    if (!r.ok) throw new Error("expected a result");
    return r;
  };

  it("masonry stays balanced from 20 to 30 °C", () => {
    expect(at("alvenaria", 20).status).toBe("balanced");
    expect(at("alvenaria", 30).status).toBe("balanced");
  });

  it("vinyl crosses into corrosive below ~27 °C", () => {
    expect(at("vinil", 26).value).toBe(-0.32);
    expect(at("vinil", 28).status).toBe("balanced");
  });
});
