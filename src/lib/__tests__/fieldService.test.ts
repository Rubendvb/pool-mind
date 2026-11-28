import { describe, expect, it } from "vitest";
import {
  addDays,
  applySyncResults,
  applyVisitEvent,
  buildVisitReport,
  checklistLabels,
  compactQueue,
  dayKey,
  dayRange,
  fromLocalInput,
  groupByDay,
  isOverdue,
  projectVisit,
  reportPath,
  teamInviteUrl,
  toLocalInput,
  visitDurationMin,
  weekStart,
  whatsappPhone,
  whatsappReportText,
  whatsappUrl,
  type MeasurementValues,
  type VisitEvent,
  type VisitState,
} from "@/lib/fieldService";

const V = "11111111-1111-4111-8111-111111111111";
const base: VisitState = {
  status: "scheduled",
  check_in_at: null,
  check_out_at: null,
  before_measurement_id: null,
  after_measurement_id: null,
  checklist: [],
  notes: null,
};
const values: MeasurementValues = {
  ph: 7.4, chlorine: 2, alkalinity: 100, hardness: null, total_chlorine: null, cya: null, temperature: null,
};
const checkIn: VisitEvent = { id: "e1", visitId: V, at: "2026-11-28T13:00:00.000Z", type: "check_in" };
const before: VisitEvent = { id: "m1", visitId: V, at: "2026-11-28T13:05:00.000Z", type: "measurement", role: "before", values };
const after: VisitEvent = { id: "m2", visitId: V, at: "2026-11-28T13:50:00.000Z", type: "measurement", role: "after", values };
const checkOut: VisitEvent = { id: "e9", visitId: V, at: "2026-11-28T14:00:00.000Z", type: "check_out" };

describe("applyVisitEvent", () => {
  it("runs the happy path", () => {
    const { state, errors } = projectVisit(base, [checkIn, before, after, checkOut]);
    expect(errors).toEqual([]);
    expect(state).toMatchObject({
      status: "done",
      check_in_at: checkIn.at,
      check_out_at: checkOut.at,
      before_measurement_id: "m1",
      after_measurement_id: "m2",
    });
  });

  it("requires check-in before measuring and a before reading before check-out", () => {
    expect(applyVisitEvent(base, before)).toMatchObject({ ok: false, error: expect.stringMatching(/check-in/) });
    const inProgress = projectVisit(base, [checkIn]).state;
    expect(applyVisitEvent(inProgress, checkOut)).toMatchObject({ ok: false, error: expect.stringMatching(/chegada/) });
    expect(applyVisitEvent(inProgress, after)).toMatchObject({ ok: false, error: expect.stringMatching(/chegada/) });
  });

  it("is idempotent for replays", () => {
    const done = projectVisit(base, [checkIn, before, checkOut]).state;
    expect(applyVisitEvent(done, checkIn)).toEqual({ ok: true, state: done });
    expect(applyVisitEvent(done, before)).toEqual({ ok: true, state: done });
    expect(applyVisitEvent(done, checkOut)).toEqual({ ok: true, state: done });
  });

  it("never replaces a reading already recorded", () => {
    const s = projectVisit(base, [checkIn, before]).state;
    expect(applyVisitEvent(s, { ...before, id: "m-other" })).toMatchObject({ ok: false, error: expect.stringMatching(/já foi registrada/) });
  });

  it("rejects new data on a finished or cancelled visit", () => {
    const done = projectVisit(base, [checkIn, before, checkOut]).state;
    expect(applyVisitEvent(done, after).ok).toBe(false);
    expect(applyVisitEvent(done, { id: "n", visitId: V, at: checkOut.at, type: "notes", text: "x" }).ok).toBe(false);
    expect(applyVisitEvent({ ...base, status: "cancelled" }, checkIn).ok).toBe(false);
  });

  it("never checks out before the check-in (device clock behind)", () => {
    const inProgress = projectVisit(base, [checkIn, before]).state;
    const t = applyVisitEvent(inProgress, { ...checkOut, at: "2026-11-28T12:00:00.000Z" });
    expect(t.ok && t.state.check_out_at).toBe(checkIn.at);
  });

  it("notes are trimmed; blank clears them", () => {
    const s = projectVisit(base, [checkIn]).state;
    const t1 = applyVisitEvent(s, { id: "n1", visitId: V, at: checkIn.at, type: "notes", text: "  ok  " });
    expect(t1.ok && t1.state.notes).toBe("ok");
    const t2 = applyVisitEvent(s, { id: "n2", visitId: V, at: checkIn.at, type: "notes", text: "   " });
    expect(t2.ok && t2.state.notes).toBe(null);
  });
});

