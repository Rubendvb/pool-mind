// Enum values mirror the CHECK constraints in supabase/migrations/016_equipment.sql.

export const EQUIPMENT_KINDS = ["pump", "filter", "valve", "treatment", "heater", "other"] as const;
export type EquipmentKind = (typeof EQUIPMENT_KINDS)[number];

export const FILTER_MEDIA = ["areia", "vidro", "zeolita", "cartucho", "diatomacea", "outro"] as const;
export type FilterMedia = (typeof FILTER_MEDIA)[number];

export const TREATMENT_KINDS = ["clorador_pastilha", "gerador_sal", "ozonio", "uv", "ionizador", "outro"] as const;
export type TreatmentKind = (typeof TREATMENT_KINDS)[number];

export const MAINTENANCE_KINDS = [
  "backwash", "rinse", "cartridge_clean", "media_change", "basket_clean", "service", "other",
] as const;
export type MaintenanceKind = (typeof MAINTENANCE_KINDS)[number];

export const EQUIPMENT_KIND_LABEL: Record<EquipmentKind, { icon: string; label: string }> = {
  pump: { icon: "⚙️", label: "Bomba" },
  filter: { icon: "🧱", label: "Filtro" },
  valve: { icon: "🔀", label: "Válvula seletora" },
  treatment: { icon: "🧪", label: "Sistema de tratamento" },
  heater: { icon: "🔥", label: "Aquecedor" },
  other: { icon: "🔧", label: "Outro" },
};

export const FILTER_MEDIA_LABEL: Record<FilterMedia, string> = {
  areia: "Areia",
  vidro: "Vidro",
  zeolita: "Zeólita",
  cartucho: "Cartucho",
  diatomacea: "Diatomácea",
  outro: "Outro",
};

export const TREATMENT_KIND_LABEL: Record<TreatmentKind, string> = {
  clorador_pastilha: "Clorador de pastilhas",
  gerador_sal: "Gerador de cloro (sal)",
  ozonio: "Ozônio",
  uv: "Ultravioleta (UV)",
  ionizador: "Ionizador",
  outro: "Outro",
};

export const MAINTENANCE_KIND_LABEL: Record<MaintenanceKind, string> = {
  backwash: "Retrolavagem",
  rinse: "Enxágue (pré-filtro)",
  cartridge_clean: "Limpeza do cartucho",
  media_change: "Troca do elemento filtrante",
  basket_clean: "Limpeza do cesto do pré-filtro",
  service: "Revisão / assistência",
  other: "Outra",
};

/** Filters cleaned by reversing the flow (backwash + rinse) instead of removing a cartridge */
export function isBackwashFilter(media: FilterMedia | null): boolean {
  return media === null || media === "areia" || media === "vidro" || media === "zeolita" || media === "diatomacea";
}

/** Maintenance kinds that make sense for each equipment kind (shown in the form) */
export function maintenanceKindsFor(kind: EquipmentKind, media: FilterMedia | null): MaintenanceKind[] {
  if (kind === "filter") {
    return isBackwashFilter(media)
      ? ["backwash", "rinse", "media_change", "service", "other"]
      : ["cartridge_clean", "media_change", "service", "other"];
  }
  if (kind === "pump") return ["basket_clean", "service", "other"];
  return ["service", "other"];
}

// ─── Task presets ───────────────────────────────────────────────────────────
// Recurring tasks suggested per equipment. They become normal tasks
// (category "piscina"), so they reuse the trigger that advances next_due.
// Frequencies are typical suggestions — the user can edit them afterwards.

export const TASK_PRESET_KEYS = ["pressure_check", "backwash", "cartridge_clean", "basket_clean"] as const;
export type TaskPresetKey = (typeof TASK_PRESET_KEYS)[number];

export interface TaskPreset {
  key: TaskPresetKey;
  /** `n` = "<equipment> · <pool>" (tasks have no pool_id, so the title says which pool) */
  title: (n: string) => string;
  frequency: "semanal" | "quinzenal" | "mensal";
}

export const TASK_PRESETS: Record<TaskPresetKey, TaskPreset> = {
  pressure_check: { key: "pressure_check", title: (n) => `Conferir pressão do filtro (${n})`, frequency: "semanal" },
  backwash: { key: "backwash", title: (n) => `Retrolavar e enxaguar o filtro (${n})`, frequency: "semanal" },
  cartridge_clean: { key: "cartridge_clean", title: (n) => `Lavar o cartucho do filtro (${n})`, frequency: "quinzenal" },
  basket_clean: { key: "basket_clean", title: (n) => `Limpar o cesto do pré-filtro da bomba (${n})`, frequency: "semanal" },
};

export function taskPresetsFor(kind: EquipmentKind, media: FilterMedia | null): TaskPresetKey[] {
  if (kind === "filter") {
    return isBackwashFilter(media) ? ["pressure_check", "backwash"] : ["pressure_check", "cartridge_clean"];
  }
  if (kind === "pump") return ["basket_clean"];
  return [];
}
