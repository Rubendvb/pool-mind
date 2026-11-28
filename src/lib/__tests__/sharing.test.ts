import { describe, expect, it } from "vitest";
import {
  accessError,
  canManage,
  canWrite,
  hasAccess,
  inviteUrl,
  isInviteToken,
  safeNextPath,
  whatsappInviteUrl,
} from "@/lib/sharing";

describe("hasAccess", () => {
  it("ranks manage > write > read", () => {
    expect(hasAccess("manage", "write")).toBe(true);
    expect(hasAccess("write", "write")).toBe(true);
    expect(hasAccess("read", "write")).toBe(false);
    expect(hasAccess("write", "manage")).toBe(false);
    expect(hasAccess(null, "read")).toBe(false);
    expect(hasAccess(undefined, "read")).toBe(false);
  });

  it("canWrite / canManage", () => {
    expect(canWrite("read")).toBe(false);
    expect(canWrite("write")).toBe(true);
    expect(canManage("write")).toBe(false);
    expect(canManage("manage")).toBe(true);
  });
});

describe("accessError", () => {
  it("is null when access is enough", () => {
    expect(accessError("manage", "write")).toBeNull();
  });
  it("hides foreign pools as not found", () => {
    expect(accessError(null, "read")).toBe("Piscina não encontrada");
  });
  it("explains read-only and manager-only", () => {
    expect(accessError("read", "write")).toMatch(/só de leitura/);
    expect(accessError("write", "manage")).toMatch(/administra/);
  });
});

describe("invite tokens and links", () => {
  const token = "a".repeat(32) + "0123456789abcdef0123456789abcdef";

  it("accepts only 64 lowercase hex chars", () => {
    expect(isInviteToken(token)).toBe(true);
    expect(isInviteToken(token.toUpperCase())).toBe(false);
    expect(isInviteToken(token.slice(1))).toBe(false);
    expect(isInviteToken("../" + token.slice(3))).toBe(false);
    expect(isInviteToken(null)).toBe(false);
  });

  it("builds the invite URL without a double slash", () => {
    expect(inviteUrl("https://app.dev/", token)).toBe(`https://app.dev/convite/${token}`);
  });

  it("encodes the WhatsApp message", () => {
    const url = whatsappInviteUrl("Casa & Praia", "https://app.dev/convite/x");
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(url.split("text=")[1])).toContain('"Casa & Praia"');
  });
});

describe("safeNextPath", () => {
  it("keeps same-origin paths", () => {
    expect(safeNextPath("/convite/abc")).toBe("/convite/abc");
    expect(safeNextPath("/piscinas?x=1")).toBe("/piscinas?x=1");
  });
  it("rejects open redirects", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "evil", "", null, undefined, "/\u0000x"]) {
      expect(safeNextPath(bad)).toBe("/");
    }
  });
});
