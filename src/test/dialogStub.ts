/**
 * jsdom has no showModal()/close(). Minimal stand-in for component tests: it toggles `open`
 * and fires `close`. Esc, the top layer and inertness are the browser's job (not tested here).
 */
export function installDialogStub() {
  const proto = HTMLDialogElement.prototype;
  if (typeof proto.showModal === "function" && !("__stub" in proto)) return;
  Object.assign(proto, {
    __stub: true,
    showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
    close(this: HTMLDialogElement) {
      if (!this.hasAttribute("open")) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    },
  });
}
