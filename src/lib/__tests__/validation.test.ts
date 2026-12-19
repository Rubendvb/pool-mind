import { describe, it, expect } from "vitest";
import { parse, parseForm } from "../validation/common";
import {
  applicationSchema,
  completeStepSchema,
  equipmentSchema,
  equipmentTaskSchema,
  maintenanceLogSchema,
  pressureLogSchema,
  runtimeLogSchema,
  poolSchema,
  POOL_UPDATABLE_COLUMNS,
  dosageRuleSchema,
  measurementSchema,
  newMeasurementSchema,
  poolVolumeSchema,
  productSchema,
  signUpSchema,
  taskSchema,
} from "../validation/schemas";

function form(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

const UUID = "3f2b8c1e-5d4a-4e6b-9c7d-1a2b3c4d5e6f";

describe("measurementSchema", () => {
  const valid = { ph: "7.4", chlorine: "1.5", alkalinity: "100", hardness: "", notes: "", measured_at: "" };

  it("converte strings do formulário e normaliza vazios", () => {
    const r = parseForm(measurementSchema, form(valid));
    expect(r).toEqual({
      ok: true,
      data: {
        ph: 7.4, chlorine: 1.5, alkalinity: 100, hardness: null,
        total_chlorine: null, cya: null, temperature: null,
        notes: null, measured_at: undefined,
      },
    });
  });

  it("aceita vírgula decimal (teclado pt-BR)", () => {
    const r = parseForm(measurementSchema, form({ ...valid, ph: "7,2" }));
    expect(r.ok && r.data.ph).toBe(7.2);
  });

  it("arredonda alcalinidade e dureza (colunas integer)", () => {
    const r = parseForm(measurementSchema, form({ ...valid, alkalinity: "85.6", hardness: "210.4" }));
    expect(r.ok && r.data.alkalinity).toBe(86);
    expect(r.ok && r.data.hardness).toBe(210);
  });

  it("pH fora de 0–14 → erro", () => {
    const r = parseForm(measurementSchema, form({ ...valid, ph: "15" }));
    expect(r).toEqual({ ok: false, error: "pH deve ser no máximo 14" });
  });

  it("pH vazio → erro (campo obrigatório)", () => {
    const r = parseForm(measurementSchema, form({ ...valid, ph: "" }));
    expect(r.ok).toBe(false);
  });

  it("texto não numérico → erro", () => {
    const r = parseForm(measurementSchema, form({ ...valid, chlorine: "abc" }));
    expect(r.ok).toBe(false);
  });

  it("data no futuro → erro", () => {
    const future = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const r = parseForm(measurementSchema, form({ ...valid, measured_at: future }));
    expect(r).toEqual({ ok: false, error: "A data da medição não pode estar no futuro" });
  });

  it("data ISO passada → aceita", () => {
    const past = new Date(Date.now() - 3600 * 1000).toISOString();
    const r = parseForm(measurementSchema, form({ ...valid, measured_at: past }));
    expect(r.ok && r.data.measured_at).toBe(past);
  });

  it("alcalinidade vazia → erro: sem ela a dose de pH não é calculada (§13)", () => {
    for (const schema of [measurementSchema, newMeasurementSchema]) {
      const r = parseForm(schema, form({ ...valid, alkalinity: "" }));
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error).toMatch(/Alcalinidade/);
    }
    const missing = form({ ...valid });
    missing.delete("alkalinity");
    expect(parseForm(newMeasurementSchema, missing).ok).toBe(false);
  });

  it("nova medição exige volume da piscina > 0", () => {
    const r = parseForm(newMeasurementSchema, form({ ...valid, pool_volume: "0" }));
    expect(r.ok).toBe(false);
  });
});

