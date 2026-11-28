import { combinedChlorine } from "@/lib/chemistry/parameters";
import type { DiagnosisContext, Finding, Node, Symptom, Tree } from "./types";

// ─── Diagnosis trees (referência — validar com especialista) ─────────────────
// Declarative data following docs/LEVANTAMENTO_MELHORIAS.md §8. Trees never compute
// doses: when a chemical correction is needed they hand off to the treatment plan
// (motor químico), which applies the "no number without data" rule.

const END: Node = { kind: "end" };

const VALVE_ALERT = "SEMPRE DESLIGUE A BOMBA ANTES DE ALTERAR A POSIÇÃO DA VÁLVULA SELETORA.";

const finding = (f: Finding | ((ctx: DiagnosisContext) => Finding), next: Node = END): Node => ({
  kind: "finding",
  finding: f,
  next,
});

// ─── Shared checks ──────────────────────────────────────────────────────────

/** Fresh measurement with the given fields; null when stale or missing */
function freshValue<K extends "ph" | "chlorine" | "alkalinity" | "hardness" | "cya" | "total_chlorine">(
  ctx: DiagnosisContext,
  key: K
): number | null {
  if (!ctx.fresh || !ctx.measurement) return null;
  const v = ctx.measurement[key];
  return v === null || v === undefined ? null : v;
}

const phOut = (ctx: DiagnosisContext) => {
  const ph = freshValue(ctx, "ph");
  if (ph === null) return null;
  return ph < ctx.ranges.ph.min || ph > ctx.ranges.ph.max;
};

const balanceOut = (ctx: DiagnosisContext) => {
  const ph = freshValue(ctx, "ph");
  const ta = freshValue(ctx, "alkalinity");
  if (ph === null || ta === null) return null;
  const hardness = freshValue(ctx, "hardness");
  const r = ctx.ranges;
  return (
    ph < r.ph.min ||
    ph > r.ph.max ||
    ta < r.alkalinity.min ||
    ta > r.alkalinity.max ||
    (hardness !== null && hardness > 0 && (hardness < r.hardness.min || hardness > r.hardness.max))
  );
};

const STALE_MEASUREMENT: Finding = {
  missing: ["Medição das últimas 24 h"],
  measure: ["Cloro livre", "pH", "Alcalinidade", "Estabilizante (CYA)"],
  alerts: ["Sem medição recente: as causas abaixo são prováveis, não confirmadas."],
};

// ─── 8.1 Água verde ─────────────────────────────────────────────────────────

const greenTreatment = finding(
  (ctx) => {
    const cya = freshValue(ctx, "cya");
    const highCya = cya !== null && cya > ctx.ranges.cya.max;
    return {
      actions: [
        "Escove paredes, fundo e degraus para soltar as algas.",
        highCya
          ? "Faça o tratamento sanitizante com cloro NÃO estabilizado (hipoclorito de cálcio ou cloro líquido): o estabilizante está alto."
          : "Faça o tratamento sanitizante pelo plano de tratamento, com um cloro compatível com o nível de estabilizante.",
        "Deixe a bomba ligada recirculando pelo tempo indicado no rótulo do produto.",
        "Se a água continuar turva depois do intervalo, avalie um floculante compatível com o seu filtro e revestimento.",
        "Aspire o fundo (no dreno, se tiver floculado) e limpe o filtro.",
        "Meça de novo: cloro livre, pH e alcalinidade.",
      ],
      alerts: highCya
        ? [`Estabilizante acima de ${ctx.ranges.cya.max} ppm reduz a eficácia do cloro: considere trocar parte da água.`]
        : undefined,
      usePlan: true,
    };
  }
);

const greenFiltration: Node = {
  kind: "question",
  id: "green_filtration",
  text: "A bomba fica ligada menos tempo do que o recomendado, ou o manômetro do filtro está com pressão alta?",
  help: "Em geral a água inteira deve passar pelo filtro pelo menos uma vez por dia.",
  yes: finding(
    {
      causes: [{ text: "Filtração insuficiente", confidence: "provavel" }],
      actions: [
        "Aumente o tempo de filtração diário e retrolave o filtro se a pressão estiver alta.",
      ],
      alerts: [VALVE_ALERT],
    },
    greenTreatment
  ),
  no: greenTreatment,
};

