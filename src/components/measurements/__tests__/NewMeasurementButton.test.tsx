// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installDialogStub } from "@/test/dialogStub";

vi.mock("@/app/(app)/medicoes/actions", () => ({ addMeasurement: vi.fn(async () => ({})) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const { NewMeasurementButton } = await import("../NewMeasurementButton");

beforeAll(installDialogStub);
afterEach(cleanup);

describe("NewMeasurementButton — rótulos", () => {
  it("cada campo é encontrado pelo rótulo (leitor de tela anuncia o nome do campo)", async () => {
    render(<NewMeasurementButton poolId="p1" poolVolume={30000} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "+ Nova" }));
    for (const [label, name] of [
      ["Data e hora da medição", "measured_at"],
      ["Volume atual da piscina (L)", "pool_volume"],
      ["pH", "ph"],
      ["Cloro Livre (mg/L)", "chlorine"],
      ["Alcalinidade (ppm)", "alkalinity"],
      ["Cloro total (mg/L)", "total_chlorine"],
      ["Temperatura da água (°C)", "temperature"],
      ["Observações (opcional)", "notes"],
    ]) {
      expect(screen.getByLabelText(label)).toHaveProperty("name", name);
    }
  });
});
