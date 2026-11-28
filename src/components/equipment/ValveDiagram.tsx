import type { ValvePosition, ValveSegment } from "@/lib/equipment";

// Schematic of pool → pump → multiport valve → filter → return/waste.
// Active segments of the position are highlighted with arrows; the rest is dimmed.

const SEGMENTS: Record<ValveSegment, string> = {
  suction: "M60 82 V120",
  pump_valve: "M78 140 H120 V60 H152",
  filter_down: "M164 78 V150",
  filter_up: "M176 150 V78",
  valve_return: "M170 42 V12 H74 V20",
  valve_waste: "M188 60 H292 V124",
};

const ORDER: ValveSegment[] = ["suction", "pump_valve", "filter_down", "filter_up", "valve_return", "valve_waste"];

export function ValveDiagram({ position }: { position: ValvePosition }) {
  const active = new Set(position.path);
  const markerId = `arrow-${position.key}`;

  return (
    <svg
      viewBox="0 0 320 180"
      role="img"
      aria-label={`Caminho da água em ${position.label}: ${position.flow}`}
      className="w-full h-auto"
    >
      <defs>
        <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="currentColor" className="text-ocean-500" />
        </marker>
      </defs>

      {/* pipes */}
      {ORDER.map((seg) => {
        const on = active.has(seg);
        return (
          <path
            key={seg}
            d={SEGMENTS[seg]}
            fill="none"
            stroke="currentColor"
            strokeWidth={on ? 4 : 2}
            strokeDasharray={on ? undefined : "4 4"}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={on ? "text-ocean-500" : "text-white/15"}
            markerEnd={on ? `url(#${markerId})` : undefined}
          />
        );
      })}

      {/* pool */}
      <rect x="10" y="20" width="80" height="60" rx="8" className="fill-ocean-800/40 stroke-ocean-500/60" strokeWidth="1.5" />
      <text x="50" y="55" textAnchor="middle" className="fill-ocean-100 text-[11px]">Piscina</text>

      {/* pump */}
      <circle cx="60" cy="140" r="18" className="fill-ocean-900/80 stroke-ocean-400/60" strokeWidth="1.5" />
      <text x="60" y="144" textAnchor="middle" className="fill-ocean-100 text-[10px]">Bomba</text>

      {/* filter tank */}
      <rect x="146" y="78" width="48" height="84" rx="20" className="fill-ocean-900/50 stroke-ocean-400/60" strokeWidth="1.5" />
      <text x="170" y="174" textAnchor="middle" className="fill-ocean-300 text-[10px]">Filtro</text>

      {/* valve */}
      <circle cx="170" cy="60" r="17" className={`stroke-ocean-300 ${position.pumpOff ? "fill-status-danger/40" : "fill-ocean-700"}`} strokeWidth="1.5" />
      <text x="170" y="64" textAnchor="middle" className="fill-white text-[9px] font-semibold">Válvula</text>

      {/* labels */}
      <text x="122" y="10" textAnchor="middle" className="fill-ocean-300 text-[9px]">retorno</text>
      <text x="292" y="140" textAnchor="middle" className="fill-ocean-300 text-[10px]">Esgoto</text>
      {position.pumpOff && (
        <text x="240" y="100" textAnchor="middle" className="fill-status-danger text-[10px] font-semibold">sem passagem</text>
      )}
    </svg>
  );
}
