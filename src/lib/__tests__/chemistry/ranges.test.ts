import { describe, it, expect } from "vitest";
import { resolveRanges, RANGES_VERSION } from "../../chemistry/ranges";
import { buildParameters, isIncomplete, overallStatus } from "../../chemistry/parameters";
import { m } from "./helpers";

describe("resolveRanges", () => {
  it("sem CYA → cloro livre 1–3", () => {
    expect(resolveRanges().chlorine).toEqual({ min: 1, max: 3 });
  });

  it("cloro mínimo cresce com o CYA (7,5%): CYA 40 → mín 3, máx 5", () => {
    expect(resolveRanges({ cya: 40 }).chlorine).toEqual({ min: 3, max: 5 });
  });

  it("CYA baixo não reduz o mínimo abaixo de 1", () => {
    expect(resolveRanges({ cya: 10 }).chlorine.min).toBe(1);
  });

  it("dureza: vinil/fibra 150–250; alvenaria 200–400", () => {
    expect(resolveRanges({ poolType: "vinil" }).hardness).toEqual({ min: 150, max: 250 });
    expect(resolveRanges({ poolType: "fibra" }).hardness).toEqual({ min: 150, max: 250 });
    expect(resolveRanges({ poolType: "alvenaria" }).hardness).toEqual({ min: 200, max: 400 });
  });

  it("toda faixa carrega versão e fonte", () => {
    const r = resolveRanges();
    expect(r.version).toBe(RANGES_VERSION);
    expect(r.source).toMatch(/validar/);
  });
});

describe("buildParameters v2", () => {
  it("dureza 180: ok em vinil, warning em alvenaria", () => {
    const vinil = buildParameters(m({ hardness: 180 }), { poolType: "vinil" }).find((p) => p.key === "hardness");
    const alv = buildParameters(m({ hardness: 180 }), { poolType: "alvenaria" }).find((p) => p.key === "hardness");
    expect(vinil?.status).toBe("ok");
    expect(alv?.status).toBe("warning");
  });

  it("parâmetros opcionais só aparecem quando medidos", () => {
    expect(buildParameters(m()).map((p) => p.key)).toEqual(["ph", "chlorine", "alkalinity", "hardness"]);
    const keys = buildParameters(m({ total_chlorine: 2, cya: 40, temperature: 28 })).map((p) => p.key);
    expect(keys).toEqual(["ph", "chlorine", "alkalinity", "hardness", "combined_chlorine", "cya", "temperature"]);
  });

  it("cloro combinado = total − livre, com status", () => {
    const cc = (t: number) =>
      buildParameters(m({ chlorine: 1.5, total_chlorine: t })).find((p) => p.key === "combined_chlorine")!;
    expect(cc(1.6).value).toBe(0.1);
    expect(cc(1.6).status).toBe("ok");
    expect(cc(1.9).status).toBe("warning");
    expect(cc(2.5).status).toBe("danger");
  });

  it("cloro total menor que o livre (erro de leitura) → combinado 0", () => {
    const cc = buildParameters(m({ chlorine: 2, total_chlorine: 1.8 })).find((p) => p.key === "combined_chlorine");
    expect(cc?.value).toBe(0);
  });

  it("CYA: ok 30–50, warning até 80, danger acima", () => {
    const cya = (v: number) => buildParameters(m({ cya: v })).find((p) => p.key === "cya")!.status;
    expect(cya(40)).toBe("ok");
    expect(cya(20)).toBe("warning");
    expect(cya(70)).toBe("warning");
    expect(cya(100)).toBe("danger");
  });

  it("com CYA 40, cloro 2 fica abaixo do mínimo (3)", () => {
    const cl = buildParameters(m({ chlorine: 2, cya: 40 })).find((p) => p.key === "chlorine")!;
    expect(cl.ideal.min).toBe(3);
    expect(cl.status).not.toBe("ok");
  });

  it("temperatura é informativa e não afeta o status geral", () => {
    const params = buildParameters(m({ temperature: 40 }));
    expect(params.find((p) => p.key === "temperature")?.informational).toBe(true);
    expect(overallStatus(params)).toBe("ok");
  });

  it("dados incompletos só considera os 4 parâmetros principais", () => {
    expect(isIncomplete(buildParameters(m({ cya: 40 })))).toBe(false);
    expect(isIncomplete(buildParameters(m({ hardness: null })))).toBe(true);
  });
});
