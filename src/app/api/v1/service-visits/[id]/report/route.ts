import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { buildVisitReport, reportPath, whatsappReportText, whatsappUrl } from "@/lib/fieldService";
import { renderVisitReportPdf } from "@/lib/reports/visitPdf";
import { idSchema, parse } from "@/lib/validation/common";
import { log } from "@/lib/logger";
import type { Measurement, PoolType } from "@/types";

// Generates the PDF of a finished visit, stores it in the private bucket
// visit-reports (<org>/<visit>.pdf, staff only — migration 018) and returns a
// signed URL valid for 7 days plus the WhatsApp message. The customer has no
// account: the signed link is what they receive.

const SIGNED_URL_SECONDS = 7 * 24 * 60 * 60;

export const runtime = "nodejs";

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const visitId = parse(idSchema, id);
  if (!visitId.ok) return error(400, "BAD_REQUEST", visitId.error);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return error(401, "UNAUTHENTICATED", "Sessão expirada");

  const { data: visit } = await supabase
    .from("service_visits")
    .select("id, organization_id, pool_id, technician_id, scheduled_for, status, check_in_at, check_out_at, before_measurement_id, after_measurement_id, checklist, notes")
    .eq("id", visitId.data)
    .maybeSingle();
  if (!visit) return error(404, "NOT_FOUND", "Atendimento não encontrado");
  if (visit.status !== "done") return error(409, "VISIT_NOT_DONE", "Finalize o atendimento antes de gerar o relatório.");

  const { data: membership } = await supabase
    .from("memberships")
    .select("role")
    .eq("organization_id", visit.organization_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership || membership.role === "client") return error(403, "FORBIDDEN", "Só a equipe da empresa gera relatórios.");

  const measurementIds = [visit.before_measurement_id, visit.after_measurement_id].filter((x): x is string => !!x);
  const [{ data: pool }, { data: org }, { data: measurements }, { data: applications }, { data: team }] = await Promise.all([
    supabase.from("pools").select("id, name, volume, type, property_id").eq("id", visit.pool_id).maybeSingle(),
    supabase.from("organizations").select("name").eq("id", visit.organization_id).maybeSingle(),
    measurementIds.length
      ? supabase.from("measurements").select("*").in("id", measurementIds)
      : Promise.resolve({ data: [] as Measurement[] }),
    supabase.rpc("visit_applications", { p_visit_id: visit.id }),
    supabase.rpc("org_members", { p_org_id: visit.organization_id }),
  ]);
  if (!pool) return error(404, "NOT_FOUND", "Piscina não encontrada");

  let clientName: string | null = null;
  let clientPhone: string | null = null;
  let propertyLabel: string | null = null;
  if (pool.property_id) {
    const { data: property } = await supabase.from("properties").select("label, client_id").eq("id", pool.property_id).maybeSingle();
    if (property) {
      propertyLabel = property.label;
      const { data: client } = await supabase.from("clients").select("name, phone").eq("id", property.client_id).maybeSingle();
      clientName = client?.name ?? null;
      clientPhone = client?.phone ?? null;
    }
  }

  const find = (mid: string | null) => (measurements as Measurement[] | null)?.find((m) => m.id === mid) ?? null;
  const report = buildVisitReport({
    organizationName: org?.name ?? "Empresa",
    clientName,
    propertyLabel,
    poolName: pool.name,
    poolType: pool.type as PoolType,
    volume: pool.volume,
    technicianEmail: (team ?? []).find((m) => m.user_id === visit.technician_id)?.email ?? null,
    visit,
    before: find(visit.before_measurement_id),
    after: find(visit.after_measurement_id),
    applications: applications ?? [],
  });

  let pdf: Buffer;
  try {
    pdf = await renderVisitReportPdf(report);
  } catch (e) {
    log({ level: "error", action: "visitReportRender", userId: user.id, visitId: visit.id, error: String(e) });
    return error(500, "RENDER_FAILED", "Não foi possível gerar o PDF");
  }

  const path = reportPath(visit.organization_id, visit.id);
  const { error: uploadError } = await supabase.storage
    .from("visit-reports")
    .upload(path, pdf, { contentType: "application/pdf", upsert: true });
  if (uploadError) {
    log({ level: "error", action: "visitReportUpload", userId: user.id, visitId: visit.id, error: uploadError.message });
    return error(502, "UPLOAD_FAILED", "Não foi possível salvar o PDF (o bucket visit-reports existe?)");
  }

  await supabase
    .from("service_visits")
    .update({ report_path: path, report_generated_at: new Date().toISOString() })
    .eq("id", visit.id);

  const { data: signed, error: signError } = await supabase.storage
    .from("visit-reports")
    .createSignedUrl(path, SIGNED_URL_SECONDS);
  if (signError || !signed) return error(502, "SIGN_FAILED", "PDF salvo, mas não foi possível criar o link");

  const text = whatsappReportText(report, signed.signedUrl);
  return NextResponse.json({
    url: signed.signedUrl,
    expiresInSeconds: SIGNED_URL_SECONDS,
    whatsapp: whatsappUrl(text, clientPhone),
    hasClientPhone: !!clientPhone,
  });
}
