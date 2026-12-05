import { describe, expect, it } from "vitest";
import { BROWSER_PLACE_NAME_ORIGIN, buildCsp, securityHeaders } from "@/lib/security/headers";

const directive = (csp: string, name: string) =>
  csp.split("; ").find((d) => d.startsWith(`${name} `))?.split(" ").slice(1) ?? [];

describe("buildCsp", () => {
  const prod = buildCsp({ supabaseUrl: "https://abc.supabase.co", dev: false });

  it("bloqueia o app dentro de iframes de outros sites e plugins", () => {
    expect(directive(prod, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(prod, "object-src")).toEqual(["'none'"]);
    expect(directive(prod, "base-uri")).toEqual(["'self'"]);
    expect(directive(prod, "form-action")).toEqual(["'self'"]);
  });

  it("libera o Supabase (https e wss) e só a origem, sem caminho", () => {
    const connect = directive(prod, "connect-src");
    expect(connect).toContain("https://abc.supabase.co");
    expect(connect).toContain("wss://abc.supabase.co");
    expect(directive(prod, "img-src")).toContain("https://abc.supabase.co");
    expect(buildCsp({ supabaseUrl: "https://abc.supabase.co/rest/v1", dev: false })).not.toContain("/rest");
  });

  it("Supabase local (http) usa ws", () => {
    const csp = buildCsp({ supabaseUrl: "http://127.0.0.1:54321", dev: true });
    expect(directive(csp, "connect-src")).toContain("ws://127.0.0.1:54321");
  });

  it("libera a BigDataCloud, chamada pelo navegador", () => {
    // geolocation-client.ts builds its URL from this same constant
    expect(directive(prod, "connect-src")).toContain(BROWSER_PLACE_NAME_ORIGIN);
  });

  it("eval e ws: só em desenvolvimento; https forçado só em produção", () => {
    expect(directive(prod, "script-src")).not.toContain("'unsafe-eval'");
    expect(prod).toContain("upgrade-insecure-requests");
    const dev = buildCsp({ supabaseUrl: "https://abc.supabase.co", dev: true });
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(dev).not.toContain("upgrade-insecure-requests");
  });

  it("URL do Supabase ausente ou inválida não quebra a política", () => {
    for (const supabaseUrl of [undefined, "não é url"]) {
      expect(directive(buildCsp({ supabaseUrl, dev: false }), "connect-src")).toEqual(["'self'", BROWSER_PLACE_NAME_ORIGIN]);
    }
  });
});

describe("securityHeaders", () => {
  const keys = (dev: boolean) => securityHeaders({ supabaseUrl: "https://abc.supabase.co", dev }).map((h) => h.key);

  it("envia os cabeçalhos de proteção", () => {
    expect(keys(false)).toEqual([
      "Content-Security-Policy", "X-Frame-Options", "X-Content-Type-Options",
      "Referrer-Policy", "Permissions-Policy", "Strict-Transport-Security",
    ]);
  });

  it("sem HSTS em desenvolvimento (localhost em http)", () => {
    expect(keys(true)).not.toContain("Strict-Transport-Security");
  });

  it("localização liberada só para o próprio app", () => {
    const pp = securityHeaders({ dev: false }).find((h) => h.key === "Permissions-Policy")!.value;
    expect(pp).toContain("geolocation=(self)");
  });
});
