// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NotificationSetup } from "../NotificationSetup";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/a";

function fakeSub(endpoint = ENDPOINT) {
  return { endpoint, toJSON: () => ({ endpoint, keys: { p256dh: "k", auth: "s" } }), unsubscribe: vi.fn(async () => true) };
}

let current: ReturnType<typeof fakeSub> | null;
const pushManager = { getSubscription: vi.fn(async () => current), subscribe: vi.fn() };
const fetchMock = vi.fn();

beforeEach(() => {
  current = null;
  pushManager.subscribe.mockReset();
  fetchMock.mockReset();
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "pub");
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("Notification", { permission: "granted" });
  vi.stubGlobal("PushManager", function PushManager() {});
  const reg = { pushManager };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { ready: Promise.resolve(reg), getRegistration: vi.fn(async () => reg) },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const json = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

describe("NotificationSetup", () => {
  it("permissão concedida mas sem inscrição (ex.: depois de sair e entrar) → oferece Ativar", async () => {
    render(<NotificationSetup />);
    expect(await screen.findByRole("button", { name: "Ativar" })).toBeTruthy();
  });

  it("com inscrição → Ativas", async () => {
    current = fakeSub();
    render(<NotificationSetup />);
    expect(await screen.findByRole("button", { name: "Desativar" })).toBeTruthy();
  });

  it("inscrição presa a outra conta (409) → renova e salva", async () => {
    const old = fakeSub();
    const fresh = fakeSub("https://fcm.googleapis.com/fcm/send/b");
    pushManager.subscribe.mockResolvedValueOnce(old).mockResolvedValueOnce(fresh);
    fetchMock.mockResolvedValueOnce(json(409, { error: { code: "ENDPOINT_TAKEN" } })).mockResolvedValueOnce(json(200, { ok: true }));
    const user = userEvent.setup();
    render(<NotificationSetup />);
    await user.click(await screen.findByRole("button", { name: "Ativar" }));
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).endpoint).toBe(fresh.endpoint);
    expect(await screen.findByRole("button", { name: "Desativar" })).toBeTruthy();
  });

  it("servidor recusa → mostra a mensagem dele e não deixa inscrição solta (antes: 'Ativas' mesmo assim)", async () => {
    const sub = fakeSub();
    pushManager.subscribe.mockResolvedValue(sub);
    fetchMock.mockResolvedValue(json(400, { error: { message: "Serviço de notificação não suportado neste navegador" } }));
    const user = userEvent.setup();
    render(<NotificationSetup />);
    await user.click(await screen.findByRole("button", { name: "Ativar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/não suportado/);
    expect(sub.unsubscribe).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Ativar" })).toBeTruthy();
  });

  it("sessão vencida (fetch segue o redirecionamento para /login: 200 com HTML) → não conta como salvo", async () => {
    const sub = fakeSub();
    pushManager.subscribe.mockResolvedValue(sub);
    fetchMock.mockResolvedValue({ ok: true, status: 200, redirected: true, json: async () => Promise.reject(new SyntaxError("HTML")) });
    const user = userEvent.setup();
    render(<NotificationSetup />);
    await user.click(await screen.findByRole("button", { name: "Ativar" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Sua sessão expirou. Entre de novo para ativar as notificações.");
    expect(sub.unsubscribe).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Ativar" })).toBeTruthy();
  });

  it("erro do navegador (inglês) → mensagem genérica em pt-BR", async () => {
    pushManager.subscribe.mockRejectedValue(new DOMException("Registration failed - push service error", "AbortError"));
    const user = userEvent.setup();
    render(<NotificationSetup />);
    await user.click(await screen.findByRole("button", { name: "Ativar" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Não foi possível ativar as notificações. Tente de novo.");
  });
});
