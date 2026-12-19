import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { applyVisitEvent, type SyncResult, type VisitEvent, type VisitState } from "@/lib/fieldService";
import { idSchema, parse } from "@/lib/validation/common";
import { visitEventSchema, visitSyncSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";
import { dbErrorMessage } from "@/lib/supabase/errors";

// Offline sync of a field visit (Fase 13). The device sends its queued events
// in order; each is validated (Zod), checked against the same state machine the
// device uses (applyVisitEvent) and applied with the user's session, so RLS and
// the triggers of migration 018 still decide. Processing stops at the first
// failure: later events may depend on it and stay queued on the device.
//
// Idempotent: measurements are inserted with the event id (a replay hits the
// primary key and counts as success); the state machine accepts events already
// reflected in the visit. A route handler (not a Server Action) because queued
// requests can be replayed after a deploy, when action ids have changed.

type Supabase = Awaited<ReturnType<typeof createClient>>;

const VISIT_COLUMNS =
  "id, pool_id, organization_id, technician_id, status, check_in_at, check_out_at, before_measurement_id, after_measurement_id, checklist, notes";

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

async function applyEvent(
  supabase: Supabase,
  visit: { id: string; pool_id: string; technician_id: string | null },
  userId: string,
  state: VisitState,
  event: VisitEvent
): Promise<{ ok: true; state: VisitState } | { ok: false; error: string; retry?: boolean }> {
  const t = applyVisitEvent(state, event);
  if (!t.ok) return t;
  if (t.state === state) return { ok: true, state }; // replay: nothing to write

  if (event.type === "measurement") {
    const { error: insertError } = await supabase.from("measurements").insert({
      id: event.id,
      pool_id: visit.pool_id,
      ...event.values,
      measured_at: event.at,
      notes: event.role === "before" ? "Atendimento: chegada" : "Atendimento: saída",
    });
    // 23505 = the measurement was inserted by an earlier, unacknowledged sync
    if (insertError && insertError.code !== "23505") {
      return { ok: false, error: dbErrorMessage(insertError), retry: !insertError.code };
    }
  }

  const patch: Partial<VisitState> & { technician_id?: string } = {};
  for (const key of Object.keys(t.state) as (keyof VisitState)[]) {
    if (JSON.stringify(t.state[key]) !== JSON.stringify(state[key])) Object.assign(patch, { [key]: t.state[key] });
  }
  // Whoever checks in an unassigned visit takes it
  if (event.type === "check_in" && !visit.technician_id) patch.technician_id = userId;

  const { data, error: updateError } = await supabase
    .from("service_visits")
    .update(patch)
    .eq("id", visit.id)
    .select("id");
  if (updateError) return { ok: false, error: dbErrorMessage(updateError), retry: !updateError.code };
  if (!data?.length) return { ok: false, error: "Sem permissão para alterar este atendimento (atribuído a outra pessoa?)." };
  if (patch.technician_id) visit.technician_id = userId;
  return { ok: true, state: t.state };
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const visitId = parse(idSchema, id);
  if (!visitId.ok) return error(400, "BAD_REQUEST", visitId.error);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(400, "BAD_REQUEST", "JSON inválido");
  }
  const input = parse(visitSyncSchema, body);
  if (!input.ok) return error(400, "BAD_REQUEST", input.error);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return error(401, "UNAUTHENTICATED", "Sessão expirada. Entre de novo para sincronizar.");

  const { data: visit, error: loadError } = await supabase
    .from("service_visits")
    .select(VISIT_COLUMNS)
    .eq("id", visitId.data)
    .maybeSingle();
  if (loadError) return error(503, "UNAVAILABLE", "Não foi possível carregar o atendimento");
  if (!visit) return error(404, "NOT_FOUND", "Atendimento não encontrado");

  // Same rule as the page and the RLS update policy: admins, or staff on a visit
  // that is theirs or unassigned. Checked before writing anything — a technician
  // can insert measurements in any company pool, so a visit reassigned while the
  // device was offline must not get a measurement it then refuses.
  const { data: membership } = await supabase
    .from("memberships")
    .select("role")
    .eq("organization_id", visit.organization_id)
    .eq("user_id", user.id)
    .maybeSingle();
  const role = membership?.role;
  const canExecute =
    role === "owner" || role === "admin" || (role === "technician" && (visit.technician_id === null || visit.technician_id === user.id));
  if (!canExecute) {
    const first = input.data.events[0];
    const firstId = typeof first === "object" && first && "id" in first ? String((first as { id: unknown }).id) : "";
    return NextResponse.json({
      results: [{ id: firstId, ok: false, error: "Este atendimento foi atribuído a outra pessoa. Fale com quem administra a empresa." }],
      visit: null,
    });
  }

  let state: VisitState = {
    status: visit.status,
    check_in_at: visit.check_in_at,
    check_out_at: visit.check_out_at,
    before_measurement_id: visit.before_measurement_id,
    after_measurement_id: visit.after_measurement_id,
    checklist: visit.checklist,
    notes: visit.notes,
  };

  const results: SyncResult[] = [];
  for (const raw of input.data.events) {
    const rawId = typeof raw === "object" && raw && "id" in raw ? String((raw as { id: unknown }).id) : "";
    const parsed = parse(visitEventSchema, raw);
    if (!parsed.ok) {
      results.push({ id: rawId, ok: false, error: parsed.error });
      break;
    }
    const event = parsed.data as VisitEvent;
    if (event.visitId !== visit.id) {
      results.push({ id: event.id, ok: false, error: "Evento de outro atendimento" });
      break;
    }
    const r = await applyEvent(supabase, visit, user.id, state, event);
    if (!r.ok) {
      log({ level: "warn", action: "visitSync", userId: user.id, visitId: visit.id, eventType: event.type, error: r.error });
      results.push({ id: event.id, ok: false, error: r.error, retry: r.retry });
      break;
    }
    state = r.state;
    results.push({ id: event.id, ok: true });
  }

  return NextResponse.json({ results, visit: state });
}
