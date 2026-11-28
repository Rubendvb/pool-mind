import { describe, it, expect } from "vitest";
import {
  BACKWASH_PRESSURE_RISE_KGF,
  VALVE_POSITIONS,
  calcFiltration,
  flowFromBucketTest,
  maintenanceKindsFor,
  pressureStatus,
  pumpHours,
  shiftDate,
  taskPresetsFor,
  toKgf,
} from "@/lib/equipment";

describe("calcFiltration", () => {
  it("nominal turnover uses the lower of pump and filter flow", () => {
    // 48.000 L, pump 12 m³/h, filter 10 m³/h → limited by the filter: 4,8 h
    const r = calcFiltration({ volumeLiters: 48_000, pumpFlowM3h: 12, filterMaxFlowM3h: 10, measuredFlowM3h: null });
    expect(r.nominal).toMatchObject({ flowM3h: 10, turnoverHours: 4.8, dailyHours: 4.8, limitedBy: "filter" });
    expect(r.warnings.some((w) => w.includes("maior que a vazão máxima do filtro"))).toBe(true);
  });

  it("pump-limited when the pump is the bottleneck", () => {
    const r = calcFiltration({ volumeLiters: 30_000, pumpFlowM3h: 6, filterMaxFlowM3h: 9, measuredFlowM3h: null });
    expect(r.nominal).toMatchObject({ flowM3h: 6, turnoverHours: 5, limitedBy: "pump" });
    expect(r.warnings).toHaveLength(0);
  });

  it("never invents an effective flow without a measurement", () => {
    const r = calcFiltration({ volumeLiters: 30_000, pumpFlowM3h: 6, filterMaxFlowM3h: null, measuredFlowM3h: null });
    expect(r.effective).toBeNull();
    expect(r.effectiveBlockedReason).toMatch(/Meça a vazão/);
  });

  it("effective turnover from the measured flow", () => {
    const r = calcFiltration({ volumeLiters: 30_000, pumpFlowM3h: 6, filterMaxFlowM3h: 9, measuredFlowM3h: 4 });
    expect(r.effective).toMatchObject({ flowM3h: 4, turnoverHours: 7.5, dailyHours: 7.5 });
  });

  it("scales the daily hours with the target turnovers", () => {
    const r = calcFiltration({ volumeLiters: 30_000, pumpFlowM3h: 6, filterMaxFlowM3h: null, measuredFlowM3h: null, turnoversPerDay: 2 });
    expect(r.nominal?.dailyHours).toBe(10);
  });

  it("blocks without any flow data", () => {
    const r = calcFiltration({ volumeLiters: 30_000, pumpFlowM3h: null, filterMaxFlowM3h: null, measuredFlowM3h: null });
    expect(r.nominal).toBeNull();
    expect(r.nominalBlockedReason).toMatch(/vazão nominal da bomba/);
  });

  it("blocks without volume", () => {
    const r = calcFiltration({ volumeLiters: 0, pumpFlowM3h: 6, filterMaxFlowM3h: null, measuredFlowM3h: 4 });
    expect(r.nominal).toBeNull();
    expect(r.effective).toBeNull();
  });

  it("warns when even 24 h is not enough", () => {
    const r = calcFiltration({ volumeLiters: 200_000, pumpFlowM3h: 6, filterMaxFlowM3h: null, measuredFlowM3h: null });
    expect(r.nominal?.dailyHours).toBeGreaterThan(24);
    expect(r.warnings.some((w) => w.includes("subdimensionado"))).toBe(true);
  });

  it("flags a measured flow above the nominal", () => {
    const r = calcFiltration({ volumeLiters: 30_000, pumpFlowM3h: 6, filterMaxFlowM3h: null, measuredFlowM3h: 8 });
    expect(r.warnings.some((w) => w.includes("maior que a nominal"))).toBe(true);
  });
});

describe("flowFromBucketTest", () => {
  it("20 L in 12 s at one return = 6 m³/h", () => {
    expect(flowFromBucketTest(20, 12)).toBe(6);
  });
  it("multiplies by the number of returns", () => {
    expect(flowFromBucketTest(10, 12, 3)).toBe(9);
  });
  it("rejects invalid input", () => {
    expect(flowFromBucketTest(0, 10)).toBeNull();
    expect(flowFromBucketTest(10, 0)).toBeNull();
    expect(flowFromBucketTest(10, 10, 0)).toBeNull();
  });
});

