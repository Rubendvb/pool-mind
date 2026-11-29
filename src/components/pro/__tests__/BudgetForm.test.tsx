// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BudgetForm } from "../BudgetForm";

const { saveBudget, push } = vi.hoisted(() => ({ saveBudget: vi.fn(), push: vi.fn() }));
vi.mock("@/app/(app)/pro/orcamentos/actions", () => ({ saveBudget }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

const clients = [{ id: "c1", name: "Cliente X" }];

describe("BudgetForm", () => {
  beforeEach(() => {
    cleanup();
    saveBudget.mockReset();
    push.mockReset();
  });

  it("adds a line with focus, totals with comma decimals and sends the items", async () => {
    const user = userEvent.setup();
    saveBudget.mockResolvedValue({ id: "b1" });
    render(<BudgetForm clients={clients} defaultClientId="c1" />);

    await user.type(screen.getByLabelText(/Título/), "Areia");
    await user.type(screen.getByLabelText(/Descrição/), "Mão de obra");
    await user.type(screen.getByLabelText(/Preço unitário/), "100,50");
    await user.click(screen.getByRole("button", { name: "+ Item" }));
    const second = screen.getAllByLabelText(/Descrição/)[1];
    expect(document.activeElement).toBe(second);
    await user.type(second, "Areia");
    await user.click(screen.getAllByLabelText("Produto")[1]);
    await user.type(screen.getAllByLabelText(/Preço unitário/)[1], "50");
    await user.type(screen.getByLabelText(/Desconto/), "10");
    expect(screen.getByText("Total").parentElement?.textContent).toContain("140,50");

    await user.click(screen.getByRole("button", { name: "Criar orçamento" }));
    expect(saveBudget).toHaveBeenCalledWith(null, "c1", expect.objectContaining({
      title: "Areia",
      discount: "10",
      items: [
        { kind: "service", description: "Mão de obra", quantity: "1", unit_price: "100,50" },
        { kind: "product", description: "Areia", quantity: "1", unit_price: "50" },
      ],
    }));
    expect(push).toHaveBeenCalledWith("/pro/orcamentos/b1");
    // Still disabled: a second click would create another budget
    expect(screen.getByRole("button", { name: "Salvando…" })).toHaveProperty("disabled", true);
  });

  it("removes the right line and shows the server error", async () => {
    const user = userEvent.setup();
    saveBudget.mockResolvedValue({ error: "Cliente não encontrado" });
    render(
      <BudgetForm
        clients={[]}
        draft={{
          id: "b1", clientId: "c1", title: "T", validUntil: null, notes: null, discount: 0,
          items: [
            { kind: "service", description: "Primeiro", quantity: 1.5, unit_price: 10 },
            { kind: "product", description: "Segundo", quantity: 2, unit_price: 5 },
          ],
        }}
      />
    );
    await user.click(screen.getByRole("button", { name: "Remover item 1" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "+ Item" }));
    await user.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    expect(saveBudget).toHaveBeenCalledWith("b1", "c1", expect.objectContaining({
      items: [{ kind: "product", description: "Segundo", quantity: "2", unit_price: "5" }],
    }));
    expect((await screen.findByRole("alert")).textContent).toContain("Cliente não encontrado");
  });
});
