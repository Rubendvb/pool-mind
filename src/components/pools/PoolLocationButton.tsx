"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import { Modal } from "@/components/ui/Modal";

// The form (city search, device location and its validation) loads on the first
// click, not with the dashboard
const loadForm = () => import("./PoolLocationForm");
const PoolLocationForm = dynamic(() => loadForm().then((m) => m.PoolLocationForm), {
  ssr: false,
  loading: () => <p className="text-sm text-ocean-400">Carregando…</p>,
});

interface Props {
  poolId: string;
  current: string | null;
  className: string;
  children: React.ReactNode;
}

/** Opens the pool's location form without leaving the page. Managers only */
export function PoolLocationButton({ poolId, current, className, children }: Props) {
  const [open, setOpen] = useState(false);
  // Kept mounted after the first opening, as before (the form keeps what was typed)
  const [opened, setOpened] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpened(true);
          setOpen(true);
        }}
        // Pointer over or focus: the form is usually ready by the click
        onPointerEnter={() => loadForm().catch(() => {})}
        onFocus={() => loadForm().catch(() => {})}
        className={className}
      >
        {children}
      </button>
      {/* The native dialog is drawn in the top layer, so the .glass card around it doesn't confine it */}
      <Modal open={open} onClose={() => setOpen(false)} title="Local da piscina">
        {opened && <PoolLocationForm poolId={poolId} current={current} inModal onSaved={() => setOpen(false)} />}
      </Modal>
    </>
  );
}
