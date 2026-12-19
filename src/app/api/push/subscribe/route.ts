import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parse } from "@/lib/validation/common";
import { pushSubscriptionSchema, pushUnsubscribeSchema } from "@/lib/validation/schemas";
import { log } from "@/lib/logger";

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return error(401, "UNAUTHENTICATED", "Sessão expirada. Entre de novo.");

  const input = parse(pushSubscriptionSchema, await readJson(request));
  if (!input.ok) return error(400, "BAD_REQUEST", input.error);
  const { endpoint, keys } = input.data;

  const { error: saveError } = await supabase
    .from("push_subscriptions")
    .upsert({ user_id: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: "endpoint" });

  if (saveError) {
    // The endpoint belongs to another account (same browser, that account didn't sign
    // out): RLS refuses to take it over. The client renews its subscription and retries.
    if (saveError.code === "42501") {
      return error(409, "ENDPOINT_TAKEN", "Este navegador está inscrito em outra conta.");
    }
    log({ level: "error", action: "pushSubscribe", userId: user.id, error: saveError.message });
    return error(500, "SAVE_FAILED", "Não foi possível ativar as notificações.");
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return error(401, "UNAUTHENTICATED", "Sessão expirada. Entre de novo.");

  const input = parse(pushUnsubscribeSchema, await readJson(request));
  if (!input.ok) return error(400, "BAD_REQUEST", input.error);

  // RLS: only the caller's own row can be deleted
  const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("endpoint", input.data.endpoint);
  if (deleteError) {
    log({ level: "error", action: "pushUnsubscribe", userId: user.id, error: deleteError.message });
    return error(500, "DELETE_FAILED", "Não foi possível desativar as notificações.");
  }

  return NextResponse.json({ ok: true });
}
