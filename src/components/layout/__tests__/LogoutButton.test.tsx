// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const signOut = vi.fn(async () => undefined);
vi.mock("@/app/login/actions", () => ({ signOut: () => signOut() }));

const { LogoutButton } = await import("../LogoutButton");

const cacheStore = { keys: vi.fn(async () => ["pool-mind-v5", "outro"]), delete: vi.fn<(key: string) => Promise<boolean>>(async () => true) };

beforeEach(() => {
  signOut.mockClear();
  cacheStore.delete.mockClear();
  vi.stubGlobal("caches", cacheStore);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("LogoutButton", () => {
  it("apaga as páginas guardadas no aparelho e cancela o push antes de sair", async () => {
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/a", unsubscribe: vi.fn(async () => true) };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) },
    });
    render(<LogoutButton />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Sair" }));
    expect(cacheStore.delete.mock.calls.map((c) => c[0])).toEqual(["pool-mind-v5", "outro"]);
    expect(sub.unsubscribe).toHaveBeenCalled();
    expect(signOut).toHaveBeenCalled();
  });

  it("sem service worker ativo não trava (antes: esperava .ready para sempre)", async () => {
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: new Promise(() => {}), getRegistration: async () => undefined },
    });
    render(<LogoutButton />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Sair" }));
    expect(signOut).toHaveBeenCalled();
  });

  it("servidor fora do ar: ainda cancela a inscrição no navegador e sai", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    const sub = { endpoint: "e", unsubscribe: vi.fn(async () => true) };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) },
    });
    render(<LogoutButton />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Sair" }));
    expect(sub.unsubscribe).toHaveBeenCalled();
    expect(signOut).toHaveBeenCalled();
  });
});
