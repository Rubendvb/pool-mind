"use client";
import { useState } from "react";
import { signOut } from "@/app/login/actions";

/** Push and offline copies belong to this account: the next person on the device must not get them */
async function clearDeviceData() {
  try {
    if ("serviceWorker" in navigator) {
      // getRegistration() (not .ready, which never settles when no SW is active)
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => undefined);
        // Even if the server didn't answer: the endpoint dies and the daily cron drops the row (410)
        await sub.unsubscribe();
      }
    }
  } catch {
    // push cleanup failure must not block logout
  }
  try {
    // Pages saved for offline use. The offline queue of field visits (IndexedDB) stays:
    // it may hold work not yet sent
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    // storage blocked: logout continues
  }
}

export function LogoutButton() {
  const [pending, setPending] = useState(false);

  async function handleLogout() {
    setPending(true);
    await clearDeviceData();
    await signOut();
  }

  return (
    <button
      onClick={handleLogout}
      disabled={pending}
      className="text-xs text-ocean-400/60 hover:text-ocean-300 transition-colors px-2 py-1 disabled:opacity-40"
      title="Sair"
    >
      {pending ? "Saindo..." : "Sair"}
    </button>
  );
}
