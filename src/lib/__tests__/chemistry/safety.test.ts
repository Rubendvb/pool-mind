import { describe, it, expect } from "vitest";
import { partialDrainPercent, stabilizerWarnings } from "../../chemistry/safety";

describe("partialDrainPercent", () => {
  it("CYA 100 → 50: trocar 50%", () => {
    expect(partialDrainPercent(100, 50)).toBe(50);
  });
  it("CYA 80 → 50: trocar 38% (arredonda para cima)", () => {
    expect(partialDrainPercent(80, 50)).toBe(38);
  });
  it("já abaixo do alvo → 0", () => {
    expect(partialDrainPercent(40, 50)).toBe(0);
  });
});

describe("stabilizerWarnings", () => {
  const stabilized = { stabilized: true };

  it("produto não estabilizado → sem alerta", () => {
    expect(stabilizerWarnings({ stabilized: false }, 2, 40, 80)).toEqual([]);
  });
  it("CYA não medido → pede para medir", () => {
    expect(stabilizerWarnings(stabilized, 1.2, null, 80)[0]).toMatch(/Meça o CYA/);
  });
  it("passaria do limite → sugere cloro não estabilizado", () => {
    expect(stabilizerWarnings(stabilized, 2, 79, 80)[0]).toMatch(/não estabilizado/);
  });
  it("dentro do limite → informa o valor final", () => {
    expect(stabilizerWarnings(stabilized, 2, 40, 80)[0]).toMatch(/fica em ~42 ppm/);
  });
});
