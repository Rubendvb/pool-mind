// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DosageCard } from "../DosageCard";
import { calcDosages } from "@/lib/chemistry";
import type { Measurement } from "@/types";

afterEach(cleanup);

const base: Measurement = {
  id: "m1",
  pool_id: "p1",
  measured_at: new Date().toISOString(),
  ph: 7.9,
  chlorine: 1.5,
  alkalinity: 60,
  hardness: 250,
};

describe("DosageCard com motor v2", () => {
  it("mostra etapas na ordem, alertas visíveis e cálculo recolhível", async () => {
    const dosages = calcDosages(base, 40000);
    render(<DosageCard dosages={dosages} products={[]} measurementId="m1" />);

    expect(screen.getByText("Etapa 1")).toBeTruthy();
    expect(screen.getByText("Etapa 2")).toBeTruthy();
    expect(screen.getByText("Bicarbonato de Sódio")).toBeTruthy();
    expect(screen.getByText("pH- (Ácido Muriático)")).toBeTruthy();

    // Safety warning is visible without opening anything
    expect(screen.getByText(/Meça o pH de novo depois da etapa 1/)).toBeTruthy();

    // Calculation details live inside <details>
    const toggles = screen.getAllByText("Ver cálculo");
    expect(toggles.length).toBe(2);
    await userEvent.click(toggles[1]);
    expect(screen.getAllByText(/Modelo de equilíbrio do carbonato/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Incerteza:/).length).toBeGreaterThan(0);
  });

  it("mostra o aviso legal junto das doses", () => {
    render(<DosageCard dosages={calcDosages(base, 40000)} products={[]} measurementId="m1" />);
    expect(screen.getByText(/Não substituem o rótulo, a FDS\/FISPQ do\s+produto nem a avaliação de um profissional/)).toBeTruthy();
  });

  it("recomendação de redução mostra a nota específica (troca parcial de água)", () => {
    const dosages = calcDosages({ ...base, ph: 7.4, alkalinity: 100, cya: 100, chlorine: 8 }, 40000);
    render(<DosageCard dosages={dosages} products={[]} measurementId="m1" />);
    expect(screen.getByText(/Troque cerca de 50% da água/)).toBeTruthy();
  });

  it("sem correções → mensagem de tudo ok", () => {
    render(<DosageCard dosages={[]} products={[]} measurementId="m1" />);
    expect(screen.getByText("Nenhuma correção necessária!")).toBeTruthy();
  });
});
