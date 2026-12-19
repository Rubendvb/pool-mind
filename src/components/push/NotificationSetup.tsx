"use client";
import { useEffect, useState, useSyncExternalStore } from "react";

type Status = "idle" | "granted" | "denied" | "unsupported";

const GENERIC_ERROR = "Não foi possível ativar as notificações. Tente de novo.";
const SESSION_EXPIRED = "Sua sessão expirou. Entre de novo para ativar as notificações.";

// Browser capability/permission read without a setState-in-effect.
// Server snapshot is "idle" so SSR and the first client render match.
function readBrowserStatus(): Status {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return "unsupported";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  return "idle";
}
const noopSubscribe = () => () => {};

/** Error from our API, already in pt-BR (browser errors are in English: never shown) */
class ServerError extends Error {}

function saveSubscription(sub: PushSubscription) {
  return fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sub.toJSON()),
  });
}

export function NotificationSetup() {
  const detected = useSyncExternalStore(noopSubscribe, readBrowserStatus, () => "idle" as Status);
  // Explicit user actions (subscribe/unsubscribe) override the detected state
  const [override, setStatus] = useState<Status | null>(null);
  // Permission stays "granted" after logout (which cancels the subscription): only
  // an existing subscription means notifications are on
  const [hasSubscription, setHasSubscription] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (detected !== "granted") return;
    let cancelled = false;
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.pushManager.getSubscription() ?? null)
      .then((sub) => {
        if (!cancelled) setHasSubscription(!!sub);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [detected]);

  const status = override ?? (detected === "granted" && hasSubscription === false ? "idle" : detected);

  async function subscribe() {
    setBusy(true);
    setError(null);
    try {
      const applicationServerKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!applicationServerKey) throw new ServerError("Notificações indisponíveis no momento.");
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      let res = await saveSubscription(sub);
      if (res.status === 409) {
        // This browser's subscription is still registered to another account: get a new one
        await sub.unsubscribe();
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
        res = await saveSubscription(sub);
      }
      // The middleware sends an expired session to /login: fetch follows the redirect and
      // gets the login page (200, HTML), which is not a saved subscription
      if (res.redirected) {
        await sub.unsubscribe().catch(() => undefined);
        throw new ServerError(SESSION_EXPIRED);
      }
      if (!res.ok) {
        // A subscription the server doesn't know would never get a notification
        await sub.unsubscribe().catch(() => undefined);
        const body = await res.json().catch(() => null);
        throw new ServerError(body?.error?.message ?? GENERIC_ERROR);
      }
      setStatus("granted");
    } catch (err) {
      if (Notification.permission === "denied") setStatus("denied");
      else setError(err instanceof ServerError ? err.message : GENERIC_ERROR);
    } finally {
      setBusy(false);
    }
  }

  async function unsubscribe() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => undefined);
        // Unsubscribing in the browser is what stops the notifications; a row left on
        // the server is dropped by the daily cron when the push service answers 410
        await sub.unsubscribe();
      }
      setStatus("idle");
    } catch {
      setError("Não foi possível desativar as notificações. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  if (status === "unsupported") return null;

  return (
    <div className="glass p-4 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-white">Notificações Push</p>
          <p className="text-xs text-ocean-400 mt-0.5">
            {status === "granted"
              ? "Ativas — você receberá lembretes de tarefas e medições"
              : status === "denied"
              ? "Bloqueadas pelo navegador"
              : "Receba lembretes de tarefas e medições"}
          </p>
        </div>
        {status === "granted" ? (
          <button
            onClick={unsubscribe}
            disabled={busy}
            aria-busy={busy}
            className="text-xs text-ocean-400 hover:text-status-danger transition-colors flex-shrink-0 disabled:opacity-50"
          >
            Desativar
          </button>
        ) : status !== "denied" ? (
          <button
            onClick={subscribe}
            disabled={busy}
            aria-busy={busy}
            className="bg-ocean-700 hover:bg-ocean-600 text-white text-xs font-semibold px-3 py-2 rounded-xl transition-colors flex-shrink-0 disabled:opacity-50"
          >
            {busy ? "Ativando..." : "Ativar"}
          </button>
        ) : null}
      </div>
      {error && (
        <p role="alert" className="text-xs text-status-danger">
          {error}
        </p>
      )}
    </div>
  );
}
