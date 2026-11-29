"use client";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import { TREND_WINDOW_DAYS, trendValueAt, type Trend, type TrendKind } from "@/lib/intelligence";
import type { Measurement } from "@/types";

export type TrendParam = "ph" | "chlorine" | "alkalinity";

export interface ParameterTrend {
  key: TrendParam;
  /** null = not enough readings */
  trend: Trend | null;
}

interface Props {
  measurements: Measurement[];
  trends: ParameterTrend[];
}

const TREND_TEXT: Record<TrendKind, string> = {
  rising: "↗ Subindo",
  falling: "↘ Caindo",
  stable: "→ Estável",
  irregular: "↕ Oscilando, sem tendência clara",
};

const hasDirection = (t: Trend | null | undefined): t is Trend => t?.kind === "rising" || t?.kind === "falling";

function trendText(trend: Trend | null | undefined, decimals: number): string {
  if (!trend) return "Tendência: ainda faltam medições";
  const base = TREND_TEXT[trend.kind];
  if (!hasDirection(trend)) return base;
  const perWeek = Math.abs(trend.perWeek).toLocaleString("pt-BR", { maximumFractionDigits: decimals + 1 });
  return `${base} ~${perWeek} por semana`;
}

const PARAMS = [
  { key: "ph", label: "pH", color: "#48cae4", min: 7.2, max: 7.6, decimals: 1 },
  { key: "chlorine", label: "Cloro (mg/L)", color: "#06d6a0", min: 1.0, max: 3.0, decimals: 1 },
  { key: "alkalinity", label: "Alcalinidade (ppm)", color: "#ffd166", min: 80, max: 120, decimals: 0 },
];

const CustomTooltip = ({ active, payload, label }: { active?: boolean; payload?: { color: string; name: string; value: number }[]; label?: string }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass-strong px-3 py-2 text-xs">
      <p className="text-ocean-300 mb-1">{label}</p>
      {payload.map((p) => (
        <p key={p.name} style={{ color: p.color }}>
          {p.name}: <strong>{p.value}</strong>
        </p>
      ))}
    </div>
  );
};

export function ParameterChart({ measurements, trends }: Props) {
  const trendOf = (key: string) => trends.find((t) => t.key === key)?.trend;
  const data = [...measurements]
    .reverse()
    .map((m) => ({
      date: new Date(m.measured_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }),
      ph: m.ph,
      chlorine: m.chlorine,
      alkalinity: m.alkalinity,
      // Only rising/falling have a line, and only over the readings it came from
      ...Object.fromEntries(
        trends.flatMap(({ key, trend }) => {
          const value = hasDirection(trend) ? trendValueAt(trend, m.measured_at) : null;
          return value === null ? [] : [[`${key}Trend`, Math.round(value * 100) / 100]];
        })
      ),
    }));

  return (
    <div className="flex flex-col gap-6">
      {PARAMS.map(({ key, label, color, min, max, decimals }) => (
        <div key={key} className="glass p-4">
          <p className="text-xs font-semibold text-ocean-400 uppercase tracking-wider mb-3">{label}</p>
          <ResponsiveContainer width="100%" height={120}>
            <LineChart data={data} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis dataKey="date" tick={{ fill: "#90e0ef", fontSize: 10 }} tickLine={false} axisLine={false} />
              <YAxis tick={{ fill: "#90e0ef", fontSize: 10 }} tickLine={false} axisLine={false} />
              <Tooltip content={<CustomTooltip />} />
              <ReferenceLine y={min} stroke="rgba(255,255,255,0.15)" strokeDasharray="4 4" />
              <ReferenceLine y={max} stroke="rgba(255,255,255,0.15)" strokeDasharray="4 4" />
              <Line
                type="monotone"
                dataKey={key}
                name={label}
                stroke={color}
                strokeWidth={2}
                dot={{ fill: color, r: 3, strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              />
              {hasDirection(trendOf(key)) && (
                <Line
                  type="linear"
                  dataKey={`${key}Trend`}
                  name="Tendência"
                  stroke="#ffffff"
                  strokeOpacity={0.7}
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                  dot={false}
                  activeDot={false}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
          <div className="flex justify-between text-[10px] text-ocean-400/60 mt-1">
            <span>Ideal: {min} – {max}</span>
          </div>
          <p className="text-xs text-ocean-200 mt-1">{trendText(trendOf(key), decimals)}</p>
        </div>
      ))}
      <p className="text-[11px] text-ocean-400">
        A tendência resume as medições dos últimos {TREND_WINDOW_DAYS} dias (linha tracejada). Ela não prevê o futuro e não
        muda as doses: produtos, chuva e uso alteram a água.
      </p>
    </div>
  );
}
