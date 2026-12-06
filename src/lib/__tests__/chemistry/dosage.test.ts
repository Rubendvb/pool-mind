import { describe, it, expect } from "vitest";
import { calcDosages } from "../../chemistry/dosage";
import { CATALOG, getCatalogItem } from "../../chemistry/catalog";
import { ENGINE_VERSION } from "../../chemistry/constants";
import { m, product } from "./helpers";

describe("catálogo", () => {
  it("chaves únicas e todas encontráveis", () => {
    const keys = CATALOG.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(getCatalogItem(k)?.key).toBe(k);
  });

  it("todo item tem EPI e instruções de 'nunca misturar'", () => {
    for (const item of CATALOG) {
      expect(item.ppe.length).toBeGreaterThan(0);
      expect(item.instructions.toLowerCase()).toMatch(/nunca misture/);
    }
  });
});

describe("produtos vinculados ao catálogo (fórmula exata)", () => {
  it("hipoclorito de cálcio 65%: 1 ppm em 10 m³ → ceil(10 ÷ 0,65) = 16 g, +0,7 ppm de dureza", () => {
    const p = product({ name: "HTH", catalog_key: "hipoclorito_calcio", concentration: 65 });
    const rec = calcDosages(m({ chlorine: 0 }), 10000, [p]).find((d) => d.product === "HTH")!;
    expect(rec.amount).toBe(16);
    expect(rec.details?.source).toBe("catalog");
    expect(rec.details?.sideEffects).toContainEqual({ parameter: "Dureza", delta: 0.7, unit: "ppm" });
  });

  it("concentração cadastrada substitui o padrão do catálogo (hipoclorito 70%)", () => {
    const p = product({ name: "HTH 70", catalog_key: "hipoclorito_calcio", concentration: 70 });
    const rec = calcDosages(m({ chlorine: 0 }), 10000, [p]).find((d) => d.product === "HTH 70")!;
    expect(rec.amount).toBe(15); // 10 ÷ 0,70 = 14,29 → 15
  });

  it("cloro líquido 12% m/v: 1 ppm em 10 m³ → 10 ÷ 0,12 = 84 ml", () => {
    const p = product({ name: "Líquido", catalog_key: "hipoclorito_sodio", unit: "L", concentration: 12 });
    const rec = calcDosages(m({ chlorine: 0 }), 10000, [p]).find((d) => d.product === "Líquido")!;
    expect(rec.amount).toBe(84);
    expect(rec.unit).toBe("ml");
  });

  it("dicloro 56%: 1 ppm em 10 m³ → 18 g e +0,9 ppm de CYA", () => {
    const p = product({ name: "Dicloro", catalog_key: "dicloro", concentration: 56 });
    const rec = calcDosages(m({ chlorine: 0 }), 10000, [p]).find((d) => d.product === "Dicloro")!;
    expect(rec.amount).toBe(18); // 10 ÷ 0,56 = 17,86
    expect(rec.details?.sideEffects).toContainEqual({ parameter: "Estabilizante (CYA)", delta: 0.9, unit: "ppm" });
  });

  it("ácido muriático vinculado: pH 7,8 → 7,4, TA 100, 40 m³ → ~409 ml", () => {
    const p = product({ name: "Muriático", category: "ph_down", catalog_key: "acido_muriatico", unit: "L", concentration: 31.45 });
    const rec = calcDosages(m({ ph: 7.8 }), 40000, [p]).find((d) => d.product === "Muriático")!;
    // 0,1022 mmol/L × 40 m³ = 4,09 mol × 36,46 ÷ 0,3145 ÷ 1,16 g/ml ≈ 409 ml
    expect(rec.amount).toBeGreaterThanOrEqual(405);
    expect(rec.amount).toBeLessThanOrEqual(412);
    expect(rec.unit).toBe("ml");
    expect(rec.details?.uncertainty).toMatch(/30%/);
  });

  it("produto de pH vinculado sem concentração cadastrada → bloqueia (sem valor típico)", () => {
    const p = product({ name: "Barrilha X", category: "ph_up", catalog_key: "barrilha" });
    const rec = calcDosages(m({ ph: 7.0 }), 10000, [p]).find((d) => d.product === "Barrilha X")!;
    expect(rec.amount).toBe(0);
    expect(rec.blockedReason).toMatch(/concentração do produto \(está na embalagem\)/);
  });

  it("cloro vinculado sem % de cloro ativo → bloqueia (sem valor típico)", () => {
    const p = product({ name: "Pastilha", catalog_key: "tricloro" });
    const rec = calcDosages(m({ chlorine: 0 }), 10000, [p]).find((d) => d.product === "Pastilha")!;
    expect(rec.amount).toBe(0);
    expect(rec.blockedReason).toMatch(/% de cloro ativo/);
  });

  it("produto de pH sem vínculo → pede vínculo e concentração, mesmo com concentração", () => {
    const p = product({ name: "Ácido Y", category: "ph_down", unit: "L", concentration: 31 });
    const rec = calcDosages(m({ ph: 7.8 }), 10000, [p]).find((d) => d.product === "Ácido Y")!;
    expect(rec.amount).toBe(0);
    expect(rec.blockedReason).toMatch(/vincule este produto/);
  });

  it("produto em kg com dose em ml → alerta de unidade", () => {
    const p = product({ name: "Errado", catalog_key: "hipoclorito_sodio", unit: "kg", concentration: 12 });
    const rec = calcDosages(m({ chlorine: 0 }), 10000, [p]).find((d) => d.product === "Errado")!;
    expect(rec.details?.warnings.join(" ")).toMatch(/cadastrado em kg/);
  });

  it("catálogo de outro efeito é ignorado (cloro vinculado a bicarbonato por engano)", () => {
    const p = product({ name: "Confuso", catalog_key: "bicarbonato_sodio", concentration: 90 });
    const rec = calcDosages(m({ chlorine: 0 }), 10000, [p]).find((d) => d.product === "Confuso")!;
    expect(rec.details?.source).toBe("concentration");
  });
});

