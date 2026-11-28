import { describe, it, expect } from "vitest";
import { calcRectangular, calcRound, calcOval, avgDepth, calcPoolGeometry, resolveAvgDepth } from "../calculators/volume";

describe("calcRectangular", () => {
  it("8 × 4 × 1,4 m → 44.800 L", () => {
    expect(calcRectangular(8, 4, 1.4)).toBeCloseTo(44800);
  });

  it("piscina quadrada 5 × 5 × 1,2 m → 30.000 L", () => {
    expect(calcRectangular(5, 5, 1.2)).toBeCloseTo(30000);
  });

  it("é proporcional a cada dimensão", () => {
    expect(calcRectangular(10, 4, 1.4)).toBeCloseTo(calcRectangular(5, 4, 1.4) * 2);
  });

  it("dimensão zero → 0 L", () => {
    expect(calcRectangular(0, 4, 1.4)).toBe(0);
  });
});

describe("calcRound", () => {
  it("diâmetro 4 m × 1,2 m → π × 2² × 1,2 × 1000 ≈ 15.080 L", () => {
    expect(calcRound(4, 1.2)).toBeCloseTo(15079.64, 1);
  });

  it("dobrar o diâmetro quadruplica o volume", () => {
    expect(calcRound(6, 1)).toBeCloseTo(calcRound(3, 1) * 4);
  });
});

describe("calcOval", () => {
  it("6 × 3 × 1,2 m → 6 × 3 × 1,2 × 0,785 × 1000 = 16.956 L", () => {
    expect(calcOval(6, 3, 1.2)).toBeCloseTo(16956);
  });

  it("oval com eixos iguais ≈ círculo de mesmo diâmetro", () => {
    // 0.785 ≈ π/4, so an oval with equal axes approximates a circle
    const ratio = calcOval(4, 4, 1) / calcRound(4, 1);
    expect(Math.abs(ratio - 1)).toBeLessThan(0.001);
  });
});

describe("avgDepth", () => {
  it("fundo inclinado 1,0 → 1,8 m → média 1,4 m", () => {
    expect(avgDepth(1.0, 1.8)).toBeCloseTo(1.4);
  });

  it("profundidade constante → mesma profundidade", () => {
    expect(avgDepth(1.2, 1.2)).toBeCloseTo(1.2);
  });

  it("combinado com retangular: 8 × 4 com fundo 1,0 → 1,8 m = 44.800 L", () => {
    expect(calcRectangular(8, 4, avgDepth(1.0, 1.8))).toBeCloseTo(44800);
  });
});


describe("calcPoolGeometry", () => {
  it("retangular 8 × 4, fundo 1,0 → 1,8 m → 32 m², 1,4 m, 44.800 L", () => {
    expect(calcPoolGeometry({ shape: "rectangular", length: 8, width: 4, depthMin: 1, depthMax: 1.8 })).toEqual({
      surfaceAreaM2: 32,
      avgDepthM: 1.4,
      volumeLiters: 44800,
    });
  });

  it("quadrada usa só o comprimento", () => {
    expect(calcPoolGeometry({ shape: "square", length: 5, depthMin: 1.2 })?.volumeLiters).toBe(30000);
  });

  it("redonda: diâmetro 4 m × 1,2 m → 12,57 m² e 15.080 L", () => {
    const r = calcPoolGeometry({ shape: "round", diameter: 4, depthMax: 1.2 })!;
    expect(r.surfaceAreaM2).toBeCloseTo(12.57, 2);
    expect(r.volumeLiters).toBe(15080);
  });

  it("oval 6 × 3 × 1,2 → 16.956 L (mesmo fator da calculadora)", () => {
    expect(calcPoolGeometry({ shape: "oval", length: 6, width: 3, depthMin: 1.2 })?.volumeLiters).toBe(16956);
  });

  it("desconto de prainha/degraus é aplicado ao volume", () => {
    const r = calcPoolGeometry({ shape: "rectangular", length: 8, width: 4, depthMin: 1.4, adjustmentLiters: -1800 })!;
    expect(r.volumeLiters).toBe(43000);
  });

  it("formato livre ou dimensões faltando → null (volume manual)", () => {
    expect(calcPoolGeometry({ shape: "free", length: 8, width: 4, depthMin: 1.4 })).toBeNull();
    expect(calcPoolGeometry({ shape: "rectangular", length: 8, depthMin: 1.4 })).toBeNull();
    expect(calcPoolGeometry({ shape: "rectangular", length: 8, width: 4 })).toBeNull();
  });

  it("desconto maior que o volume → null", () => {
    expect(calcPoolGeometry({ shape: "square", length: 1, depthMin: 1, adjustmentLiters: -2000 })).toBeNull();
  });

  it("dimensão negativa ou NaN → null", () => {
    expect(calcPoolGeometry({ shape: "square", length: -5, depthMin: 1 })).toBeNull();
    expect(calcPoolGeometry({ shape: "round", diameter: NaN, depthMin: 1 })).toBeNull();
  });
});

describe("resolveAvgDepth", () => {
  it("só uma profundidade → profundidade constante", () => {
    expect(resolveAvgDepth(null, 1.5)).toBe(1.5);
    expect(resolveAvgDepth(1.2, undefined)).toBe(1.2);
  });
  it("nenhuma → null", () => {
    expect(resolveAvgDepth(null, null)).toBeNull();
  });
});
