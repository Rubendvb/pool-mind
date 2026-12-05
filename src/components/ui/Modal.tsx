"use client";
import { useId, useLayoutEffect, useRef } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

/** True when the pointer is outside the dialog's box (on the backdrop) */
function isOutside(e: PointerEvent, dialog: HTMLDialogElement) {
  const r = dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

/**
 * Native modal `<dialog>` (showModal): the browser makes the page inert, keeps the focus inside,
 * draws it in the top layer (a `.glass` ancestor's backdrop-filter no longer traps it), closes
 * it with Esc or the back gesture and gives the focus back to whoever opened it.
 * The page behind doesn't scroll thanks to `overscroll-behavior` in globals.css.
 */
export function Modal({ open, onClose, title, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);

  // Always up to date without re-running the main effect (which would reopen the dialog)
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  // Layout effect: its cleanup runs before React removes the <dialog> from the page
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;

    // Controlled: the dialog only closes when the parent sets open=false (the cleanup below).
    // The parent may refuse, e.g. useModalForm while saving. Esc, the back gesture and a
    // backdrop click (closedby="any") fire `cancel` first: stop it and ask the parent
    const handleCancel = (e: Event) => {
      e.preventDefault();
      onCloseRef.current();
    };
    // The browser may close without a cancelable `cancel` (Esc pressed again without any other
    // interaction). Tell the parent and reopen: if it agreed, its render closes it for good.
    // The event is queued: ignore a late one after a reopen (StrictMode runs effects twice)
    const handleClose = () => {
      if (dialog.open) return;
      onCloseRef.current();
      if (dialog.isConnected) dialog.showModal();
    };
    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);
    if (!dialog.open) dialog.showModal();

    // Safari has no closedby="any": a press and release both on the backdrop
    // (a text selection dragged out of the dialog doesn't count)
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => { pressedOutside = isOutside(e, dialog); };
    const onUp = (e: PointerEvent) => { if (pressedOutside && isOutside(e, dialog)) onCloseRef.current(); };
    const fallback = !("closedBy" in HTMLDialogElement.prototype);
    if (fallback) {
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
    }

    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
      // The parent closed it (open=false or unmount): listeners already gone, so no onClose
      if (dialog.open) dialog.close();
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as object)}
      className="m-auto w-[calc(100%-2rem)] max-w-lg max-h-[85dvh] p-0 glass-strong modal-panel rounded-2xl text-inherit overflow-hidden open:flex open:flex-col"
    >
      <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-white/10 flex-shrink-0">
        <h1 id={titleId} className="text-lg font-bold text-white">{title}</h1>
        <button type="button" onClick={() => onCloseRef.current()} aria-label="Fechar" className="text-ocean-400 hover:text-white text-xl leading-none p-1">
          ✕
        </button>
      </div>
      <div className="overflow-y-auto overscroll-contain px-4 pt-4 pb-6">
        {children}
      </div>
    </dialog>
  );
}