describe("ordem das etapas", () => {
  it("alcalinidade (1) → pH (2) → cloro (3) → dureza (4)", () => {
    const recs = calcDosages(m({ alkalinity: 60, ph: 7.9, chlorine: 0.3, hardness: 150 }), 10000);
    expect(recs.map((r) => r.step)).toEqual([1, 2, 3, 4]);
    expect(recs[0].product).toBe("Bicarbonato de Sódio");
    expect(recs[1].product).toBe("pH- (Ácido Muriático)");
    expect(recs[2].product).toBe("Triclorado 90%");
    expect(recs[3].product).toBe("Cloreto de Cálcio");
  });

  it("pH calculado com a alcalinidade projetada depois da etapa 1, com aviso de remedir", () => {
    const withLowTa = calcDosages(m({ alkalinity: 60, ph: 7.9 }), 10000).find((r) => r.step === 2)!;
    const atTarget = calcDosages(m({ alkalinity: 100, ph: 7.9 }), 10000).find((r) => r.product.startsWith("pH-"))!;
    expect(withLowTa.amount).toBe(atTarget.amount);
    expect(withLowTa.details?.warnings[0]).toMatch(/Meça o pH de novo depois da etapa 1/);
  });

  it("alcalinidade alta → recomendação de redução com orientação", () => {
    const rec = calcDosages(m({ alkalinity: 160 }), 10000)[0];
    expect(rec.action).toBe("reduce");
    expect(rec.note).toMatch(/aeração/);
  });
});

describe("proteção de estabilizante (CYA)", () => {
  it("tricloro com CYA 79 → alerta e sugestão de cloro não estabilizado", () => {
    const p = product({ name: "Pastilha", catalog_key: "tricloro", concentration: 90 });
    const rec = calcDosages(m({ chlorine: 0, cya: 79 }), 10000, [p]).find((d) => d.product === "Pastilha")!;
    expect(rec.details?.warnings.join(" ")).toMatch(/não estabilizado/);
    expect(rec.amount).toBeGreaterThan(0); // alerta, não bloqueio
  });

  it("sem produto e CYA alto → padrão muda para hipoclorito de cálcio", () => {
    const rec = calcDosages(m({ chlorine: 0, cya: 79 }), 10000).find((d) => d.product.includes("ipoclorito"));
    expect(rec?.product).toMatch(/Hipoclorito de cálcio/);
  });

  it("CYA acima de 50 → troca parcial de água com %", () => {
    const rec = calcDosages(m({ cya: 100, chlorine: 8 }), 10000).find((d) => d.product.includes("CYA"))!;
    expect(rec.action).toBe("reduce");
    expect(rec.note).toMatch(/50%/);
    expect(rec.priority).toBe("urgent");
  });

  it("CYA abaixo de 30 → recomenda estabilizante até 30 ppm", () => {
    const rec = calcDosages(m({ cya: 10 }), 10000).find((d) => d.product.startsWith("Estabilizante"))!;
    expect(rec.amount).toBe(203); // 20 ppm × 10 m³ ÷ 0,99 = 202,02
  });

  it("CYA medido eleva o cloro mínimo: CYA 40 e cloro 2 → recomenda cloro", () => {
    const rec = calcDosages(m({ chlorine: 2, cya: 40 }), 10000).find((d) => d.product === "Triclorado 90%");
    expect(rec).toBeDefined();
  });
});

