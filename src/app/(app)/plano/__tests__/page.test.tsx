// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

// Server Component rendered with its data mocked: checks what the page always shows
vi.mock("next/navigation", () => ({ redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/lib/supabase/queries", () => ({
  getPool: async () => ({ id: "p1", name: "Casa", volume: 30000, type: "vinil", organization_id: "o1" }),
  forActivePool: (fn: (id: string) => unknown) => fn("p1"),
  getActivePlan: async () => null,
  getMeasurements: async () => [],
  getPlanHistory: async () => [],
  getVisibleProducts: async () => [],
  getPoolAccess: async () => "manage",
  getCarryOverSteps: async () => [],
}));
vi.mock("@/components/treatment/PlanStepper", () => ({ PlanStepper: () => null }));
vi.mock("@/components/treatment/PlanButtons", () => ({
  CancelPlanButton: () => null,
  CreatePlanButton: () => null,
  RegeneratePlanButton: () => null,
}));
vi.mock("@/components/pools/SharedPoolNotice", () => ({ SharedPoolNotice: () => null }));

const { default: PlanoPage } = await import("../page");

afterEach(cleanup);

describe("/plano", () => {
  it("mostra o aviso legal", async () => {
    render(await PlanoPage());
    expect(
      screen.getByText(/estimativas baseadas nos dados informados e não substituem as instruções do fabricante, a FDS\/FISPQ/)
    ).toBeTruthy();
  });
});
