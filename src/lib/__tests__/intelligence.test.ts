import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  calcTrend,
  DEPLETION_MAX_DAYS,
  depletionText,
  forecastAll,
  forecastDepletion,
  parseCities,
  parseForecast,
  parsePlaceName,
  trendValueAt,
  weatherAlerts,
  type ForecastDay,
} from "@/lib/intelligence";
import { parse } from "@/lib/validation/common";
import { citySearchSchema, POOL_UPDATABLE_COLUMNS, poolLocationSchema } from "@/lib/validation/schemas";
import { product } from "./chemistry/helpers";

const NOW = new Date("2026-11-29T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const PH = { min: 7.2, max: 7.6 };

describe("calcTrend", () => {
  it("usa o tempo entre as medições, não a posição delas", () => {
    // +0,01 por dia em dias irregulares
    const t = calcTrend([20, 19, 5, 0].map((d) => ({ at: daysAgo(d), value: 7.5 - d * 0.01 })), PH, NOW)!;
    expect(t.kind).toBe("rising");
    expect(t.perWeek).toBeCloseTo(0.07, 6);
    expect(trendValueAt(t, daysAgo(5))).toBeCloseTo(7.45, 6);
  });

  it("a ordem de entrada não importa, e queda é 'falling'", () => {
    const t = calcTrend([0, 5, 10, 15].map((d) => ({ at: daysAgo(d), value: 7.2 + d * 0.02 })), PH, NOW)!;
    expect(t.kind).toBe("falling");
    expect(t.startAt).toBe(daysAgo(15));
  });

  it("valores iguais = estável; oscilação forte sem direção = irregular, nunca estável", () => {
    const at = [12, 9, 6, 3, 0];
    expect(calcTrend(at.map((d) => ({ at: daysAgo(d), value: 7.4 })), PH, NOW)!.kind).toBe("stable");
    const zigzag = [7.0, 8.0, 7.0, 8.0, 7.0];
    expect(calcTrend(at.map((d, i) => ({ at: daysAgo(d), value: zigzag[i] })), PH, NOW)!.kind).toBe("irregular");
  });

  it("sem dados suficientes → null", () => {
    const line = (days: number[]) => days.map((d) => ({ at: daysAgo(d), value: 7.4 }));
    expect(calcTrend(line([10, 5, 0]), PH, NOW)).toBeNull(); // poucos pontos
    expect(calcTrend(line([3, 2, 1, 0]), PH, NOW)).toBeNull(); // período curto
    expect(calcTrend(line([90, 80, 70, 60]), PH, NOW)).toBeNull(); // antigas
    expect(calcTrend(line([10, 5, 0, -1]), PH, NOW)).toBeNull(); // futura não conta
  });

  it("não projeta fora das medições", () => {
    const t = calcTrend([15, 10, 5, 1].map((d) => ({ at: daysAgo(d), value: 7.4 })), PH, NOW)!;
    expect(trendValueAt(t, daysAgo(0))).toBeNull();
    expect(trendValueAt(t, daysAgo(16))).toBeNull();
  });
});

describe("forecastDepletion", () => {
  const p = product({ id: "a", unit: "g", quantity: 1000 });
  const row = (over = {}) => ({
    product_id: "a", unit: "g", consumed: 900, use_days: 5, tracked_since: daysAgo(200), ...over,
  });

  it("divide o consumo pelo período observado (no máximo a janela)", () => {
    const d = forecastDepletion(p, row(), NOW)!;
    expect(d.days).toBe(100); // 900 g em 90 dias = 10 g/dia
    expect(d.perWeek).toBeCloseTo(70);
    expect(forecastDepletion(p, row({ tracked_since: daysAgo(30) }), NOW)!.days).toBe(33); // 30 g/dia
  });

  it("sem base para estimar → null", () => {
    expect(forecastDepletion({ ...p, quantity: null }, row(), NOW)).toBeNull();
    expect(forecastDepletion({ ...p, quantity: 0 }, row(), NOW)).toBeNull();
    expect(forecastDepletion(p, undefined, NOW)).toBeNull();
    expect(forecastDepletion(p, row({ consumed: 0, use_days: 0 }), NOW)).toBeNull();
    expect(forecastDepletion(p, row({ use_days: 2 }), NOW)).toBeNull();
    expect(forecastDepletion(p, row({ tracked_since: daysAgo(13) }), NOW)).toBeNull();
    expect(forecastDepletion(p, row({ unit: "kg" }), NOW)).toBeNull();
  });

  it("texto e limite", () => {
    const text = (quantity: number) => depletionText(forecastDepletion({ ...p, quantity }, row(), NOW)!);
    expect(text(5)).toBe("Acaba em menos de 1 dia");
    expect(text(10)).toBe("Acaba em ~1 dia");
    expect(text(100)).toBe("Acaba em ~10 dias");
    expect(text(100_000)).toBe(`Dura mais de ${DEPLETION_MAX_DAYS} dias`);
  });

  it("forecastAll só traz produtos com previsão", () => {
    const map = forecastAll([p, product({ id: "b", unit: "g", quantity: 5 })], [row()], NOW);
    expect([...map.keys()]).toEqual(["a"]);
  });
});

describe("clima", () => {
  const body = {
    daily: {
      time: ["2026-11-28", "2026-11-29", "2026-11-30"],
      temperature_2m_max: [40, 31.9, null],
      precipitation_sum: [80, 19.9, 20],
      precipitation_probability_max: [90, 10, 70],
      uv_index_max: [12, 7.9, null],
    },
  };
  const day = (over: Partial<ForecastDay>): ForecastDay => ({
    date: "2026-11-29", maxTemp: 25, rainMm: 0, rainChance: 0, uv: 5, ...over,
  });

  it("lê a resposta e recusa formato inesperado", () => {
    expect(parseForecast(body)?.[2]).toEqual({ date: "2026-11-30", maxTemp: null, rainMm: 20, rainChance: 70, uv: null });
    expect(parseForecast({ error: true, reason: "x" })).toBeNull();
    expect(parseForecast(null)).toBeNull();
  });

  it("ignora dias passados (cache) e valores ausentes", () => {
    expect(weatherAlerts(parseForecast(body)!, "2026-11-29")).toMatchObject([{ kind: "rain", dates: ["2026-11-30"] }]);
  });

  it("calor OU UV alto geram o alerta de sol", () => {
    expect(weatherAlerts([day({})], "2026-11-29")).toEqual([]);
    expect(weatherAlerts([day({ maxTemp: 32 })], "2026-11-29")[0].kind).toBe("sun");
    expect(weatherAlerts([day({ uv: 8 })], "2026-11-29")[0].kind).toBe("sun");
  });

  it("alertas nunca trazem quantidade", () => {
    for (const a of weatherAlerts([day({ maxTemp: 40, rainMm: 50 })], "2026-11-29")) expect(a.text).not.toMatch(/\d/);
  });

  it("cidades: coordenada arredondada (~1 km) e busca sem resultado", () => {
    expect(
      parseCities({ results: [{ name: "Campinas", latitude: -22.90556, longitude: -47.06083, admin1: "São Paulo", country_code: "BR" }] })
    ).toEqual([{ label: "Campinas, São Paulo, BR", latitude: -22.91, longitude: -47.06 }]);
    expect(parseCities({ generationtime_ms: 1 })).toEqual([]);
    expect(parseCities("x")).toBeNull();
  });

  it("nome do lugar: cidade, ou a localidade quando não há cidade", () => {
    const place = { city: "Campinas", locality: "Centro", principalSubdivision: "São Paulo", countryCode: "BR" };
    expect(parsePlaceName(place)).toBe("Campinas, São Paulo, BR");
    expect(parsePlaceName({ ...place, city: "" })).toBe("Centro, São Paulo, BR");
    expect(parsePlaceName({ city: "Campinas", principalSubdivision: null })).toBe("Campinas");
    expect(parsePlaceName({ ...place, city: " ", locality: "" })).toBeNull();
    expect(parsePlaceName({ ...place, city: "x".repeat(200) })).toHaveLength(120);
    expect(parsePlaceName("x")).toBeNull();
  });

  it("schemas da cidade; a cidade fica fora do formulário da piscina", () => {
    expect(parse(citySearchSchema, " a ").ok).toBe(false);
    expect(parse(poolLocationSchema, { latitude: -22.90556, longitude: -47.06083, label: " Campinas " })).toEqual({
      ok: true,
      data: { latitude: -22.91, longitude: -47.06, location_label: "Campinas" },
    });
    expect(parse(poolLocationSchema, { latitude: 91, longitude: 0, label: "X" }).ok).toBe(false);
    expect(parse(poolLocationSchema, { latitude: null, longitude: 0, label: "X" }).ok).toBe(false);

    const sql = readFileSync(join(process.cwd(), "supabase/migrations/020_intelligence.sql"), "utf8");
    const granted = /GRANT UPDATE \(([^)]+)\) ON public\.pools/.exec(sql)![1].split(",").map((c) => c.trim());
    expect(granted.sort()).toEqual(["latitude", "location_label", "longitude"]);
    expect(granted.filter((c) => (POOL_UPDATABLE_COLUMNS as readonly string[]).includes(c))).toEqual([]);
  });
});
