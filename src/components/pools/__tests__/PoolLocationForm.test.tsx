// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PoolLocationButton } from "../PoolLocationButton";
import { PoolLocationForm } from "../PoolLocationForm";
import { installDialogStub } from "@/test/dialogStub";
import { PROMPT_TIMEOUT_MS } from "@/lib/geolocation-client";

installDialogStub();

const actions = vi.hoisted(() => ({ searchCities: vi.fn(), setPoolLocation: vi.fn() }));
vi.mock("@/app/(app)/piscinas/actions", () => actions);
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

type Success = (p: { coords: { latitude: number; longitude: number; accuracy: number } }) => void;
type Failure = (e: { code: number }) => void;
const getCurrentPosition = vi.fn<(ok: Success, fail: Failure, options: PositionOptions) => void>();

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const CAMPINAS = { city: "Campinas", locality: "Centro", principalSubdivision: "São Paulo", countryCode: "BR" };

const position = (accuracy = 30) => ({ coords: { latitude: -22.905561, longitude: -47.060834, accuracy } });
const locate = () => userEvent.click(screen.getByRole("button", { name: "Usar a localização do aparelho" }));

beforeEach(() => {
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(CAMPINAS)));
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
  it("só pede a localização no clique e salva o nome do lugar, e só a posição arredondada sai do aparelho", async () => {
    getCurrentPosition.mockImplementation((ok) => ok(position()));
    render(<PoolLocationForm poolId="p" current={null} />);
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await locate();
    // The place name's parser loads on demand (geolocation-client.ts): wait for it
    await waitFor(() =>
      expect(actions.setPoolLocation.mock.calls).toEqual([
        ["p", { label: "Campinas, São Paulo, BR", latitude: -22.91, longitude: -47.06 }],
      ])
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const params = new URL(fetchMock.mock.calls[0][0]).searchParams;
    expect(Object.fromEntries(params)).toEqual({ latitude: "-22.91", longitude: "-47.06", localityLanguage: "pt" });
  });

  it.each([
    ["sem conexão", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["erro HTTP", async () => new Response(JSON.stringify(CAMPINAS), { status: 402 })],
    ["resposta inválida", async () => new Response("<html>")],
    ["lugar sem nome", async () => new Response(JSON.stringify({ city: "", locality: "" }))],
  ])("nome indisponível (%s): salva mesmo assim, com o texto padrão", async (_case, respond) => {
    fetchMock.mockImplementation(respond);
    getCurrentPosition.mockImplementation((ok) => ok(position()));
    render(<PoolLocationForm poolId="p" current={null} />);
    await locate();
    await waitFor(() =>
      expect(actions.setPoolLocation.mock.calls).toEqual([
        ["p", { label: "Local marcado pelo aparelho", latitude: -22.91, longitude: -47.06 }],
      ])
    );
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
    expect(fetchMock).not.toHaveBeenCalled();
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

  it("pedido ignorado: depois do prazo, avisa e libera o botão", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      getCurrentPosition.mockImplementation(() => {});
      render(<PoolLocationForm poolId="p" current={null} />);
      await locate();
      expect(screen.getByRole("button", { name: /Localizando/ })).toBeTruthy();
      await act(async () => vi.advanceTimersByTime(PROMPT_TIMEOUT_MS));
      expect((await screen.findByRole("alert")).textContent).toContain("Sem resposta");
      expect((screen.getByRole("button", { name: "Usar a localização do aparelho" }) as HTMLButtonElement).disabled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("trocar um local já salvo", () => {
  const city = (label: string) => ({ label, latitude: 1, longitude: 2 });
  const searchAndPick = async (name: string) => {
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.type(screen.getByRole("searchbox"), name);
    await userEvent.click(screen.getByRole("button", { name: "Buscar" }));
    await userEvent.click(await screen.findByRole("button", { name }));
  };
  beforeEach(() => {
    actions.searchCities.mockImplementation(async (name: string) => ({ cities: [city(name)] }));
    getCurrentPosition.mockImplementation((ok) => ok(position()));
  });

  it("salva uma cidade, troca por outra e depois usa o aparelho", async () => {
    const { rerender } = render(<PoolLocationForm poolId="p" current={null} />);
    for (const name of ["Campinas", "Santos"]) {
      await searchAndPick(name);
      rerender(<PoolLocationForm poolId="p" current={name} />);
    }
    await locate();
    expect(actions.setPoolLocation.mock.calls.map((c) => c[1].label)).toEqual([
      "Campinas", "Santos", "Campinas, São Paulo, BR",
    ]);
  });

  it("no card: abre em modal, salva e fecha; com erro, continua aberto", async () => {
    render(
      <div data-testid="card">
        <PoolLocationButton poolId="p" current="Campinas" className="">Alterar local</PoolLocationButton>
      </div>
    );
    const open = () => userEvent.click(screen.getByRole("button", { name: "Alterar local" }));

    await open();
    // Native modal: the top layer keeps the .glass card from confining it
    expect(screen.getByRole("dialog").tagName).toBe("DIALOG");
    actions.setPoolLocation.mockResolvedValueOnce({ error: "Falhou" });
    await locate();
    expect((await screen.findByRole("alert")).textContent).toContain("Falhou");
    expect(screen.getByRole("dialog")).toBeTruthy();

    await searchAndPick("Santos");
    expect(screen.queryByRole("dialog")).toBeNull();

    await open();
    await userEvent.click(screen.getByRole("button", { name: /Remover/ }));
    expect(actions.setPoolLocation).toHaveBeenLastCalledWith("p", null);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
