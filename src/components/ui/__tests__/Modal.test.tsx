// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Modal } from "../Modal";
import { installDialogStub } from "@/test/dialogStub";

beforeAll(installDialogStub);
afterEach(cleanup);

function renderModal(props: Partial<React.ComponentProps<typeof Modal>> = {}) {
  const defaults = {
    open: true,
    onClose: vi.fn(),
    title: "Título do Modal",
    children: <p>Conteúdo</p>,
  };
  return render(<Modal {...defaults} {...props} />);
}

describe("Modal", () => {
  describe("renderização condicional", () => {
    it("não renderiza nada quando open=false", () => {
      renderModal({ open: false });
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("abre um <dialog> nativo como modal quando open=true", () => {
      const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
      renderModal();
      const dialog = screen.getByRole("dialog");
      expect(dialog.tagName).toBe("DIALOG");
      expect(showModal).toHaveBeenCalledOnce();
      showModal.mockRestore();
    });

    it("exibe o título e os children", () => {
      renderModal({ title: "Meu Título", children: <span>Filho do modal</span> });
      expect(screen.getByRole("heading", { name: "Meu Título" })).toBeDefined();
      expect(screen.getByText("Filho do modal")).toBeDefined();
    });
  });

  describe("acessibilidade", () => {
    it("usa a semântica nativa (sem role nem aria-modal manuais) e aria-labelledby no título", () => {
      renderModal({ title: "Teste" });
      const dialog = screen.getByRole("dialog");
      expect(dialog.hasAttribute("role")).toBe(false);
      expect(dialog.hasAttribute("aria-modal")).toBe(false);
      expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent).toBe("Teste");
    });

    it("permite fechar clicando fora (closedby=any)", () => {
      renderModal();
      expect(screen.getByRole("dialog").getAttribute("closedby")).toBe("any");
    });

    it("não trava o scroll do body", () => {
      renderModal();
      expect(document.body.className).toBe("");
    });
  });

  describe("fechamento", () => {
    it("botão ✕ chama onClose", async () => {
      const onClose = vi.fn();
      renderModal({ onClose });
      await userEvent.click(screen.getByLabelText("Fechar"));
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("clique no fundo chama onClose onde não há closedby (Safari)", () => {
      const onClose = vi.fn();
      renderModal({ onClose });
      const dialog = screen.getByRole("dialog");
      // jsdom: the dialog's box is 0×0 at the origin, so (50, 50) is on the backdrop
      fireEvent.pointerDown(dialog, { clientX: 50, clientY: 50 });
      fireEvent.pointerUp(dialog, { clientX: 50, clientY: 50 });
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("arrastar de dentro para fora não fecha", () => {
      const onClose = vi.fn();
      renderModal({ onClose });
      const dialog = screen.getByRole("dialog");
      fireEvent.pointerDown(dialog, { clientX: 0, clientY: 0 });
      fireEvent.pointerUp(dialog, { clientX: 50, clientY: 50 });
      expect(onClose).not.toHaveBeenCalled();
    });

    it("Esc / toque fora (cancel): não fecha sozinho, pede ao pai", () => {
      const onClose = vi.fn();
      renderModal({ onClose });
      const dialog = screen.getByRole("dialog") as HTMLDialogElement;
      const cancel = new Event("cancel", { cancelable: true });
      dialog.dispatchEvent(cancel);
      expect(cancel.defaultPrevented).toBe(true);
      expect(onClose).toHaveBeenCalledOnce();
      expect(dialog.open).toBe(true);
    });

    it("pai que recusa (ex.: salvando) mantém o dialog aberto, mesmo se o navegador forçar o fechamento", () => {
      const onClose = vi.fn(); // never sets open=false
      renderModal({ onClose });
      const dialog = screen.getByRole("dialog") as HTMLDialogElement;
      dialog.close(); // Esc without a cancelable cancel
      expect(onClose).toHaveBeenCalledOnce();
      expect(dialog.open).toBe(true);
    });

    it("fechar pelo pai (open=false) não chama onClose de novo", () => {
      const onClose = vi.fn();
      const { rerender } = renderModal({ onClose });
      rerender(<Modal open={false} onClose={onClose} title="t">x</Modal>);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