describe("poolVolumeSchema", () => {
  it("arredonda volume decimal (coluna integer)", () => {
    expect(parse(poolVolumeSchema, 15079.64)).toEqual({ ok: true, data: 15080 });
  });

  it("volume que arredonda para 0 → erro", () => {
    expect(parse(poolVolumeSchema, 0.3).ok).toBe(false);
  });

  it("volume absurdo (typo) → erro", () => {
    expect(parse(poolVolumeSchema, 50_000_000).ok).toBe(false);
  });

  it("NaN → erro", () => {
    expect(parse(poolVolumeSchema, NaN).ok).toBe(false);
  });
});

describe("poolSchema", () => {
  it("só envia colunas liberadas no GRANT UPDATE de pools (migration 017)", () => {
    const allowed = new Set<string>(POOL_UPDATABLE_COLUMNS);
    const forms: Record<string, string>[] = [
      { name: "Livre", type: "vinil", shape: "free", volume: "30000" },
      { name: "Ret", type: "fibra", shape: "rectangular", length_m: "8", width_m: "4", depth_min_m: "1", depth_max_m: "1,5" },
      { name: "Red", type: "alvenaria", shape: "round", diameter_m: "4", depth_max_m: "1,2", installed_at: "2020-01-01" },
    ];
    for (const f of forms) {
      const r = parseForm(poolSchema, form(f));
      expect(r.ok).toBe(true);
      if (r.ok) expect(Object.keys(r.data).filter((k) => !allowed.has(k))).toEqual([]);
    }
  });

  it("tipo fora do enum → erro", () => {
    const r = parseForm(poolSchema, form({ name: "Casa", volume: "30000", type: "madeira" }));
    expect(r).toEqual({ ok: false, error: "Revestimento inválido" });
  });

  it("nome só com espaços → erro", () => {
    const r = parseForm(poolSchema, form({ name: "   ", volume: "30000", type: "vinil" }));
    expect(r).toEqual({ ok: false, error: "Nome da piscina é obrigatório" });
  });

  it("fundo nivelado: profundidade mínima 0 é aceita e vira null (2,71 × 1,56 × 0,60 → 2.537 L)", () => {
    const r = parseForm(poolSchema, form({
      name: "Pequena", type: "fibra", shape: "rectangular",
      length_m: "2,71", width_m: "1,56", depth_min_m: "0", depth_max_m: "0,60",
    }));
    expect(r).toMatchObject({ ok: true, data: { depth_min_m: null, depth_max_m: 0.6, volume: 2537 } });
  });

  it("fundo nivelado: só a profundidade mínima também funciona", () => {
    const r = parseForm(poolSchema, form({
      name: "Pequena", type: "fibra", shape: "rectangular",
      length_m: "2.71", width_m: "1.56", depth_min_m: "0.6", depth_max_m: "",
    }));
    expect(r).toMatchObject({ ok: true, data: { volume: 2537 } });
  });

  it("profundidade negativa → erro; as duas em 0 → pede uma profundidade", () => {
    const base = { name: "P", type: "fibra", shape: "rectangular", length_m: "3", width_m: "2" };
    expect(parseForm(poolSchema, form({ ...base, depth_min_m: "-1", depth_max_m: "1" })).ok).toBe(false);
    const r = parseForm(poolSchema, form({ ...base, depth_min_m: "0", depth_max_m: "0" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/ao menos uma profundidade/);
  });
});

describe("productSchema", () => {
  const base = { name: " Cloro HTH ", category: "chlorine", unit: "kg" };

  it("campos opcionais vazios viram null; nome é aparado", () => {
    const r = parseForm(productSchema, form({ ...base, concentration: "", price_unit: "", expiration_date: "" }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.name).toBe("Cloro HTH");
      expect(r.data.concentration).toBeNull();
      expect(r.data.price_unit).toBeNull();
      expect(r.data.expiration_date).toBeNull();
    }
  });

  it("concentração acima de 100% → erro", () => {
    const r = parseForm(productSchema, form({ ...base, concentration: "120" }));
    expect(r.ok).toBe(false);
  });

  it("fórmula de dosagem parcial → erro explicando o que falta", () => {
    const r = parseForm(productSchema, form({ ...base, dosage_reference_amount: "10" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Fórmula de dosagem incompleta/);
  });

  it("fórmula de dosagem completa → ok", () => {
    const r = parseForm(productSchema, form({
      ...base, dosage_reference_amount: "10", dosage_reference_liters: "10000", dosage_effect_value: "0.5",
    }));
    expect(r.ok).toBe(true);
  });

  it("categoria desconhecida → erro", () => {
    expect(parseForm(productSchema, form({ ...base, category: "acid" })).ok).toBe(false);
  });

  it("validade em formato inválido → erro", () => {
    expect(parseForm(productSchema, form({ ...base, expiration_date: "31/12/2026" })).ok).toBe(false);
  });
});

describe("dosageRuleSchema", () => {
  it("quantidade zero → erro", () => {
    const r = parseForm(dosageRuleSchema, form({
      name: "Manutenção", usage_type: "maintenance", amount: "0", unit: "g", reference_volume_liters: "1000",
    }));
    expect(r).toEqual({ ok: false, error: "Quantidade deve ser maior que zero" });
  });
});

describe("taskSchema", () => {
  it("aceita frequência 'unica'", () => {
    const r = parseForm(taskSchema, form({ title: "Trocar areia", category: "piscina", frequency: "unica", next_due: "2026-12-01" }));
    expect(r.ok).toBe(true);
  });

  it("data inválida → erro", () => {
    const r = parseForm(taskSchema, form({ title: "X", category: "casa", frequency: "semanal", next_due: "amanhã" }));
    expect(r).toEqual({ ok: false, error: "Data inválida" });
  });
});

describe("applicationSchema", () => {
  const valid = { productId: UUID, quantityUsed: 500, unit: "g", measurementId: null, notes: null, idempotencyKey: UUID };

  it("entrada válida → ok", () => {
    expect(parse(applicationSchema, valid).ok).toBe(true);
  });

  it("quantidade negativa → erro", () => {
    expect(parse(applicationSchema, { ...valid, quantityUsed: -1 }).ok).toBe(false);
  });

  it("id que não é UUID → erro", () => {
    expect(parse(applicationSchema, { ...valid, productId: "1; drop table" })).toEqual({
      ok: false,
      error: "Identificador inválido",
    });
  });
});

describe("signUpSchema", () => {
  it("normaliza e-mail (trim + minúsculas)", () => {
    const r = parseForm(signUpSchema, form({ email: "  User@Example.COM ", password: "segredo1" }));
    expect(r.ok && r.data.email).toBe("user@example.com");
  });

  it("senha curta → erro", () => {
    const r = parseForm(signUpSchema, form({ email: "a@b.com", password: "123" }));
    expect(r).toEqual({ ok: false, error: "A senha deve ter pelo menos 6 caracteres" });
  });
});

describe("builders aceitam null (argumentos diretos das actions)", () => {
  it("notes null → null", () => {
    const r = parse(applicationSchema, {
      productId: UUID, quantityUsed: 1, unit: "g", measurementId: null, notes: null, idempotencyKey: UUID,
    });
    expect(r.ok && r.data.notes).toBeNull();
  });
});

describe("Fase 8: campos novos", () => {
  it("medição aceita cloro total, CYA e temperatura opcionais", () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ ph: "7.4", chlorine: "1.5", alkalinity: "100", total_chlorine: "1,8", cya: "40", temperature: "27.5" })) fd.set(k, v);
    const r = parseForm(measurementSchema, fd);
    expect(r.ok && [r.data.total_chlorine, r.data.cya, r.data.temperature]).toEqual([1.8, 40, 27.5]);
  });

  it("CYA acima de 500 → erro", () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ ph: "7.4", chlorine: "1.5", alkalinity: "100", cya: "900" })) fd.set(k, v);
    expect(parseForm(measurementSchema, fd).ok).toBe(false);
  });

  it("produto com referência da mesma categoria → ok", () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ name: "HTH", category: "chlorine", unit: "kg", catalog_key: "hipoclorito_calcio" })) fd.set(k, v);
    const r = parseForm(productSchema, fd);
    expect(r.ok && r.data.catalog_key).toBe("hipoclorito_calcio");
  });

  it("referência de outra categoria → erro", () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ name: "X", category: "chlorine", unit: "kg", catalog_key: "barrilha" })) fd.set(k, v);
    const r = parseForm(productSchema, fd);
    expect(r).toEqual({ ok: false, error: "O produto de referência não corresponde à categoria escolhida" });
  });

  it("chave de referência inexistente → erro", () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ name: "X", category: "chlorine", unit: "kg", catalog_key: "cloro_magico" })) fd.set(k, v);
    expect(parseForm(productSchema, fd).ok).toBe(false);
  });
});

