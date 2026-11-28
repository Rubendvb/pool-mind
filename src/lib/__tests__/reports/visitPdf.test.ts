// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildVisitReport } from "@/lib/fieldService";
import { renderVisitReportPdf } from "@/lib/reports/visitPdf";

describe("visit report PDF", () => {
  it("renders a PDF with accents and an empty section", async () => {
    const report = buildVisitReport({
      organizationName: "Piscinas São João",
      clientName: "Conceição",
      propertyLabel: "Casa",
      poolName: "Piscina",
      poolType: "vinil",
      volume: 30000,
      technicianEmail: null,
      visit: {
        scheduled_for: "2026-11-28T12:00:00.000Z",
        check_in_at: "2026-11-28T12:00:00.000Z",
        check_out_at: "2026-11-28T13:00:00.000Z",
        checklist: ["brush"],
        notes: "Água com leve turbidez; retorno em 2 dias.",
      },
      before: { id: "b", pool_id: "p", measured_at: "2026-11-28T12:05:00.000Z", ph: 7.9, chlorine: 0.5, alkalinity: 90, hardness: null },
      after: null,
      applications: [],
    });
    const pdf = await renderVisitReportPdf(report);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(1000);
  }, 20_000);
});
