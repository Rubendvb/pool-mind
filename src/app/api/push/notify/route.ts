import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import webpush from "web-push";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { log } from "@/lib/logger";

export const dynamic = "force-dynamic";

/** Users notified at the same time in cron mode (bounded: each one makes several queries) */
const USER_BATCH = 10;

/** The push service answers 404/410 when a subscription no longer exists */
const GONE = new Set([404, 410]);

function setupVapid() {
  const subject = process.env.VAPID_SUBJECT;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!subject || !publicKey || !privateKey) return false;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return true;
}

/**
 * Pools the user can see: their organizations' pools + pools shared with them
 * (migration 017). Explicit filters — in cron mode `db` bypasses RLS. Falls back
 * to pools they created if the 017 tables aren't there yet.
 */
async function userPoolIds(userId: string, db: SupabaseClient<Database>): Promise<string[]> {
  const [{ data: orgs, error: orgError }, { data: shares }] = await Promise.all([
    db.from("memberships").select("organization_id").eq("user_id", userId),
    db.from("pool_shares").select("pool_id").eq("user_id", userId),
  ]);
  if (orgError) {
    const { data } = await db.from("pools").select("id").eq("user_id", userId);
    return (data ?? []).map((p) => p.id);
  }
  const orgIds = (orgs ?? []).map((o) => o.organization_id);
  const { data: orgPools } = orgIds.length
    ? await db.from("pools").select("id").in("organization_id", orgIds)
    : { data: [] as { id: string }[] };
  return [...new Set([...(orgPools ?? []).map((p) => p.id), ...(shares ?? []).map((s) => s.pool_id)])];
}

async function notifyUser(
  userId: string,
  db: SupabaseClient<Database>
): Promise<number> {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());

  const [{ data: tasks }, { data: subs }, poolIds] = await Promise.all([
    db.from("tasks").select("id").eq("user_id", userId).lte("next_due", today).eq("status", "pendente"),
    db.from("push_subscriptions").select("*").eq("user_id", userId),
    userPoolIds(userId, db),
  ]);

  if (!subs?.length) return 0;

  // Scope measurements to this user's pools explicitly. In cron mode `db` is the
  // service-role client, which bypasses RLS — an unscoped query would return the
  // most recent measurement across ALL users.
  const { data: measurements } = poolIds.length
    ? await db
        .from("measurements")
        .select("measured_at")
        .in("pool_id", poolIds)
        .is("deleted_at", null)
        .order("measured_at", { ascending: false })
        .limit(1)
    : { data: [] as { measured_at: string }[] };

  // Distinct tags: a notification only replaces an older one of the same kind on the device
  const notifications: { title: string; body: string; url: string; tag: string }[] = [];

  if (tasks?.length) {
    notifications.push({
      tag: "tasks",
      title: "Pool Mind — Tarefas pendentes",
      body: `${tasks.length} tarefa${tasks.length > 1 ? "s" : ""} aguardando execução.`,
      url: "/tarefas",
    });
  }

  if (measurements?.[0]) {
    const daysSince = Math.floor(
      (Date.now() - new Date(measurements[0].measured_at).getTime()) / 864e5
    );
    if (daysSince >= 7) {
      notifications.push({
        tag: "measurement",
        title: "Pool Mind — Medição necessária",
        body: `Última medição há ${daysSince} dias. Verifique a química da piscina.`,
        url: "/medicoes",
      });
    }
  }

  if (!notifications.length) return 0;

  let sent = 0;
  for (const sub of subs) {
    for (const notif of notifications) {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(notif)
        );
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status !== undefined && GONE.has(status)) {
          // Expired or revoked: remove it and skip its remaining notifications
          await db.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
          break;
        }
        // Anything else (VAPID, network, 5xx, 429) is not the subscription's fault: keep it.
        // The endpoint is a capability URL: never logged.
        log({ level: "warn", action: "pushNotify.send", userId, status: status ?? null, error: (err as Error).name });
      }
    }
  }

  return sent;
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** Bearer CRON_SECRET, compared in constant time (hashes have the same length) */
function isCronRequest(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return false;
  const given = request.headers.get("authorization") ?? "";
  return timingSafeEqual(sha256(given), sha256(`Bearer ${cronSecret}`));
}

async function notifyAllUsers() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY não configurado" }, { status: 500 });
  }
  const admin = createAdminClient();
  const { data: allSubs } = await admin
    .from("push_subscriptions")
    .select("user_id");

  if (!allSubs?.length) return NextResponse.json({ sent: 0 });

  const userIds = [...new Set(allSubs.map((s) => s.user_id))];
  let total = 0;
  for (let i = 0; i < userIds.length; i += USER_BATCH) {
    const counts = await Promise.all(userIds.slice(i, i + USER_BATCH).map((userId) => notifyUser(userId, admin)));
    total += counts.reduce((sum, n) => sum + n, 0);
  }

  return NextResponse.json({ sent: total });
}

// Vercel Cron invokes scheduled paths with GET (see vercel.json).
export async function GET(request: Request) {
  if (!isCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!setupVapid()) {
    return NextResponse.json({ error: "VAPID não configurado" }, { status: 500 });
  }
  return notifyAllUsers();
}

export async function POST(request: Request) {
  if (!setupVapid()) {
    return NextResponse.json({ error: "VAPID não configurado" }, { status: 500 });
  }

  if (isCronRequest(request)) return notifyAllUsers();

  // Per-user call (from the app)
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sent = await notifyUser(user.id, supabase);
  return NextResponse.json({ sent });
}