describe("pressureStatus", () => {
  it("no baseline → no alert", () => {
    expect(pressureStatus(1.4, null).kind).toBe("no_baseline");
  });
  it("no reading", () => {
    expect(pressureStatus(null, 0.8).kind).toBe("no_reading");
  });
  it("ok within the clean range", () => {
    expect(pressureStatus(1.0, 0.8)).toMatchObject({ kind: "ok", delta: 0.2, backwashAt: 1.3 });
  });
  it("backwash at exactly baseline + rise", () => {
    expect(pressureStatus(0.8 + BACKWASH_PRESSURE_RISE_KGF, 0.8).kind).toBe("backwash");
    expect(pressureStatus(1.3, 0.8).kind).toBe("backwash");
  });
  it("a cleaning after the latest reading clears the alert", () => {
    const r = pressureStatus(1.4, 0.8, { latestAt: "2026-11-28T10:00:00Z", lastCleaningAt: "2026-11-28T10:30:00Z" });
    expect(r.kind).toBe("cleaned");
  });
  it("a reading after the cleaning is evaluated normally", () => {
    const r = pressureStatus(1.4, 0.8, { latestAt: "2026-11-28T11:00:00Z", lastCleaningAt: "2026-11-28T10:30:00Z" });
    expect(r.kind).toBe("backwash");
  });
  it("cleaned with no reading at all", () => {
    expect(pressureStatus(null, 0.8, { lastCleaningAt: "2026-11-28T10:30:00Z" }).kind).toBe("cleaned");
  });
  it("low pressure suggests a suction restriction", () => {
    expect(pressureStatus(0.4, 0.8)).toMatchObject({ kind: "low", delta: -0.4 });
  });
});

describe("toKgf", () => {
  it("converts bar and psi", () => {
    expect(toKgf(1, "kgf")).toBe(1);
    expect(toKgf(1, "bar")).toBe(1.02);
    expect(toKgf(15, "psi")).toBe(1.05);
  });
});

describe("pumpHours", () => {
  const logs = [
    { run_date: "2026-11-28", hours: 8 },
    { run_date: "2026-11-27", hours: 6 },
    { run_date: "2026-11-15", hours: 10 },
  ];
  it("adds the hour-meter offset to the logged hours", () => {
    const r = pumpHours(1200, logs, "2026-11-28");
    expect(r.totalHours).toBe(1224);
    expect(r.loggedHours).toBe(24);
  });
  it("averages only the last 7 days with logs", () => {
    const r = pumpHours(0, logs, "2026-11-28");
    expect(r.recentDays).toBe(2);
    expect(r.recentAverage).toBe(7);
  });
  it("uses the database total when given (rows may be only the recent ones)", () => {
    const r = pumpHours(100, logs.slice(0, 2), "2026-11-28", { loggedTotal: 500 });
    expect(r.totalHours).toBe(600);
    expect(r.recentAverage).toBe(7);
  });
  it("no recent logs → null average", () => {
    expect(pumpHours(0, [], "2026-11-28").recentAverage).toBeNull();
  });
  it("shiftDate crosses month boundaries", () => {
    expect(shiftDate("2026-12-01", -1)).toBe("2026-11-30");
  });
});

describe("catalog helpers", () => {
  it("sand filters backwash, cartridge filters are cleaned", () => {
    expect(maintenanceKindsFor("filter", "areia")).toContain("backwash");
    expect(maintenanceKindsFor("filter", "cartucho")).not.toContain("backwash");
    expect(taskPresetsFor("filter", "cartucho")).toContain("cartridge_clean");
    expect(taskPresetsFor("pump", null)).toEqual(["basket_clean"]);
  });
});

describe("valve positions", () => {
  it("has the 6 standard positions", () => {
    expect(VALVE_POSITIONS.map((p) => p.key)).toEqual([
      "filtrar", "retrolavar", "enxaguar", "drenar", "recircular", "fechado",
    ]);
  });
  it("backwash reverses the filter flow and goes to waste", () => {
    const p = VALVE_POSITIONS.find((v) => v.key === "retrolavar")!;
    expect(p.path).toContain("filter_up");
    expect(p.path).toContain("valve_waste");
    expect(p.wastesWater).toBe(true);
  });
  it("closed has no path and requires the pump off", () => {
    const p = VALVE_POSITIONS.find((v) => v.key === "fechado")!;
    expect(p.path).toHaveLength(0);
    expect(p.pumpOff).toBe(true);
  });
});