describe("cloro combinado", () => {
  it("combinado acima de 0,5 → alerta de cloraminas sem dose de choque", () => {
    const rec = calcDosages(m({ chlorine: 1.5, total_chlorine: 2.4 }), 10000).find((d) => d.product.includes("cloraminas"))!;
    expect(rec.action).toBe("reduce");
    expect(rec.amount).toBe(0);
  });
});

describe("rastreabilidade", () => {
  it("toda dose calculada traz fórmula, versão do motor e das faixas", () => {
    const recs = calcDosages(m({ alkalinity: 60, ph: 7.9, chlorine: 0.3, hardness: 150 }), 10000);
    for (const r of recs) {
      expect(r.details?.formula).toBeTruthy();
      expect(r.details?.engineVersion).toBe(ENGINE_VERSION);
      expect(r.details?.rangesVersion).toBeTruthy();
    }
  });

  it("dureza ideal em vinil (150–250) não gera correção com 180", () => {
    expect(calcDosages(m({ hardness: 180 }), 10000, [], [], { poolType: "vinil" })).toHaveLength(0);
    expect(calcDosages(m({ hardness: 180 }), 10000, [], [], { poolType: "alvenaria" })).toHaveLength(1);
  });
});

// Decision of 2026-12-05: alkalinity, hardness and stabilizer of a user's product
// need the purity from the label — no typical value is assumed
describe("pureza da embalagem (alcalinidade, dureza, estabilizante)", () => {
  const low = m({ alkalinity: 60, hardness: 100, cya: 10 });
  const find = (recs: ReturnType<typeof calcDosages>, name: string) => recs.find((d) => d.product === name)!;

  it("bloqueia sem pureza, vinculado ou não", () => {
    const recs = calcDosages(low, 10000, [
      product({ name: "Bicarbonato", category: "alkalinity_up", catalog_key: "bicarbonato_sodio" }),
      product({ name: "Cálcio", category: "hardness_up" }),
      product({ name: "Estabilizante", category: "stabilizer", catalog_key: "acido_cianurico" }),
    ]);
    for (const name of ["Bicarbonato", "Cálcio", "Estabilizante"]) {
      const rec = find(recs, name);
      expect(rec.amount).toBe(0);
      expect(rec.blockedReason).toMatch(/informe a pureza do produto \(está na embalagem\)/);
    }
    expect(find(recs, "Cálcio").blockedReason).toMatch(/anidro ou di-hidratado/);
  });

  it("calcula com a pureza da embalagem", () => {
    const p = product({ name: "Bicarbonato", category: "alkalinity_up", catalog_key: "bicarbonato_sodio", concentration: 95 });
    const rec = find(calcDosages(low, 10000, [p]), "Bicarbonato");
    // 40 ppm × 10 m³ × 1,6786 ÷ 0,95 = 706,8 g
    expect(rec.amount).toBe(707);
    expect(rec.blockedReason).toBeUndefined();
  });

  it("uma regra do fabricante continua valendo sem pureza", () => {
    const p = product({ id: "b", name: "Bicarbonato", category: "alkalinity_up", dosage_reference_amount: 17, dosage_reference_liters: 1000, dosage_effect_value: 10, dosage_effect_type: "alkalinity_ppm" });
    expect(find(calcDosages(low, 10000, [p]), "Bicarbonato").amount).toBeGreaterThan(0);
  });

  it("sem produto cadastrado, a referência genérica continua aparecendo", () => {
    const rec = calcDosages(low, 10000, []).find((d) => d.step === 1);
    expect(rec?.amount).toBeGreaterThan(0);
  });
});
