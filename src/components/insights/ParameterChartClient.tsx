"use client";
import dynamic from "next/dynamic";
import type { Measurement } from "@/types";
import type { ParameterTrend } from "./ParameterChart";
import { Skeleton } from "@/components/ui/Skeleton";

const ParameterChart = dynamic(
  () => import("./ParameterChart").then((m) => m.ParameterChart),
  { ssr: false, loading: () => <Skeleton className="h-48" /> }
);

export function ParameterChartClient({ measurements, trends }: { measurements: Measurement[]; trends: ParameterTrend[] }) {
  return <ParameterChart measurements={measurements} trends={trends} />;
}
