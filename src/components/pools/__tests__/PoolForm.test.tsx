// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/(app)/piscinas/actions", () => ({
  createPool: vi.fn(async () => ({ id: "x" })),
  updatePool: vi.fn(async () => undefined),
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { PoolForm } from "../PoolForm";
import { createPool } from "@/app/(app)/piscinas/actions";

afterEach(cleanup);

describe("PoolForm", () => {
  it("retangular: calcula o volume ao vivo a partir das medidas", async () => {
    const user = userEvent.setup();
    render(<PoolForm />);
    await user.type(screen.getByLabelText("Comprimento"), "8");
    await user.type(screen.getByLabelText("Largura"), "4");
    await user.type(screen.getByLabelText("Profundidade mínima"), "1");
    await user.type(screen.getByLabelText("Profundidade máxima"), "1.8");
    expect(screen.getByText("44.800 L")).toBeTruthy();
    expect(screen.getByText(/área 32 m²/)).toBeTruthy();
  });

  it("redonda mostra diâmetro e esconde comprimento/largura", async () => {
    const user = userEvent.setup();
    render(<PoolForm />);
    await user.click(screen.getByRole("radio", { name: /Redonda/ }));
    expect(screen.getByLabelText("Diâmetro")).toBeTruthy();
    expect(screen.queryByLabelText("Comprimento")).toBeNull();
    expect(screen.queryByLabelText("Largura")).toBeNull();
  });

  it("formato livre pede o volume diretamente", async () => {
    const user = userEvent.setup();
    render(<PoolForm />);
    await user.click(screen.getByRole("radio", { name: /Livre/ }));
    expect(screen.getByLabelText("Volume *")).toBeTruthy();
    expect(screen.queryByLabelText("Profundidade mínima")).toBeNull();
  });

  it("envia o formato escolhido junto com o formulário", async () => {
    const user = userEvent.setup();
    render(<PoolForm />);
    await user.click(screen.getByRole("radio", { name: /Quadrada/ }));
    await user.type(screen.getByLabelText("Lado"), "5");
    await user.type(screen.getByLabelText("Profundidade mínima"), "1.2");
    await user.click(screen.getByRole("button", { name: "Criar piscina" }));
    const fd = vi.mocked(createPool).mock.calls[0][0] as FormData;
    expect(fd.get("shape")).toBe("square");
    expect(fd.get("length_m")).toBe("5");
  });

  it("edição carrega os dados da piscina", () => {
    render(
      <PoolForm
        pool={{
          id: "p", user_id: "u", name: "Casa", volume: 15080, type: "fibra", created_at: "",
          shape: "round", diameter_m: 4, depth_max_m: 1.2,
        }}
      />
    );
    expect((screen.getByLabelText("Nome *") as HTMLInputElement).value).toBe("Casa");
    expect(screen.getByText("15.080 L")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Salvar alterações" })).toBeTruthy();
  });
});
