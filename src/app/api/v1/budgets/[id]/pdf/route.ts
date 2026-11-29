import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { budgetPath, whatsappBudgetText, type BudgetDocument } from "@/lib/erp";
import { dayKey, isOrgAdmin, whatsappUrl, whatsappPhone } from "@/lib/fieldService";
import { renderBudgetPdf } from "@/lib/reports/budgetPdf";
import { idSchema, parse } from "@/lib/validation/common";
import { log } from "@/lib/logger";

// Generates the PDF of a budget, stores it in the private bucket
// budget-documents (<org>/<budget>.pdf, owners/admins only — migration 019) and
// returns a link valid for 7 days plus the WhatsApp message. Drafts have no PDF:
// what the customer receives can't change without reopening the budget.

const SIGNED_URL_SECONDS = 7 * 24 * 60 * 60;

export const runtime = "nodejs";

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const budgetId = parse(idSchema, id);
  if (!budgetId.ok) return error(400, "BAD_REQUEST", budgetId.error);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return error(401, "UNAUTHENTICATED", "Sessão expirada");

  const { data: budget } = await supabase
    .from("budgets")
    .select("id, organization_id, client_id, number, title, status, valid_until, notes, discount, total, sent_at, created_at")
    .eq("id", budgetId.data)
    .maybeSingle();
  if (!budget) return error(404, "NOT_FOUND", "Orçamento não encontrado");

  const { data: membership } = await supabase
    .from("memberships")
    .select("role")
    .eq("organization_id", budget.organization_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!isOrgAdmin(membership?.role)) return error(403, "FORBIDDEN", "Só quem administra a empresa gera orçamentos.");
  if (budget.status === "draft") {
    return error(409, "BUDGET_DRAFT", "Marque o orçamento como enviado antes de gerar o PDF.");
  }

  const [{ data: items, error: itemsError }, { data: client }, { data: org }] = await Promise.all([
    supabase
      .from("budget_items")
      .select("kind, description, quantity, unit_price, line_total")
      .eq("budget_id", budget.id)
      .order("position"),
    supabase.from("clients").select("name, phone").eq("id", budget.client_id).maybeSingle(),
    supabase.from("organizations").select("name").eq("id", budget.organization_id).maybeSingle(),
  ]);
  if (itemsError || !items?.length || !client || !org) {
    return error(502, "LOAD_FAILED", "Não foi possível carregar o orçamento completo");
  }

  const doc: BudgetDocument = {
    organizationName: org.name,
    clientName: client.name,
    number: budget.number,
    title: budget.title,
    issuedOn: dayKey(budget.sent_at ?? budget.created_at),
    validUntil: budget.valid_until,
    notes: budget.notes,
    items,
    discount: budget.discount,
    total: budget.total,
  };

  let pdf: Buffer;
  try {
    pdf = await renderBudgetPdf(doc);
  } catch (e) {
    log({ level: "error", action: "budgetPdfRender", userId: user.id, budgetId: budget.id, error: String(e) });
    return error(500, "RENDER_FAILED", "Não foi possível gerar o PDF");
  }

  const path = budgetPath(budget.organization_id, budget.id);
  const { error: uploadError } = await supabase.storage
    .from("budget-documents")
    .upload(path, pdf, { contentType: "application/pdf", upsert: true });
  if (uploadError) {
    log({ level: "error", action: "budgetPdfUpload", userId: user.id, budgetId: budget.id, error: uploadError.message });
    return error(502, "UPLOAD_FAILED", "Não foi possível salvar o PDF (o bucket budget-documents existe?)");
  }

  const { data: signed, error: signError } = await supabase.storage
    .from("budget-documents")
    .createSignedUrl(path, SIGNED_URL_SECONDS);
  if (signError || !signed) return error(502, "SIGN_FAILED", "PDF salvo, mas não foi possível criar o link");

  return NextResponse.json({
    url: signed.signedUrl,
    expiresInSeconds: SIGNED_URL_SECONDS,
    whatsapp: whatsappUrl(whatsappBudgetText(doc, signed.signedUrl), client.phone),
    hasClientPhone: whatsappPhone(client.phone) !== null,
  });
}
