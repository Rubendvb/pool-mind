// Chemistry engine v2 — public API. Imported as "@/lib/chemistry".
export { buildParameters, overallStatus, isIncomplete, combinedChlorine, getStatus } from "./parameters";
export { calcDosages } from "./dosage";
export { resolveRanges, RANGES_VERSION, RANGES_SOURCE } from "./ranges";
export {
  CATALOG,
  CATALOG_KEYS,
  getCatalogItem,
  catalogForCategory,
  type CatalogItem,
  type CatalogKey,
} from "./catalog";
export { GENERAL_SAFETY, partialDrainPercent } from "./safety";
export { ENGINE_VERSION } from "./constants";
export { estimateCya, cyaFromApplication, type CyaApplication, type CyaEstimate } from "./cya";
export { calcLsi, lsiStatus, TYPICAL_TDS, type LsiResult, type LsiStatus, type LsiMissing } from "./lsi";
