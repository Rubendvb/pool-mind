import type { Measurement, PoolType } from "@/types";
import type { ResolvedRanges } from "@/lib/chemistry/ranges";

export type Symptom = "green" | "cloudy" | "chlorine_smell" | "oily";

export type Confidence = "provavel" | "confirmado";

export interface Cause {
  text: string;
  confidence: Confidence;
}

/** What a node adds to the result while the tree is walked */
export interface Finding {
  causes?: Cause[];
  /** Data that is missing to confirm a cause */
  missing?: string[];
  /** Measurements to take (or repeat) */
  measure?: string[];
  /** Ordered actions for the user */
  actions?: string[];
  alerts?: string[];
  /** Hand off to the treatment plan (the engine computes doses, never the tree) */
  usePlan?: boolean;
  /** Metals suspected: no shock/oxidation until sequestered */
  noShock?: boolean;
}

export interface DiagnosisContext {
  measurement: Measurement | null;
  /** Measurement taken less than 24 h ago */
  fresh: boolean;
  ranges: ResolvedRanges;
  poolType: PoolType | undefined;
}

export type Node =
  | {
      kind: "question";
      id: string;
      text: string;
      help?: string;
      yes: Node;
      no: Node;
    }
  | {
      kind: "check";
      label: string;
      /** null = the data needed is missing */
      test: (ctx: DiagnosisContext) => boolean | null;
      yes: Node;
      no: Node;
      /** Branch when data is missing (defaults to `no`); `missing` lists what to ask for */
      missing?: { finding: Finding; next?: Node };
    }
  | { kind: "finding"; finding: Finding | ((ctx: DiagnosisContext) => Finding); next?: Node }
  | { kind: "end" };

export interface Tree {
  symptom: Symptom;
  title: string;
  description: string;
  root: Node;
  /** How to know the problem is solved */
  resolution: string;
}

export interface DiagnosisResult {
  symptom: Symptom;
  causes: Cause[];
  missing: string[];
  measure: string[];
  actions: string[];
  alerts: string[];
  usePlan: boolean;
  noShock: boolean;
  resolution: string;
}

export interface PendingQuestion {
  id: string;
  text: string;
  help?: string;
}

export type DiagnosisOutcome =
  | { status: "question"; question: PendingQuestion; answered: number }
  | { status: "done"; result: DiagnosisResult };
