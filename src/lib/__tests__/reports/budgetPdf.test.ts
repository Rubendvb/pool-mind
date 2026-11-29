// @vitest-environment node
import { describe, expect, it } from "vitest";
import { renderBudgetPdf } from "@/lib/reports/budgetPdf";

describe("budget PDF", () => {
  it("renders several pages with discount and notes", async () => {
    const pdf = await renderBudgetPdf({
      organizationName: "Piscinas São João",
      clientName: "Conceição",
      number: 12,
      title: "Manutenção e troca de areia",
      issuedOn: "2026-11-28",
      validUntil: "2026-12-15",
      notes: "Pagamento em até 2 vezes.",
      items: Array.from({ length: 50 }, (_, i) => ({
        kind: i % 2 ? ("product" as const) : ("service" as const),
        description: `Item ${i + 1} com uma descrição longa para quebrar a linha da tabela no PDF`,
        quantity: 1.5,
        unit_price: 100.33,
        line_total: 150.5,
      })),
      discount: 10,
      total: 7515,
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(1000);
  }, 20_000);
});