describe("poolSchema — geometria (Fase 9)", () => {
  it("formato livre exige volume e limpa as medidas", () => {
    const r = parseForm(poolSchema, form({ name: "P", type: "vinil", shape: "free", volume: "30000", length_m: "8" }));
    expect(r.ok && r.data).toMatchObject({ volume: 30000, length_m: null, surface_area_m2: null });
    expect(parseForm(poolSchema, form({ name: "P", type: "vinil", shape: "free" })).ok).toBe(false);
  });

  it("retangular calcula o volume no servidor e ignora o volume enviado", () => {
    const r = parseForm(poolSchema, form({
      name: "P", type: "azulejo", shape: "rectangular",
      length_m: "8", width_m: "4", depth_min_m: "1", depth_max_m: "1,8", volume: "999",
    }));
    expect(r.ok && r.data).toMatchObject({ volume: 44800, surface_area_m2: 32, diameter_m: null });
  });

  it("redonda limpa comprimento/largura", () => {
    const r = parseForm(poolSchema, form({ name: "P", type: "fibra", shape: "round", diameter_m: "4", depth_max_m: "1.2", length_m: "9" }));
    expect(r.ok && r.data).toMatchObject({ volume: 15080, length_m: null, width_m: null });
  });

  it("ajuste negativo (prainha) é aplicado", () => {
    const r = parseForm(poolSchema, form({ name: "P", type: "vinil", shape: "square", length_m: "5", depth_min_m: "1.2", volume_adjustment_l: "-2000" }));
    expect(r.ok && r.data.volume).toBe(28000);
  });

  it("medidas faltando → erro claro", () => {
    const r = parseForm(poolSchema, form({ name: "P", type: "vinil", shape: "rectangular", length_m: "8", depth_min_m: "1" }));
    expect(r).toEqual({ ok: false, error: "Informe as medidas do formato escolhido e ao menos uma profundidade" });
  });

  it("profundidade mínima maior que a máxima → erro", () => {
    const r = parseForm(poolSchema, form({ name: "P", type: "vinil", shape: "square", length_m: "5", depth_min_m: "2", depth_max_m: "1" }));
    expect(r.ok).toBe(false);
  });

  it("medidas em centímetros por engano (volume absurdo) → erro", () => {
    const r = parseForm(poolSchema, form({ name: "P", type: "vinil", shape: "rectangular", length_m: "90", width_m: "90", depth_min_m: "9" }));
    expect(r).toEqual({ ok: false, error: "Volume calculado muito alto: confira as medidas (em metros)" });
  });

  it("sem shape (formulário antigo) → tratado como livre", () => {
    const r = parseForm(poolSchema, form({ name: "P", type: "vinil", volume: "30000" }));
    expect(r.ok && r.data.shape).toBe("free");
  });
});

