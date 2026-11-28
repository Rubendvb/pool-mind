// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/(app)/actions", () => ({ updatePoolVolume: vi.fn(async () => undefined) }));

import { PoolVolumeCalculator } from "../PoolVolumeCalculator";
import { updatePoolVolume } from "@/app/(app)/actions";
import type { Pool } from "@/types";

afterEach(cleanup);

const pool = (o: Partial<Pool>): Pool => ({
  id: "p1",
  user_id: "u",
  name: "Casa",
  volume: 40000,
  type: "vinil",
  created_at: "2026-01-01",
  shape: "rectangular",
  length_m: 8,
  width_m: 4,
  depth_min_m: 1.2,
  depth_max_m: 1.2,
  ...o,
});

const pools = [pool({}), pool({ id: "p2", name: "Sítio", shape: "free", length_m: null, width_m: null })];

describe("PoolVolumeCalculator — seleção de piscina", () => {
  it("sem seleção, os campos ficam vazios para preencher manualmente", () => {
    render(<PoolVolumeCalculator pool={pools[0]} pools={pools} />);
    expect(screen.getByLabelText("Piscina")).toHaveProperty("value", "");
    expect(screen.getByPlaceholderText("8.00")).toHaveProperty("value", "");
  });

  it("ao selecionar, preenche comprimento e largura e salva o volume na piscina escolhida", async () => {
    const user = userEvent.setup();
    render(<PoolVolumeCalculator pool={pools[1]} pools={pools} />);
    await user.selectOptions(screen.getByLabelText("Piscina"), "p1");
    expect(screen.getByPlaceholderText("8.00")).toHaveProperty("value", "8");
    expect(screen.getByPlaceholderText("4.00")).toHaveProperty("value", "4");
    // 8 × 4 × 1,2 m = 38,4 m³
    expect(screen.getByText("38.400")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Usar este volume em Casa/ }));
    expect(updatePoolVolume).toHaveBeenCalledWith("p1", 38400);
  });

  it("piscina sem medidas cadastradas avisa e mantém o preenchimento manual", async () => {
    const user = userEvent.setup();
    render(<PoolVolumeCalculator pool={pools[0]} pools={pools} />);
    await user.selectOptions(screen.getByLabelText("Piscina"), "p2");
    expect(screen.getByText(/não tem medidas cadastradas/)).toBeTruthy();
    expect(screen.getByPlaceholderText("8.00")).toHaveProperty("value", "");
  });
});