describe("offline queue", () => {
  it("drops acks, keeps retries and unprocessed events, reports rejections", () => {
    const queue = [checkIn, before, after, checkOut];
    const { queue: rest, rejected } = applySyncResults(queue, [
      { id: "e1", ok: true },
      { id: "m1", ok: false, error: "boom" },
      { id: "m2", ok: false, retry: true },
    ]);
    expect(rest.map((e) => e.id)).toEqual(["m2", "e9"]);
    expect(rejected).toEqual([{ event: before, error: "boom" }]);
  });

  it("keeps only the last checklist/notes edit", () => {
    const c1: VisitEvent = { id: "c1", visitId: V, at: checkIn.at, type: "checklist", items: ["skim"] };
    const c2: VisitEvent = { id: "c2", visitId: V, at: checkIn.at, type: "checklist", items: ["skim", "vacuum"] };
    expect(compactQueue([checkIn, c1, before, c2]).map((e) => e.id)).toEqual(["e1", "m1", "c2"]);
  });
});

describe("agenda", () => {
  it("uses Brazilian calendar days", () => {
    expect(dayKey("2026-11-29T02:30:00.000Z")).toBe("2026-11-28"); // 23:30 in São Paulo
    expect(dayRange("2026-11-28")).toEqual({ from: "2026-11-28T03:00:00.000Z", to: "2026-11-29T03:00:00.000Z" });
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekStart("2026-11-29")).toBe("2026-11-23"); // Sunday → Monday before
    expect(weekStart("2026-11-23")).toBe("2026-11-23");
  });

  it("round-trips datetime-local values in Brazilian time", () => {
    expect(fromLocalInput("2026-11-28T09:30")).toBe("2026-11-28T12:30:00.000Z");
    expect(toLocalInput("2026-11-28T12:30:00.000Z")).toBe("2026-11-28T09:30");
    expect(fromLocalInput("bad")).toBe(null);
  });

  it("groups by day and flags overdue visits", () => {
    const g = groupByDay([
      { id: "b", scheduled_for: "2026-11-29T12:00:00.000Z" },
      { id: "a", scheduled_for: "2026-11-28T15:00:00.000Z" },
      { id: "c", scheduled_for: "2026-11-28T11:00:00.000Z" },
    ]);
    expect(g.map((d) => [d.day, d.visits.map((v) => v.id)])).toEqual([
      ["2026-11-28", ["c", "a"]],
      ["2026-11-29", ["b"]],
    ]);
    expect(isOverdue({ status: "scheduled", scheduled_for: "2026-11-27T12:00:00.000Z" }, "2026-11-28")).toBe(true);
    expect(isOverdue({ status: "done", scheduled_for: "2026-11-27T12:00:00.000Z" }, "2026-11-28")).toBe(false);
    expect(visitDurationMin(checkIn.at, checkOut.at)).toBe(60);
    expect(visitDurationMin(checkIn.at, null)).toBe(null);
  });
});

describe("team and WhatsApp", () => {
  it("normalizes Brazilian phones", () => {
    expect(whatsappPhone("(11) 99999-0000")).toBe("5511999990000");
    expect(whatsappPhone("+55 11 3333-4444")).toBe("551133334444");
    expect(whatsappPhone("123")).toBe(null);
    expect(whatsappUrl("oi", "11999990000")).toBe("https://wa.me/5511999990000?text=oi");
    expect(whatsappUrl("a b", null)).toBe("https://wa.me/?text=a%20b");
  });

  it("builds the team invite link", () => {
    expect(teamInviteUrl("https://app.dev/", "abc")).toBe("https://app.dev/pro/convite/abc");
  });
});

