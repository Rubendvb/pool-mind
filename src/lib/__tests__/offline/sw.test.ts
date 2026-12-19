import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { OFFLINE_CACHE } from "@/lib/offline/cache";

// Runs public/sw.js against a minimal service worker global (handlers, Cache
// Storage, clients, fetch) to check what it stores and how it reacts.

const SOURCE = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
const ORIGIN = "https://app.test";

type Res = { ok: boolean; status: number; redirected: boolean; type: string; clone: () => Res };
const res = (over: Partial<Omit<Res, "clone">> = {}): Res => {
  const r = { ok: true, status: 200, redirected: false, type: "basic", ...over } as Res;
  r.clone = () => r;
  return r;
};

/* eslint-disable @typescript-eslint/no-explicit-any */
function loadSw(hostname = "app.test") {
  const handlers: Record<string, (event: any) => void> = {};
  const store = new Map<string, unknown>();
  const key = (req: string | { url: string }) => (typeof req === "string" ? new URL(req, ORIGIN).href : req.url);
  const cache = {
    put: vi.fn(async (req: any, value: unknown) => void store.set(key(req), value)),
    addAll: vi.fn(async () => undefined),
  };
  const caches = {
    open: vi.fn(async () => cache),
    match: vi.fn(async (req: any) => store.get(key(req))),
    keys: vi.fn(async () => []),
    delete: vi.fn(),
  };
  const clients = { matchAll: vi.fn(async (): Promise<any[]> => []), openWindow: vi.fn(async () => null), claim: vi.fn() };
  const showNotification = vi.fn(async () => undefined);
  const self = {
    location: new URL(`https://${hostname}/sw.js`),
    addEventListener: (type: string, fn: (event: any) => void) => void (handlers[type] = fn),
    registration: { showNotification, navigationPreload: { enable: vi.fn() }, unregister: vi.fn() },
    skipWaiting: vi.fn(),
    clients,
  };
  const fetch = vi.fn();
  new Function("self", "caches", "clients", "fetch", SOURCE)(self, caches, clients, fetch);
  return { handlers, store, cache, clients, fetch, showNotification };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

async function navigate(sw: ReturnType<typeof loadSw>, path: string, answer: Res | Error) {
  sw.fetch.mockImplementation(async () => {
    if (answer instanceof Error) throw answer;
    return answer;
  });
  let responded: Promise<unknown> | undefined;
  sw.handlers.fetch({
    request: { method: "GET", url: ORIGIN + path, mode: "navigate" },
    preloadResponse: Promise.resolve(undefined),
    respondWith: (p: Promise<unknown>) => void (responded = p),
  });
  const result = await responded;
  await flush();
  return result;
}

async function event(sw: ReturnType<typeof loadSw>, type: string, payload: object) {
  let pending: Promise<unknown> | undefined;
  sw.handlers[type]({ ...payload, waitUntil: (p: Promise<unknown>) => void (pending = p) });
  await pending;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

describe("sw.js — cache", () => {
  it("CACHE igual a OFFLINE_CACHE (as páginas guardadas pelo atendimento são servidas offline)", () => {
    expect(SOURCE.match(/const CACHE = "([^"]+)"/)?.[1]).toBe(OFFLINE_CACHE);
  });

  it("guarda a página que o servidor respondeu", async () => {
    const sw = loadSw();
    const page = res();
    expect(await navigate(sw, "/medicoes", page)).toBe(page);
    expect(sw.store.get(`${ORIGIN}/medicoes`)).toBe(page);
  });

  it.each([
    ["redirecionamento seguido (ex.: /login)", res({ redirected: true })],
    ["redirecionamento manual da navegação", res({ ok: false, status: 0, type: "opaqueredirect" })],
    ["erro do servidor", res({ ok: false, status: 500 })],
  ])("não guarda %s, mas entrega a resposta", async (_, answer) => {
    const sw = loadSw();
    expect(await navigate(sw, "/medicoes", answer)).toBe(answer);
    expect(sw.cache.put).not.toHaveBeenCalled();
  });

  it("erro do servidor não apaga a cópia boa; offline usa a cópia", async () => {
    const sw = loadSw();
    const good = res();
    await navigate(sw, "/tarefas", good);
    await navigate(sw, "/tarefas", res({ ok: false, status: 503 }));
    expect(await navigate(sw, "/tarefas", new TypeError("Failed to fetch"))).toBe(good);
  });

  it.each(["/pro/financeiro", "/pro/orcamentos/abc", "/redefinir-senha"])("%s nunca é guardada", async (path) => {
    const sw = loadSw();
    await navigate(sw, path, res());
    expect(sw.cache.put).not.toHaveBeenCalled();
  });

  it("asset estático com erro não fica preso no cache", async () => {
    const sw = loadSw();
    sw.fetch.mockResolvedValue(res({ ok: false, status: 404 }));
    let responded: Promise<unknown> | undefined;
    sw.handlers.fetch({
      request: { method: "GET", url: `${ORIGIN}/_next/static/chunks/x.js`, mode: "no-cors" },
      respondWith: (p: Promise<unknown>) => void (responded = p),
    });
    await responded;
    await flush();
    expect(sw.cache.put).not.toHaveBeenCalled();
  });

  it("instalação guarda só as páginas que o servidor respondeu (sessão expirada → nada de login no lugar)", async () => {
    const sw = loadSw();
    sw.fetch.mockImplementation(async (url: string) => {
      if (url === "/") return res({ redirected: true });
      if (url === "/pro") throw new TypeError("offline");
      return res();
    });
    let pending: Promise<unknown> | undefined;
    sw.handlers.install({ waitUntil: (p: Promise<unknown>) => void (pending = p) });
    await pending;
    const stored = sw.cache.put.mock.calls.map((c) => c[0]);
    expect(stored).not.toContain("/");
    expect(stored).not.toContain("/pro");
    expect(stored).toContain("/medicoes");
  });

  it("em localhost não intercepta nada", () => {
    const sw = loadSw("localhost");
    const respondWith = vi.fn();
    sw.handlers.fetch({ request: { method: "GET", url: "http://localhost/", mode: "navigate" }, respondWith });
    expect(respondWith).not.toHaveBeenCalled();
  });
});

describe("sw.js — notificações", () => {
  it("usa a tag do aviso (tarefas e medição não se substituem)", async () => {
    const sw = loadSw();
    await event(sw, "push", { data: { json: () => ({ title: "T", tag: "measurement", url: "/medicoes" }) } });
    expect(sw.showNotification).toHaveBeenCalledWith("T", expect.objectContaining({ tag: "measurement" }));
  });

  it("conteúdo que não é JSON ainda mostra uma notificação", async () => {
    const sw = loadSw();
    await event(sw, "push", { data: { json: () => { throw new SyntaxError("x"); } } });
    expect(sw.showNotification).toHaveBeenCalledWith("Pool Mind", expect.any(Object));
  });

  it("clique com o app aberto: traz para frente e abre a página do aviso", async () => {
    const sw = loadSw();
    const client = { url: `${ORIGIN}/configuracoes`, focus: vi.fn(), navigate: vi.fn(async () => client) };
    client.focus.mockResolvedValue(client);
    sw.clients.matchAll.mockResolvedValue([client]);
    await event(sw, "notificationclick", { notification: { close: vi.fn(), data: { url: "/medicoes" } } });
    expect(client.focus).toHaveBeenCalled();
    expect(client.navigate).toHaveBeenCalledWith(`${ORIGIN}/medicoes`);
    expect(sw.clients.openWindow).not.toHaveBeenCalled();
  });

  it("clique sem o app aberto: abre a página; endereço externo vira a página inicial", async () => {
    const sw = loadSw();
    await event(sw, "notificationclick", { notification: { close: vi.fn(), data: { url: "/tarefas" } } });
    expect(sw.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/tarefas`);
    await event(sw, "notificationclick", { notification: { close: vi.fn(), data: { url: "https://evil.example/x" } } });
    expect(sw.clients.openWindow).toHaveBeenLastCalledWith(`${ORIGIN}/`);
  });
});