describe("completeStepSchema", () => {
  const stepId = "3f1c1e1a-6a2b-4c3d-8e9f-0a1b2c3d4e5f";
  it("apply exige quantidade positiva", () => {
    expect(parse(completeStepSchema, { stepId, mode: "apply" })).toEqual({
      ok: false,
      error: "Informe a quantidade aplicada",
    });
    expect(parse(completeStepSchema, { stepId, mode: "apply", quantity: -1 }).ok).toBe(false);
    expect(parse(completeStepSchema, { stepId, mode: "apply", quantity: "12,5" })).toMatchObject({
      ok: true,
      data: { quantity: 12.5 },
    });
  });
  it("done e skip não exigem quantidade", () => {
    expect(parse(completeStepSchema, { stepId, mode: "skip" })).toMatchObject({ ok: true, data: { quantity: null } });
    expect(parse(completeStepSchema, { stepId, mode: "done", notes: "" })).toMatchObject({ ok: true, data: { notes: null } });
  });
  it("rejeita modo e id inválidos", () => {
    expect(parse(completeStepSchema, { stepId, mode: "delete" }).ok).toBe(false);
    expect(parse(completeStepSchema, { stepId: "x", mode: "skip" }).ok).toBe(false);
  });
});

// ─── Equipment (migration 016) ──────────────────────────────────────────────

