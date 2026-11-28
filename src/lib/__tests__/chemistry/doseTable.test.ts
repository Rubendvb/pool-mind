import { describe, it, expect } from "vitest";
import { interpolateDoseTable, parseDoseTableText } from "../../chemistry/doseTable";
import { calcDosages } from "../../chemistry/dosage";
import { parseForm } from "../../validation/common";
import { dosageRuleSchema } from "../../validation/schemas";
import type { ProductDosageRule } from "@/types";
import { m, product } from "./helpers";

// Elevador de alcalinidade (Hidroazul) — g por 1000 L
const HIDROAZUL_TEXT = `Alcalinidade encontrada    Dosagem para cada 1000L(g)
0    204g
10    187g
20    170g
30    153g
40    136g
50    119g
60    102g
70    85g`;

const TABLE = [0, 10, 20, 30, 40, 50, 60, 70].map((reading, i) => ({ reading, amount: 204 - 17 * i }));

describe("parseDoseTableText", () => {
  it("lê a tabela colada do site (ignora cabeçalho e unidades)", () => {
    const r = parseDoseTableText(HIDROAZUL_TEXT);
    expect(r).toEqual({ ok: true, points: TABLE });
  });

  it("aceita vírgula decimal e ';'", () => {
    const r = parseDoseTableText("7,0; 12,5\n7,6; 0");
    expect(r).toEqual({ ok: true, points: [{ reading: 7, amount: 12.5 }, { reading: 7.6, amount: 0 }] });
  });

  it("leitura repetida → erro", () => {
    expect(parseDoseTableText("10 5\n10 6")).toMatchObject({ ok: false });
  });

  it("uma linha só → erro", () => {
    expect(parseDoseTableText("0 204")).toMatchObject({ ok: false });
  });
});

describe("interpolateDoseTable", () => {
  it("valor exato da tabela", () => {
    expect(interpolateDoseTable(TABLE, 40)).toEqual({ ok: true, amount: 136, extrapolated: false });
  });

  it("interpola entre linhas (TA 45 → 127,5 g)", () => {
    expect(interpolateDoseTable(TABLE, 45)).toEqual({ ok: true, amount: 127.5, extrapolated: false });
  });

  it("estende até uma linha além da tabela (TA 75 → 76,5 g)", () => {
    const r = interpolateDoseTable(TABLE, 75);
    expect(r.ok && r.amount).toBeCloseTo(76.5);
    expect(r.ok && r.extrapolated).toBe(true);
  });

  it("mais de uma linha além da tabela → fora da faixa", () => {
    expect(interpolateDoseTable(TABLE, 81)).toEqual({ ok: false, error: "OUT_OF_RANGE" });
  });
});

function rule(overrides: Partial<ProductDosageRule> = {}): ProductDosageRule {
  return {
    id: "r",
    user_id: "u",
    product_id: "prod",
    name: "Elevador de alcalinidade",
    usage_type: "alkalinity_correction",
    amount: 204,
    unit: "g",
    reference_volume_liters: 1000,
    dose_table: TABLE,
    condition_label: null,
    notes: null,
    is_active: true,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("calcDosages com regra em tabela", () => {
  const p = product({ name: "Elevador Hidroazul", category: "alkalinity_up" });

  it("TA 50 em 30 m³ → 119 g × 30 = 3570 g", () => {
    const rec = calcDosages(m({ alkalinity: 50 }), 30000, [p], [rule()]).find((d) => d.effect === "alkalinity_up")!;
    expect(rec.amount).toBe(3570);
    expect(rec.unit).toBe("g");
    expect(rec.details?.source).toBe("manufacturer_rule");
    expect(rec.details?.warnings).toEqual([]);
  });

  it("TA 75 (fora da tabela, até uma linha) → dose estendida com alerta", () => {
    const rec = calcDosages(m({ alkalinity: 75 }), 10000, [p], [rule()]).find((d) => d.effect === "alkalinity_up")!;
    expect(rec.amount).toBe(765); // 76,5 × 10
    expect(rec.details?.warnings.join(" ")).toMatch(/fora da tabela/);
  });

  it("leitura muito fora da tabela → bloqueia", () => {
    const short = rule({ dose_table: [{ reading: 0, amount: 204 }, { reading: 10, amount: 187 }] });
    const rec = calcDosages(m({ alkalinity: 50 }), 10000, [p], [short]).find((d) => d.effect === "alkalinity_up")!;
    expect(rec.amount).toBe(0);
    expect(rec.blockedReason).toMatch(/fora da tabela/);
  });

  it("regra fixa continua igual (sem tabela)", () => {
    const fixed = rule({ dose_table: null, amount: 10 });
    const rec = calcDosages(m({ alkalinity: 50 }), 10000, [p], [fixed]).find((d) => d.effect === "alkalinity_up")!;
    expect(rec.amount).toBe(100);
  });
});

describe("dosageRuleSchema com tabela", () => {
  function form(entries: Record<string, string>) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(entries)) fd.set(k, v);
    return fd;
  }
  const base = { name: "Elevador", usage_type: "alkalinity_correction", unit: "g", reference_volume_liters: "1000" };

  it("tabela sem quantidade fixa → amount = maior dose", () => {
    const r = parseForm(dosageRuleSchema, form({ ...base, dose_table: JSON.stringify(TABLE) }));
    expect(r.ok && r.data.amount).toBe(204);
    expect(r.ok && r.data.dose_table).toEqual(TABLE);
  });

  it("sem tabela e sem quantidade → erro", () => {
    expect(parseForm(dosageRuleSchema, form(base))).toEqual({ ok: false, error: "Quantidade é obrigatória" });
  });

  it("tabela inválida → erro", () => {
    const r = parseForm(dosageRuleSchema, form({ ...base, dose_table: "[{\"reading\":1,\"amount\":2}]" }));
    expect(r.ok).toBe(false);
  });
});
