import type { Measurement, PoolType } from "@/types";
import { resolveRanges } from "@/lib/chemistry/ranges";
import type {
  DiagnosisContext,
  DiagnosisOutcome,
  DiagnosisResult,
  Finding,
  Node,
  Tree,
} from "./types";

// ─── Diagnosis interpreter ──────────────────────────────────────────────────
// Walks a declarative tree (trees.ts). Questions are answered by the user; checks
// read the latest measurement. Pure: `now` is injected for the freshness check.

export const FRESH_MEASUREMENT_HOURS = 24;

export function isFresh(m: Measurement | null, now: Date): boolean {
  if (!m) return false;
  const age = now.getTime() - new Date(m.measured_at).getTime();
  return age >= 0 && age < FRESH_MEASUREMENT_HOURS * 3_600_000;
}

export function buildContext(
  measurement: Measurement | null,
  now: Date,
  poolType?: PoolType
): DiagnosisContext {
  return {
    measurement,
    fresh: isFresh(measurement, now),
    ranges: resolveRanges({ poolType, cya: measurement?.cya }),
    poolType,
  };
}

function pushUnique(list: string[], items: string[] | undefined) {
  for (const item of items ?? []) if (!list.includes(item)) list.push(item);
}

function merge(result: DiagnosisResult, f: Finding) {
  for (const c of f.causes ?? []) {
    if (!result.causes.some((x) => x.text === c.text)) result.causes.push(c);
  }
  pushUnique(result.missing, f.missing);
  pushUnique(result.measure, f.measure);
  pushUnique(result.actions, f.actions);
  pushUnique(result.alerts, f.alerts);
  if (f.usePlan) result.usePlan = true;
  if (f.noShock) result.noShock = true;
}

/**
 * Runs the tree with the answers given so far. Returns the next unanswered question,
 * or the final result once every reachable question is answered.
 */
export function runDiagnosis(
  tree: Tree,
  ctx: DiagnosisContext,
  answers: Record<string, boolean>
): DiagnosisOutcome {
  const result: DiagnosisResult = {
    symptom: tree.symptom,
    causes: [],
    missing: [],
    measure: [],
    actions: [],
    alerts: [],
    usePlan: false,
    noShock: false,
    resolution: tree.resolution,
  };

  let node: Node | undefined = tree.root;
  let answered = 0;
  // Trees are finite and acyclic; the guard protects against a malformed tree
  for (let guard = 0; node && guard < 200; guard++) {
    switch (node.kind) {
      case "end":
        node = undefined;
        break;
      case "finding":
        merge(result, typeof node.finding === "function" ? node.finding(ctx) : node.finding);
        node = node.next;
        break;
      case "question": {
        const answer = answers[node.id];
        if (answer === undefined) {
          return {
            status: "question",
            question: { id: node.id, text: node.text, help: node.help },
            answered,
          };
        }
        answered++;
        node = answer ? node.yes : node.no;
        break;
      }
      case "check": {
        const value = node.test(ctx);
        if (value === null) {
          if (node.missing) {
            merge(result, node.missing.finding);
            node = node.missing.next ?? node.no;
          } else {
            node = node.no;
          }
        } else {
          node = value ? node.yes : node.no;
        }
        break;
      }
    }
  }

  // Shock is forbidden while metals are suspected: drop actions that would contradict it
  if (result.noShock) {
    result.actions = result.actions.filter((a) => !/supercloração|choque/i.test(a));
  }

  return { status: "done", result };
}
