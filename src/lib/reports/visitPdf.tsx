// PDF of a visit report (Fase 13). Server-only: rendered in the report route
// handler with @react-pdf/renderer. Uses the built-in Helvetica (WinAnsi):
// accents are fine, but no emoji or arrows.
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { STATUS_TEXT, type VisitReport } from "@/lib/fieldService";
import { GENERAL_SAFETY } from "@/lib/chemistry";

const s = StyleSheet.create({
  page: { padding: 36, fontSize: 10, fontFamily: "Helvetica", color: "#0b1f33" },
  org: { fontSize: 9, color: "#0077b6", marginBottom: 2 },
  title: { fontSize: 16, fontFamily: "Helvetica-Bold", marginBottom: 6 },
  meta: { fontSize: 9, color: "#444", marginBottom: 2 },
  section: { marginTop: 14 },
  h2: { fontSize: 11, fontFamily: "Helvetica-Bold", marginBottom: 6, color: "#023e8a" },
  status: { marginTop: 10, padding: 8, borderRadius: 4, backgroundColor: "#e8f8fd", fontFamily: "Helvetica-Bold" },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#ccd", paddingVertical: 4 },
  head: { fontFamily: "Helvetica-Bold", backgroundColor: "#f1f5f9" },
  c1: { width: "28%" },
  c2: { width: "18%" },
  c3: { width: "18%" },
  c4: { width: "18%" },
  c5: { width: "18%" },
  li: { marginBottom: 2 },
  footer: { position: "absolute", bottom: 24, left: 36, right: 36, fontSize: 7, color: "#666" },
});

const fmt = (n: number | null) => (n === null ? "—" : String(n).replace(".", ","));

function VisitReportDocument({ report }: { report: VisitReport }) {
  return (
    <Document title={report.title} author={report.organizationName} language="pt-BR">
      <Page size="A4" style={s.page}>
        <Text style={s.org}>{report.organizationName}</Text>
        <Text style={s.title}>{report.title}</Text>
        {report.clientName && (
          <Text style={s.meta}>
            Cliente: {report.clientName}
            {report.propertyLabel ? ` · ${report.propertyLabel}` : ""}
          </Text>
        )}
        <Text style={s.meta}>
          {report.dateLabel}, {report.timeLabel}
          {report.durationMin !== null ? ` (${report.durationMin} min)` : ""} · Volume: {report.volume.toLocaleString("pt-BR")} L
        </Text>
        {report.technicianEmail && <Text style={s.meta}>Técnico(a): {report.technicianEmail}</Text>}

        <Text style={s.status}>Situação da água na saída: {STATUS_TEXT[report.finalStatus]}</Text>

        <View style={s.section}>
          <Text style={s.h2}>Parâmetros da água</Text>
          {report.parameters.length === 0 ? (
            <Text>Sem medições registradas.</Text>
          ) : (
            <>
              <View style={[s.row, s.head]}>
                <Text style={s.c1}>Parâmetro</Text>
                <Text style={s.c2}>Chegada</Text>
                <Text style={s.c3}>Saída</Text>
                <Text style={s.c4}>Faixa ideal</Text>
                <Text style={s.c5}>Situação</Text>
              </View>
              {report.parameters.map((p) => (
                <View key={p.key} style={s.row}>
                  <Text style={s.c1}>{p.label}{p.unit ? ` (${p.unit})` : ""}</Text>
                  <Text style={s.c2}>{fmt(p.before)}</Text>
                  <Text style={s.c3}>{fmt(p.after)}</Text>
                  <Text style={s.c4}>{p.ideal ?? "—"}</Text>
                  <Text style={s.c5}>{p.after !== null ? STATUS_TEXT[p.statusAfter] : STATUS_TEXT[p.statusBefore]}</Text>
                </View>
              ))}
            </>
          )}
        </View>

        <View style={s.section}>
          <Text style={s.h2}>Produtos aplicados</Text>
          {report.applications.length === 0 ? (
            <Text>Nenhum produto aplicado neste atendimento.</Text>
          ) : (
            report.applications.map((a, i) => (
              <Text key={i} style={s.li}>
                • {a.product_name}: {fmt(a.quantity_used)} {a.unit}
              </Text>
            ))
          )}
        </View>

        {report.checklist.length > 0 && (
          <View style={s.section}>
            <Text style={s.h2}>Serviços realizados</Text>
            {report.checklist.map((c) => (
              <Text key={c} style={s.li}>• {c}</Text>
            ))}
          </View>
        )}

        {report.notes && (
          <View style={s.section}>
            <Text style={s.h2}>Observações</Text>
            <Text>{report.notes}</Text>
          </View>
        )}

        <Text style={s.footer} fixed>
          Faixas de referência e doses do motor químico do Pool Mind (referência — validar). {GENERAL_SAFETY} Não substitui a orientação do fabricante (rótulo/FDS).
        </Text>
      </Page>
    </Document>
  );
}

export function renderVisitReportPdf(report: VisitReport): Promise<Buffer> {
  return renderToBuffer(<VisitReportDocument report={report} />);
}