describe("visit report", () => {
  const m = (ph: number, chlorine: number) => ({
    id: "x", pool_id: "p", measured_at: "2026-11-28T13:00:00.000Z", ph, chlorine, alkalinity: 100, hardness: null,
  });

  const report = buildVisitReport({
    organizationName: "Piscinas Azul",
    clientName: "Ana",
    propertyLabel: "Casa",
    poolName: "Piscina 1",
    poolType: "vinil",
    volume: 40000,
    technicianEmail: "t@x.dev",
    visit: { scheduled_for: checkIn.at, check_in_at: checkIn.at, check_out_at: checkOut.at, checklist: ["vacuum", "skim", "old_key"], notes: null },
    before: m(8.0, 0.2),
    after: m(7.4, 2),
    applications: [{ product_name: "Cloro", quantity_used: 200, unit: "g", applied_at: checkIn.at }],
  });

  it("compares before and after with the engine's status", () => {
    const ph = report.parameters.find((p) => p.key === "ph")!;
    expect(ph).toMatchObject({ before: 8, after: 7.4, statusAfter: "ok" });
    expect(ph.statusBefore).not.toBe("ok");
    expect(report.finalStatus).not.toBe("unknown");
    expect(report.durationMin).toBe(60);
    expect(report.checklist).toEqual(["Peneirou a superfície", "Aspirou"]);
    expect(report.timeLabel).toBe("10:00–11:00");
  });

  it("writes the WhatsApp summary with the link", () => {
    const text = whatsappReportText(report, "https://s.dev/r.pdf");
    expect(text).toContain("*Piscinas Azul*");
    expect(text).toContain("pH: 8 → 7,4");
    expect(text).toContain("Cloro (200 g)");
    expect(text).toContain("https://s.dev/r.pdf");
  });

  it("puts the PDF under the organization folder", () => {
    expect(reportPath("org", "visit")).toBe("org/visit.pdf");
    expect(checklistLabels([])).toEqual([]);
  });
});

describe("field service schemas", async () => {
  const { clientSchema, visitEventSchema, visitScheduleSchema } = await import("@/lib/validation/schemas");

  it("parses a measurement event and rejects bad values", () => {
    const ok = visitEventSchema.safeParse({ ...before, visitId: V, id: "22222222-2222-4222-8222-222222222222" });
    expect(ok.success).toBe(true);
    const bad = visitEventSchema.safeParse({
      ...before, visitId: V, id: "22222222-2222-4222-8222-222222222222", values: { ...values, ph: 20 },
    });
    expect(bad.success).toBe(false);
  });

  it("rejects unknown checklist keys and events from the future", () => {
    const id = "33333333-3333-4333-8333-333333333333";
    expect(visitEventSchema.safeParse({ id, visitId: V, at: checkIn.at, type: "checklist", items: ["hack"] }).success).toBe(false);
    const future = new Date(Date.now() + 60 * 60_000).toISOString();
    expect(visitEventSchema.safeParse({ id, visitId: V, at: future, type: "check_in" }).success).toBe(false);
  });

  it("reads the schedule form in Brazilian time", () => {
    const r = visitScheduleSchema.safeParse({ pool_id: V, technician_id: "", scheduled_for: "2026-12-01T08:00", notes: "" });
    expect(r.success && r.data).toEqual({ pool_id: V, technician_id: null, scheduled_for: "2026-12-01T11:00:00.000Z", notes: null });
    expect(visitScheduleSchema.safeParse({ pool_id: V, scheduled_for: "amanhã" }).success).toBe(false);
  });

  it("validates client e-mail only when present", () => {
    expect(clientSchema.safeParse({ name: "Ana", email: "" }).success).toBe(true);
    expect(clientSchema.safeParse({ name: "Ana", email: "x" }).success).toBe(false);
  });
});
