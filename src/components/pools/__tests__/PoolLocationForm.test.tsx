// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PoolLocationForm } from "../PoolLocationForm";

const actions = vi.hoisted(() => ({ searchCities: vi.fn(), setPoolLocation: vi.fn() }));
vi.mock("@/app/(app)/piscinas/actions", () => actions);
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

type Success = (p: { coords: { latitude: number; longitude: number; accuracy: number } }) => void;
type Failure = (e: { code: number }) => void;
const getCurrentPosition = vi.fn<(ok: Success, fail: Failure, options: PositionOptions) => void>();

const position = (accuracy = 30) => ({ coords: { latitude: -22.905561, longitude: -47.060834, accuracy } });
const locate = () => userEvent.click(screen.getByRole("button", { name: "Usar a localização do aparelho" }));

beforeEach(() => {
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition }, configurable: true });
  actions.setPoolLocation.mockResolvedValue(undefined);
  actions.searchCities.mockResolvedValue({ cities: [] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("PoolLocationForm: localização do aparelho", () => {
  it("só pede a localização no clique e envia a posição já arredondada", async () => {
    getCurrentPosition.mockImplementation((ok) => ok(position()));
    render(<PoolLocationForm poolId="p" current={null} />);
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await locate();
    expect(actions.setPoolLocation.mock.calls).toEqual([
      ["p", { label: "Local marcado pelo aparelho", latitude: -22.91, longitude: -47.06 }],
    ]);
  });

  it.each([
    [1, "Sem permissão"],
    [2, "Não foi possível obter"],
    [3, "demorou demais"],
  ])("erro %i do navegador: explica e não salva", async (code, message) => {
    getCurrentPosition.mockImplementation((_ok, fail) => fail({ code }));
    render(<PoolLocationForm poolId="p" current={null} />);
    await locate();
    expect((await screen.findByRole("alert")).textContent).toContain(message);
    expect(actions.setPoolLocation).not.toHaveBeenCalled();
  });

  it("recusa posição imprecisa", async () => {
    getCurrentPosition.mockImplementation((ok) => ok(position(25_000)));
    render(<PoolLocationForm poolId="p" current={null} />);
    await locate();
    expect((await screen.findByRole("alert")).textContent).toContain("imprecisa");
    expect(actions.setPoolLocation).not.toHaveBeenCalled();
  });

  it("fora de https, avisa sem chamar o navegador", async () => {
    vi.stubGlobal("isSecureContext", false);
    render(<PoolLocationForm poolId="p" current={null} />);
    await locate();
    expect((await screen.findByRole("alert")).textContent).toContain("https");
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("pedido ignorado não trava a busca, e a posição atrasada não é salva", async () => {
    let late!: Success;
    getCurrentPosition.mockImplementation((ok) => void (late = ok));
    render(<PoolLocationForm poolId="p" current={null} />);
    await locate();
    await userEvent.type(screen.getByRole("searchbox"), "Campinas");
    await userEvent.click(screen.getByRole("button", { name: "Buscar" }));
    expect(actions.searchCities).toHaveBeenCalledWith("Campinas");
    await act(async () => late(position()));
    expect(actions.setPoolLocation).not.toHaveBeenCalled();
  });
});