const greenChlorine: Node = {
  kind: "check",
  label: "Cloro livre baixo para o estabilizante atual",
  test: (ctx) => {
    const cl = freshValue(ctx, "chlorine");
    if (cl === null) return null;
    return cl < ctx.ranges.chlorine.min;
  },
  yes: finding(
    (ctx) => ({
      causes: [
        {
          text: `Sanitização insuficiente: cloro livre abaixo de ${ctx.ranges.chlorine.min} mg/L permite o crescimento de algas`,
          confidence: freshValue(ctx, "cya") !== null ? "confirmado" : "provavel",
        },
      ],
      missing: freshValue(ctx, "cya") === null ? ["Estabilizante (CYA): define o cloro mínimo"] : undefined,
    }),
    greenFiltration
  ),
  no: greenFiltration,
  missing: {
    finding: { causes: [{ text: "Sanitização insuficiente (algas)", confidence: "provavel" }] },
    next: greenFiltration,
  },
};

const greenTree: Tree = {
  symptom: "green",
  title: "Água verde",
  description: "Cor verde, paredes escorregadias ou algas visíveis.",
  root: {
    kind: "check",
    label: "Medição recente",
    test: (ctx) => ctx.fresh,
    yes: {
      kind: "check",
      label: "pH fora da faixa",
      test: phOut,
      yes: finding(
        {
          causes: [{ text: "pH fora da faixa reduz a ação do cloro", confidence: "confirmado" }],
          actions: ["Corrija a alcalinidade e o pH primeiro, seguindo o plano de tratamento."],
          usePlan: true,
        },
        greenChlorine
      ),
      no: greenChlorine,
    },
    no: finding(STALE_MEASUREMENT, greenChlorine),
  },
  resolution: "Cloro livre dentro da faixa na nova medição e água transparente, sem algas nas paredes.",
};

// ─── 8.2 Turva / aparência metálica ─────────────────────────────────────────

const cloudyBalance: Node = {
  kind: "check",
  label: "pH, alcalinidade ou dureza fora da faixa",
  test: balanceOut,
  yes: finding({
    causes: [{ text: "Desequilíbrio químico (pH, alcalinidade ou dureza)", confidence: "confirmado" }],
    actions: ["Siga o plano de tratamento para equilibrar a água e meça de novo."],
    usePlan: true,
  }),
  no: finding({
    causes: [{ text: "Partículas finas que o filtro não retém", confidence: "provavel" }],
    actions: [
      "Avalie um clarificante compatível com o seu filtro (siga a dose do rótulo).",
      "Mantenha a filtração ligada e limpe o filtro depois.",
    ],
  }),
  missing: {
    finding: STALE_MEASUREMENT,
    next: finding({
      causes: [{ text: "Desequilíbrio químico ou partículas finas", confidence: "provavel" }],
      actions: ["Meça pH, alcalinidade e dureza antes de usar clarificante."],
    }),
  },
};

const cloudyFilter: Node = {
  kind: "question",
  id: "cloudy_filter",
  text: "O manômetro do filtro está com pressão alta ou a retrolavagem está atrasada?",
  yes: finding(
    {
      causes: [{ text: "Filtro saturado", confidence: "provavel" }],
      actions: ["Retrolave o filtro e depois enxágue antes de voltar a filtrar."],
      alerts: [VALVE_ALERT],
    },
    cloudyBalance
  ),
  no: cloudyBalance,
};

const METALS_NO_SHOCK =
  "NÃO faça cloração de choque nem use oxidantes antes de tratar os metais: o cloro oxida o metal e pode manchar o revestimento.";

const cloudyTree: Tree = {
  symptom: "cloudy",
  title: "Água turva ou com cor metálica",
  description: "Água leitosa, sem transparência, ou com tom marrom, azulado ou esverdeado depois de clorar.",
  root: {
    kind: "question",
    id: "cloudy_metal_signs",
    text: "A água vem de poço ou ficou marrom, azulada ou esverdeada (cor de metal) logo depois de colocar cloro?",
    yes: {
      kind: "question",
      id: "cloudy_metal_test",
      text: "Você tem um teste de metais (ferro, cobre, manganês)?",
      yes: {
        kind: "question",
        id: "cloudy_metal_positive",
        text: "O teste acusou metais?",
        yes: finding({
          causes: [{ text: "Metais dissolvidos na água (ferro, cobre ou manganês)", confidence: "confirmado" }],
          actions: [
            "Aplique um sequestrante de metais (dose do rótulo) antes de qualquer oxidação.",
            "Mantenha a filtração ligada e limpe o filtro depois.",
            "Só depois do sequestrante, siga o plano de tratamento.",
          ],
          alerts: [METALS_NO_SHOCK],
          noShock: true,
        }),
        no: cloudyFilter,
      },
      no: finding(
        {
          causes: [{ text: "Suspeita de metais (ferro, cobre ou manganês)", confidence: "provavel" }],
          missing: ["Teste de metais"],
          measure: ["Teste de metais (ferro, cobre, manganês)"],
          alerts: [METALS_NO_SHOCK],
          noShock: true,
        },
        cloudyFilter
      ),
    },
    no: cloudyFilter,
  },
  resolution: "Água transparente (dá para ver o ralo de fundo) e parâmetros na faixa na nova medição.",
};

