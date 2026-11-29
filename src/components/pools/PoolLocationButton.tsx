"use client";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "@/components/ui/Modal";
import { PoolLocationForm } from "./PoolLocationForm";

interface Props {
  poolId: string;
  current: string | null;
  className: string;
  children: React.ReactNode;
}

/** Opens the pool's location form without leaving the page. Managers only */
export function PoolLocationButton({ poolId, current, className, children }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      {/* Portal: inside a .glass card, backdrop-filter would confine the fixed modal to the card */}
      {open &&
        createPortal(
          <Modal open onClose={() => setOpen(false)} title="Local da piscina">
            <PoolLocationForm poolId={poolId} current={current} inModal onSaved={() => setOpen(false)} />
          </Modal>,
          document.body
        )}
    </>
  );
}