describe("equipmentSchema", () => {
  it("clears specs that don't belong to the kind", () => {
    const r = equipmentSchema.safeParse({
      kind: "pump",
      name: "Bomba 1/2 cv",
      nominal_flow_m3h: "6,5",
      filter_media: "areia",
      clean_pressure: "0.8",
      treatment_kind: "uv",
    });
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data).toMatchObject({
      nominal_flow_m3h: 6.5,
      filter_media: null,
      clean_pressure_kgf: null,
      treatment_kind: null,
      hour_meter_offset: 0,
    });
  });

  it("converts the clean pressure to kgf/cm²", () => {
    const r = equipmentSchema.safeParse({ kind: "filter", name: "Filtro", clean_pressure: "12", pressure_unit: "psi" });
    expect(r.success && r.data.clean_pressure_kgf).toBe(0.84);
  });

  it("rejects an implausible pressure after conversion", () => {
    const r = equipmentSchema.safeParse({ kind: "filter", name: "Filtro", clean_pressure: "15", pressure_unit: "kgf" });
    expect(r.success).toBe(false);
  });

  it("rejects an unknown kind", () => {
    expect(equipmentSchema.safeParse({ kind: "robot", name: "X" }).success).toBe(false);
  });
});

describe("equipment log schemas", () => {
  it("pressure in bar is stored in kgf/cm²", () => {
    const r = pressureLogSchema.safeParse({ pressure: "1", pressure_unit: "bar" });
    expect(r.success && r.data.pressure_kgf).toBe(1.02);
  });

  it("pressure reading can't be in the future", () => {
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    expect(pressureLogSchema.safeParse({ pressure: "1", measured_at: future }).success).toBe(false);
  });

  it("runtime hours are limited to 24 per day", () => {
    expect(runtimeLogSchema.safeParse({ run_date: "2026-11-01", hours: "25" }).success).toBe(false);
    expect(runtimeLogSchema.safeParse({ run_date: "2026-11-01", hours: "8" }).success).toBe(true);
  });

  it("runtime date can't be in the future", () => {
    expect(runtimeLogSchema.safeParse({ run_date: "2999-01-01", hours: "8" }).success).toBe(false);
  });

  it("maintenance kind mirrors the CHECK constraint", () => {
    expect(maintenanceLogSchema.safeParse({ kind: "backwash" }).success).toBe(true);
    expect(maintenanceLogSchema.safeParse({ kind: "wash_car" }).success).toBe(false);
  });

  it("task preset must be known", () => {
    const equipmentId = "8b1e0f3a-4c2d-4e5f-9a6b-7c8d9e0f1a2b";
    expect(equipmentTaskSchema.safeParse({ equipmentId, preset: "backwash" }).success).toBe(true);
    expect(equipmentTaskSchema.safeParse({ equipmentId, preset: "nope" }).success).toBe(false);
  });
});