// ─── 8.3 Cheiro forte de cloro / irritação ──────────────────────────────────

const smellPh: Node = {
  kind: "check",
  label: "pH fora da faixa",
  test: phOut,
  yes: finding({
    causes: [{ text: "Irritação provavelmente causada pelo pH fora da faixa", confidence: "provavel" }],
    actions: ["Corrija o pH pelo plano de tratamento."],
    usePlan: true,
  }),
  no: {
    kind: "check",
    label: "Cloro livre acima da faixa",
    test: (ctx) => {
      const cl = freshValue(ctx, "chlorine");
      return cl === null ? null : cl > ctx.ranges.chlorine.max;
    },
    yes: finding({
      causes: [{ text: "Excesso de cloro livre", confidence: "confirmado" }],
      actions: ["Não adicione cloro e aguarde a dissipação natural (sol e aeração). Evite o banho até voltar à faixa."],
    }),
    no: finding({
      causes: [{ text: "Nenhuma causa química encontrada nos dados", confidence: "provavel" }],
      actions: ["Verifique a ventilação (piscina coberta) e a quantidade de banhistas. Se persistir, consulte um profissional."],
    }),
  },
  missing: { finding: STALE_MEASUREMENT },
};

const smellTree: Tree = {
  symptom: "chlorine_smell",
  title: "Cheiro forte de cloro ou irritação",
  description: "Cheiro forte, olhos ardendo ou pele irritada depois do banho.",
  root: {
    kind: "check",
    label: "Cloro combinado acima do limite",
    test: (ctx) => {
      if (!ctx.fresh || !ctx.measurement) return null;
      const cc = combinedChlorine(ctx.measurement);
      return cc === null ? null : cc > ctx.ranges.combinedChlorine.warnMax;
    },
    yes: finding(
      (ctx) => ({
        causes: [
          {
            text: `Cloraminas: cloro combinado acima de ${ctx.ranges.combinedChlorine.warnMax} mg/L`,
            confidence: "confirmado",
          },
        ],
        actions: [
          "Aumente o tempo de filtração e a ventilação (se for coberta).",
          "Evite o banho até o cloro combinado baixar.",
          "A supercloração exige cálculo específico com o estabilizante: o app não calcula essa dose. Siga o rótulo do produto ou consulte um profissional.",
        ],
      }),
      smellPh
    ),
    no: smellPh,
    missing: {
      finding: {
        missing: ["Cloro total: sem ele não é possível confirmar cloraminas"],
        measure: ["Cloro total", "Cloro livre", "pH"],
      },
      next: smellPh,
    },
  },
  resolution: "Cloro combinado ≤ limite e pH na faixa na nova medição; sem cheiro forte.",
};

// ─── 8.4 Oleosidade e bordas sujas ─────────────────────────────────────────

const oilyTree: Tree = {
  symptom: "oily",
  title: "Oleosidade ou bordas sujas",
  description: "Mancha gordurosa na linha d'água, película na superfície.",
  root: finding((ctx) => ({
    causes: [
      { text: "Acúmulo de protetor solar, cosméticos, gordura ou matéria orgânica", confidence: "provavel" },
    ],
    actions: [
      "Limpe a linha d'água com esponja macia.",
      ctx.poolType === "vinil" || ctx.poolType === "fibra"
        ? `Use um limpa-bordas próprio para ${ctx.poolType} (produtos abrasivos ou ácidos danificam o revestimento).`
        : "Use um limpa-bordas compatível com o revestimento.",
      "Se o problema voltar com frequência, avalie um produto enzimático para piscinas.",
      "Limpe o elemento filtrante (ou retrolave) para remover a gordura retida.",
      "Peça aos banhistas que tomem uma ducha antes de entrar.",
      "Reavalie em 7 dias.",
    ],
  })),
  resolution: "Linha d'água limpa e sem película na superfície após 7 dias.",
};

export const TREES: Record<Symptom, Tree> = {
  green: greenTree,
  cloudy: cloudyTree,
  chlorine_smell: smellTree,
  oily: oilyTree,
};

export const SYMPTOMS: Symptom[] = ["green", "cloudy", "chlorine_smell", "oily"];
