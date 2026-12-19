import { describe, it, expect } from "vitest";
import { calcDosages, roundUpDose } from "../../chemistry/dosage";
import { interpolateDoseTable } from "../../chemistry/doseTable";
import type { ProductDosageRule } from "@/types";
import { m, product } from "./helpers";

// Regression: doses in kg/L used to be rounded up to a whole kg/L (Math.ceil in the
// product's or rule's own unit), multiplying small doses many times over.

function rule(overrides: Partial<ProductDosageRule> = {}): ProductDosageRule {
  return {
    id: "r",
    user_id: "u",
    product_id: "prod",
    name: "Regra",
    usage_type: "shock",
    amount: 0.1,
    unit: "kg",
    reference_volume_liters: 10000,
    dose_table: null,
    condition_label: null,
    notes: null,
    is_active: true,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("roundUpDose", () => {
  it("g e ml: arredonda para cima no inteiro", () => {
    expect(roundUpDose(15.38, "g")).toBe(16);
    expect(roundUpDose(83.33, "ml")).toBe(84);
    expect(roundUpDose(16, "g")).toBe(16);
  });

  it("kg e L: mantém 3 casas (1 g / 1 ml), sempre para cima", () => {
    expect(roundUpDose(0.08, "kg")).toBe(0.08);
    expect(roundUpDose(0.0801, "kg")).toBe(0.081);
    expect(roundUpDose(0.2083333, "L")).toBe(0.209);
    expect(roundUpDose(2.5, "kg")).toBe(2.5);
  });

  it("ruído de ponto flutuante não soma 1 g", () => {
    // 3 × 0,1 = 0,30000000000000004
    expect(roundUpDose(3 * 0.1, "kg")).toBe(0.3);
    expect(roundUpDose(0.1 + 0.2, "L")).toBe(0.3);
    expect(roundUpDose(100.00000000000001, "g")).toBe(100);
  });

  it("zero, negativo ou não finito → 0", () => {
    expect(roundUpDose(0, "g")).toBe(0);
    expect(roundUpDose(-5, "kg")).toBe(0);
    expect(roundUpDose(Number.NaN, "g")).toBe(0);
    expect(roundUpDose(Number.POSITIVE_INFINITY, "ml")).toBe(0);
  });
});

describe("doses em kg/L não são arredondadas para o inteiro", () => {
  it("fórmula do produto em kg: 0,01 kg/10 m³ → +0,5 ppm; 40 m³, Δ 1 ppm → 0,08 kg (não 1 kg)", () => {
    const p = product({
      name: "Cloro balde",
      unit: "kg",
      dosage_reference_amount: 0.01,
      dosage_reference_liters: 10000,
      dosage_effect_value: 0.5,
    });
    const rec = calcDosages(m({ chlorine: 0 }), 40000, [p]).find((d) => d.effect === "chlorine")!;
    expect(rec.details?.source).toBe("product_formula");
    expect(rec.amount).toBe(0.08);
    expect(rec.unit).toBe("kg");
  });

  it("fórmula do produto em L: 0,05 L/10 m³ → +0,6 ppm; 25 m³, Δ 1 ppm → 0,209 L", () => {
    const p = product({
      name: "Cloro líquido galão",
      unit: "L",
      dosage_reference_amount: 0.05,
      dosage_reference_liters: 10000,
      dosage_effect_value: 0.6,
    });
    const rec = calcDosages(m({ chlorine: 0 }), 25000, [p]).find((d) => d.effect === "chlorine")!;
    // (1 ÷ 0,6) × 0,05 × 2,5 = 0,20833 L
    expect(rec.amount).toBe(0.209);
    expect(rec.unit).toBe("L");
  });

  it("regra fixa do fabricante em kg: 0,1 kg/10 m³ em 30 m³ → 0,3 kg (não 1 kg)", () => {
    const p = product({ name: "Cloro choque" });
    const rec = calcDosages(m({ chlorine: 0 }), 30000, [p], [rule()]).find((d) => d.effect === "chlorine")!;
    expect(rec.details?.source).toBe("manufacturer_rule");
    expect(rec.amount).toBe(0.3);
    expect(rec.unit).toBe("kg");
  });

  it("regra em tabela em kg: TA 40 → 0,125 kg/1000 L × 10 → 1,25 kg (não 2 kg)", () => {
    const p = product({ name: "Elevador", category: "alkalinity_up" });
    const table = rule({
      usage_type: "alkalinity_correction",
      reference_volume_liters: 1000,
      amount: 0.2,
      dose_table: [
        { reading: 0, amount: 0.2 },
        { reading: 80, amount: 0.05 },
      ],
    });
    const rec = calcDosages(m({ alkalinity: 40 }), 10000, [p], [table]).find((d) => d.effect === "alkalinity_up")!;
    expect(rec.amount).toBe(1.25);
    expect(rec.unit).toBe("kg");
  });

  it("doses do catálogo em g continuam inteiras (hipoclorito 65%: 15,4 g → 16 g)", () => {
    const p = product({ name: "HTH", catalog_key: "hipoclorito_calcio", concentration: 65 });
    const rec = calcDosages(m({ chlorine: 0 }), 10000, [p]).find((d) => d.product === "HTH")!;
    expect(rec.amount).toBe(16);
  });
});

describe("volume inválido nunca vira número", () => {
  it.each([0, -1000, Number.NaN])("volume %s → toda adição bloqueada com motivo", (volume) => {
    const recs = calcDosages(m({ chlorine: 0, ph: 8, alkalinity: 50 }), volume);
    const adds = recs.filter((r) => r.action === "add");
    expect(adds.length).toBeGreaterThan(0);
    for (const r of adds) {
      expect(r.amount).toBe(0);
      expect(r.blockedReason).toMatch(/volume da piscina/);
    }
  });

  it("volume inválido com alcalinidade baixa: o pH não usa a TA projetada", () => {
    const recs = calcDosages(m({ ph: 8, alkalinity: 50 }), 0);
    const ph = recs.find((r) => r.effect === "ph_down")!;
    expect(ph.requiresRetest).toBeUndefined();
  });
});

describe("interpolateDoseTable com leitura não finita", () => {
  const table = [
    { reading: 0, amount: 204 },
    { reading: 70, amount: 85 },
  ];
  it("NaN → fora da faixa (antes devolvia a última dose)", () => {
    expect(interpolateDoseTable(table, Number.NaN)).toEqual({ ok: false, error: "OUT_OF_RANGE" });
  });
  it("Infinity → fora da faixa", () => {
    expect(interpolateDoseTable(table, Number.POSITIVE_INFINITY)).toEqual({ ok: false, error: "OUT_OF_RANGE" });
  });
});
