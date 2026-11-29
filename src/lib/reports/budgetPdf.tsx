// PDF of a budget (Fase 14). Server-only. Built-in Helvetica (WinAnsi): accents
// are fine, but no emoji or arrows.
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { budgetNumber, budgetSubtotal, formatDay, type BudgetDocument } from "@/lib/erp";
import { formatCurrency } from "@/lib/finance";

const s = StyleSheet.create({
  page: { padding: 36, paddingBottom: 56, fontSize: 10, fontFamily: "Helvetica", color: "#0b1f33" },
  org: { fontSize: 11, fontFamily: "Helvetica-Bold", color: "#0077b6", marginBottom: 4 },
  title: { fontSize: 16, fontFamily: "Helvetica-Bold", marginBottom: 6 },
  meta: { fontSize: 9, color: "#444", marginBottom: 2 },
  table: { marginTop: 14 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#ccd", paddingVertical: 5 },
  head: { fontFamily: "Helvetica-Bold", backgroundColor: "#f1f5f9" },
  desc: { width: "46%", paddingRight: 6 },
  kind: { width: "12%" },
  num: { width: "14%", textAlign: "right" },
  totals: { marginTop: 10, alignItems: "flex-end" },
  total: { fontSize: 13, fontFamily: "Helvetica-Bold", marginTop: 4 },
  notes: { marginTop: 16 },
  h2: { fontSize: 11, fontFamily: "Helvetica-Bold", marginBottom: 4, color: "#023e8a" },
  footer: { position: "absolute", bottom: 24, left: 36, right: 36, fontSize: 8, color: "#666" },
});

// Intl puts a non-breaking space after "R$"; a plain one is safe in any font
const money = (n: number) => formatCurrency(n).replace(/\s/g, " ");

function BudgetPdf({ doc }: { doc: BudgetDocument }) {
  return (
    <Document title={`Orçamento ${budgetNumber(doc.number)}`} author={doc.organizationName} language="pt-BR">
      <Page size="A4" style={s.page}>
        <Text style={s.org}>{doc.organizationName}</Text>
        <Text style={s.title}>Orçamento {budgetNumber(doc.number)}: {doc.title}</Text>
        <Text style={s.meta}>Cliente: {doc.clientName}</Text>
        <Text style={s.meta}>
          Emitido em {formatDay(doc.issuedOn)}
          {doc.validUntil ? ` · Válido até ${formatDay(doc.validUntil)}` : ""}
        </Text>

        <View style={s.table}>
          <View style={[s.row, s.head]} fixed>
            <Text style={s.desc}>Descrição</Text>
            <Text style={s.kind}>Tipo</Text>
            <Text style={s.num}>Qtd.</Text>
            <Text style={s.num}>Unitário</Text>
            <Text style={s.num}>Total</Text>
          </View>
          {doc.items.map((item, i) => (
            <View key={i} style={s.row} wrap={false}>
              <Text style={s.desc}>{item.description}</Text>
              <Text style={s.kind}>{item.kind === "service" ? "Serviço" : "Produto"}</Text>
              <Text style={s.num}>{item.quantity.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}</Text>
              <Text style={s.num}>{money(item.unit_price)}</Text>
              <Text style={s.num}>{money(item.line_total)}</Text>
            </View>
          ))}
        </View>

        <View style={s.totals} wrap={false}>
          {doc.discount > 0 && (
            <>
              <Text>Subtotal: {money(budgetSubtotal(doc.items))}</Text>
              <Text>Desconto: {money(doc.discount)}</Text>
            </>
          )}
          <Text style={s.total}>Total: {money(doc.total)}</Text>
        </View>

        {doc.notes && (
          <View style={s.notes}>
            <Text style={s.h2}>Observações</Text>
            <Text>{doc.notes}</Text>
          </View>
        )}

        <Text style={s.footer} fixed>Orçamento, não vale como nota fiscal nem recibo.</Text>
      </Page>
    </Document>
  );
}

export function renderBudgetPdf(doc: BudgetDocument): Promise<Buffer> {
  return renderToBuffer(<BudgetPdf doc={doc} />);
}
