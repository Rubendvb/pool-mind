// Visit execution (Fase 13): an append-only list of events, each with an id
// generated on the device. The same pure state machine runs on the device
// (optimistic view + offline queue) and on the server (/api/v1/service-visits/
// [id]/sync), so an event the device accepted is accepted by the server unless
// the visit changed meanwhile (e.g. someone else checked out or cancelled it).
//
// Product applications are NOT events: dosing needs the server (stock, the
// treatment plan and the 4 h acid ↔ chlorine interval), so they go through the
// plan, online only.

import type { VisitStatus } from "./agenda";

export const CHECKLIST_ITEMS = [
  { key: "skim", label: "Peneirou a superfície" },
  { key: "brush", label: "Escovou paredes e piso" },
  { key: "vacuum", label: "Aspirou" },
  { key: "skimmer_basket", label: "Limpou o cesto do skimmer" },
  { key: "pump_basket", label: "Limpou o pré-filtro da bomba" },
  { key: "backwash", label: "Retrolavagem / lavagem do filtro" },
  { key: "waterline", label: "Limpou a linha d'água / bordas" },
  { key: "water_level", label: "Conferiu o nível da água" },
  { key: "equipment_check", label: "Conferiu bomba e filtro" },
] as const;

export type ChecklistKey = (typeof CHECKLIST_ITEMS)[number]["key"];
export const CHECKLIST_KEYS = CHECKLIST_ITEMS.map((i) => i.key) as [ChecklistKey, ...ChecklistKey[]];

const CHECKLIST_LABEL = Object.fromEntries(CHECKLIST_ITEMS.map((i) => [i.key, i.label])) as Record<string, string>;

/** Labels in checklist order; unknown keys (older app versions) are dropped */
export function checklistLabels(keys: readonly string[]): string[] {
  return CHECKLIST_ITEMS.filter((i) => keys.includes(i.key)).map((i) => i.label);
}

export function isChecklistKey(key: string): key is ChecklistKey {
  return key in CHECKLIST_LABEL;
}

export interface MeasurementValues {
  ph: number;
  chlorine: number;
  alkalinity: number;
  hardness: number | null;
  total_chlorine: number | null;
  cya: number | null;
  temperature: number | null;
}

export type VisitEvent =
  | { id: string; visitId: string; at: string; type: "check_in" }
  | { id: string; visitId: string; at: string; type: "measurement"; role: "before" | "after"; values: MeasurementValues }
  | { id: string; visitId: string; at: string; type: "checklist"; items: ChecklistKey[] }
  | { id: string; visitId: string; at: string; type: "notes"; text: string }
  | { id: string; visitId: string; at: string; type: "check_out" };

export type VisitEventType = VisitEvent["type"];

/** The part of a visit that events change */
export interface VisitState {
  status: VisitStatus;
  check_in_at: string | null;
  check_out_at: string | null;
  before_measurement_id: string | null;
  after_measurement_id: string | null;
  checklist: string[];
  notes: string | null;
}

export type Transition = { ok: true; state: VisitState } | { ok: false; error: string };

/**
 * Applies one event. Re-applying an event already reflected in the state
 * (same measurement id, check-in already done) is accepted unchanged, so a
 * retried sync is harmless.
 */
export function applyVisitEvent(state: VisitState, event: VisitEvent): Transition {
  if (state.status === "cancelled") return { ok: false, error: "Este atendimento foi cancelado." };

  switch (event.type) {
    case "check_in":
      if (state.check_in_at) return { ok: true, state };
      if (state.status !== "scheduled") return { ok: false, error: "Atendimento já encerrado." };
      return { ok: true, state: { ...state, status: "in_progress", check_in_at: event.at } };

    case "measurement": {
      const key = event.role === "before" ? "before_measurement_id" : "after_measurement_id";
      if (state[key] === event.id) return { ok: true, state };
      // Never replace a reading: a stale page (offline reload after a sync) could resend one
      if (state[key]) {
        return { ok: false, error: event.role === "before" ? "A medição de chegada já foi registrada." : "A medição de saída já foi registrada." };
      }
      if (state.status !== "in_progress") {
        return { ok: false, error: state.status === "done" ? "Atendimento já encerrado." : "Faça o check-in antes de medir." };
      }
      if (event.role === "after" && !state.before_measurement_id) {
        return { ok: false, error: "Registre a medição de chegada antes da de saída." };
      }
      return { ok: true, state: { ...state, [key]: event.id } };
    }

    case "checklist":
    case "notes":
      if (state.status !== "in_progress") {
        return { ok: false, error: state.status === "done" ? "Atendimento já encerrado." : "Faça o check-in primeiro." };
      }
      return event.type === "checklist"
        ? { ok: true, state: { ...state, checklist: [...event.items] } }
        : { ok: true, state: { ...state, notes: event.text.trim() || null } };

    case "check_out":
      if (state.status === "done") return { ok: true, state };
      if (state.status !== "in_progress") return { ok: false, error: "Faça o check-in primeiro." };
      if (!state.before_measurement_id) return { ok: false, error: "Registre a medição de chegada antes do check-out." };
      return {
        ok: true,
        state: {
          ...state,
          status: "done",
          // A device clock behind the check-in would violate check_out_at >= check_in_at
          check_out_at: state.check_in_at && event.at < state.check_in_at ? state.check_in_at : event.at,
        },
      };
  }
}

/** Optimistic view: the server state plus the events still waiting to sync */
export function projectVisit(state: VisitState, events: VisitEvent[]): { state: VisitState; errors: { id: string; error: string }[] } {
  let current = state;
  const errors: { id: string; error: string }[] = [];
  for (const e of events) {
    const t = applyVisitEvent(current, e);
    if (t.ok) current = t.state;
    else errors.push({ id: e.id, error: t.error });
  }
  return { state: current, errors };
}

// ─── Offline queue ─────────────────────────────────────────────────────────

/** Server answer per event. `retry` = transient (network, 5xx): keep it queued */
export interface SyncResult {
  id: string;
  ok: boolean;
  error?: string;
  retry?: boolean;
}

/**
 * Removes acknowledged events from the queue. The server processes events in
 * order and stops at the first failure, so events without a result stay queued.
 * A permanent failure is dropped and reported (the device shows it); everything
 * after it stays for the next flush.
 */
export function applySyncResults(
  queue: VisitEvent[],
  results: SyncResult[]
): { queue: VisitEvent[]; rejected: { event: VisitEvent; error: string }[] } {
  const byId = new Map(results.map((r) => [r.id, r]));
  const rejected: { event: VisitEvent; error: string }[] = [];
  const remaining: VisitEvent[] = [];
  for (const e of queue) {
    const r = byId.get(e.id);
    if (!r || (!r.ok && r.retry)) remaining.push(e);
    else if (!r.ok) rejected.push({ event: e, error: r.error ?? "Rejeitado pelo servidor" });
  }
  return { queue: remaining, rejected };
}

/**
 * Collapses superseded edits before sending: only the last checklist and the
 * last notes event matter (each replaces the whole value).
 */
export function compactQueue(queue: VisitEvent[]): VisitEvent[] {
  const lastOf = new Map<string, string>();
  for (const e of queue) if (e.type === "checklist" || e.type === "notes") lastOf.set(`${e.visitId}:${e.type}`, e.id);
  return queue.filter((e) => (e.type !== "checklist" && e.type !== "notes") || lastOf.get(`${e.visitId}:${e.type}`) === e.id);
}
