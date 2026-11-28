// ─── Selector valve (educational) ───────────────────────────────────────────
// The 6 standard positions of a multiport valve on sand-type filters. Each one
// lists the path of the water as segments of the diagram drawn by ValveDiagram.

export const VALVE_SAFETY_ALERT =
  "SEMPRE DESLIGUE A BOMBA ANTES DE ALTERAR A POSIÇÃO DA VÁLVULA SELETORA.";

/** Diagram segments (see ValveDiagram) */
export type ValveSegment =
  | "suction" // piscina → bomba
  | "pump_valve" // bomba → válvula
  | "filter_down" // válvula → topo do filtro → fundo (fluxo normal)
  | "filter_up" // fundo do filtro → topo (fluxo invertido)
  | "valve_return" // válvula → retorno da piscina
  | "valve_waste"; // válvula → esgoto

export type ValvePositionKey = "filtrar" | "retrolavar" | "enxaguar" | "drenar" | "recircular" | "fechado";

export interface ValvePosition {
  key: ValvePositionKey;
  label: string;
  /** Water path, in order */
  path: ValveSegment[];
  flow: string;
  when: string;
  tips: string[];
  /** Water leaves the pool through the waste line */
  wastesWater: boolean;
  /** The pump must never run in this position */
  pumpOff?: boolean;
}

export const VALVE_POSITIONS: ValvePosition[] = [
  {
    key: "filtrar",
    label: "Filtrar",
    path: ["suction", "pump_valve", "filter_down", "valve_return"],
    flow: "Piscina → bomba → filtro (de cima para baixo) → retorno da piscina.",
    when: "Uso diário. É a posição normal de funcionamento e de aspiração com água pouco suja.",
    tips: [
      "Anote a pressão do manômetro logo após uma retrolavagem: essa é a pressão de filtro limpo.",
      "Quando a pressão subir em relação ao filtro limpo, é hora de retrolavar.",
    ],
    wastesWater: false,
  },
  {
    key: "retrolavar",
    label: "Retrolavar",
    path: ["suction", "pump_valve", "filter_up", "valve_waste"],
    flow: "Piscina → bomba → filtro (de baixo para cima) → esgoto.",
    when: "Quando a pressão do filtro sobe, ou depois de aspirar muita sujeira.",
    tips: [
      "Deixe correr até a água no visor ficar limpa (em geral 2 a 3 minutos).",
      "Depois da retrolavagem, sempre faça o enxágue (pré-filtro).",
      "Sai água da piscina: confira o nível antes e reponha depois.",
    ],
    wastesWater: true,
  },
  {
    key: "enxaguar",
    label: "Pré-filtro / Enxaguar",
    path: ["suction", "pump_valve", "filter_down", "valve_waste"],
    flow: "Piscina → bomba → filtro (de cima para baixo) → esgoto.",
    when: "Logo após a retrolavagem, para assentar o leito filtrante.",
    tips: [
      "Cerca de 30 segundos a 1 minuto, até a água sair limpa no visor.",
      "Evita que a sujeira solta na retrolavagem volte para a piscina.",
    ],
    wastesWater: true,
  },
  {
    key: "drenar",
    label: "Drenar / Esgotar",
    path: ["suction", "pump_valve", "valve_waste"],
    flow: "Piscina → bomba → esgoto, sem passar pelo filtro.",
    when: "Para baixar o nível da água ou aspirar sujeira pesada (lodo, algas mortas) sem sujar o filtro.",
    tips: [
      "Acompanhe o nível: a bomba não pode puxar ar quando a água ficar abaixo do skimmer.",
      "Na aspiração, feche os ralos de fundo e abra só a linha do aspirador.",
    ],
    wastesWater: true,
  },
  {
    key: "recircular",
    label: "Recircular",
    path: ["suction", "pump_valve", "valve_return"],
    flow: "Piscina → bomba → retorno da piscina, sem passar pelo filtro.",
    when: "Para misturar produtos sem passar pelo filtro (ex.: floculante, conforme o fabricante) ou com o filtro em manutenção.",
    tips: ["A água circula mas não é filtrada: não use como rotina."],
    wastesWater: false,
  },
  {
    key: "fechado",
    label: "Fechado",
    path: [],
    flow: "Sem passagem de água.",
    when: "Para manutenção da bomba ou do pré-filtro com a bomba desligada.",
    tips: ["Nunca ligue a bomba nesta posição: sem saída, a pressão sobe e pode danificar a bomba, o filtro e a tubulação."],
    wastesWater: false,
    pumpOff: true,
  },
];
