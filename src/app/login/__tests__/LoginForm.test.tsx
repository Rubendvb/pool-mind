// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const requestPasswordReset = vi.fn<(fd: FormData) => Promise<{ message: string }>>(async () => ({
  message: "Se houver uma conta com este e-mail, enviamos um link.",
}));
vi.mock("../actions", () => ({
  signInWithEmail: vi.fn(),
  signUpWithEmail: vi.fn(),
  requestPasswordReset: (fd: FormData) => requestPasswordReset(fd),
}));

const { LoginForm } = await import("../LoginForm");

afterEach(cleanup);

describe("LoginForm — esqueci minha senha", () => {
  it("troca para o modo de recuperação: sem campo de senha e botão próprio", async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    expect(screen.getByLabelText("Senha")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Esqueci minha senha" }));
    expect(screen.queryByLabelText("Senha")).toBeNull();
    await user.type(screen.getByLabelText("E-mail"), "ana@example.com");
    await user.click(screen.getByRole("button", { name: "Enviar link para nova senha" }));
    expect(requestPasswordReset).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("status")).toHaveProperty("textContent", expect.stringMatching(/Se houver uma conta/));
    await user.click(screen.getByRole("button", { name: "Voltar para o login" }));
    expect(screen.getByLabelText("Senha")).toBeTruthy();
  });

  it("chegada com link expirado: aviso e modo de recuperação", () => {
    render(<LoginForm notice="O link expirou" initialMode="forgot" />);
    expect(screen.getByRole("alert").textContent).toBe("O link expirou");
    expect(screen.getByRole("button", { name: "Enviar link para nova senha" })).toBeTruthy();
  });
});
