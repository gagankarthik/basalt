"use client";
import { useEffect, useRef } from "react";
import * as echarts from "echarts";
import { fmt, useApp } from "@/lib/client";

export type ChartType = "column" | "bar" | "line" | "area" | "donut";
export type ChartRow = { d: unknown; m0: unknown };

const cssVar = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const isDark = () => cssVar("color-scheme") === "dark";
// the accent is chosen for light surfaces; lift it on dark ones so marks stay visible
const lift = (hex: string) => { const n = parseInt(hex.slice(1), 16), m = (c: number) => Math.round(c + (255 - c) * 0.45); return `rgb(${m(n >> 16)},${m((n >> 8) & 255)},${m(n & 255)})`; };
const PALETTE = { light: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"], dark: ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"] };

export function buildOption(type: ChartType, name: string, rows: ChartRow[], f: (v: unknown) => string): echarts.EChartsOption {
  const ink = cssVar("--ink-2"), line = cssVar("--line"), accent = isDark() ? lift(cssVar("--accent")) : cssVar("--accent");
  const base: echarts.EChartsOption = {
    color: isDark() ? PALETTE.dark : PALETTE.light, animationDuration: 200, textStyle: { fontFamily: cssVar("--ui").split(",")[0], color: ink },
    grid: { left: 8, right: 28, top: 12, bottom: 8, containLabel: true },
    tooltip: { trigger: type === "donut" ? "item" : "axis", valueFormatter: (v) => f(v), confine: true, backgroundColor: cssVar("--bg"), borderColor: cssVar("--line-2"), textStyle: { color: cssVar("--ink"), fontSize: 12 } },
  };
  const labels = rows.map((r) => (r.d == null ? "(empty)" : String(r.d))), values = rows.map((r) => r.m0);
  if (type === "donut") return { ...base, legend: { type: "scroll", bottom: 0, textStyle: { color: ink, fontSize: 12 }, itemWidth: 10, itemHeight: 10 }, series: [{ type: "pie", name, radius: ["48%", "72%"], center: ["50%", "45%"], itemStyle: { borderColor: cssVar("--bg"), borderWidth: 2 }, label: { show: false }, data: rows.map((r, i) => ({ name: labels[i], value: Number(r.m0) })) }] };
  const axis = { axisLine: { lineStyle: { color: line } }, axisTick: { show: false }, axisLabel: { color: ink, fontSize: 12, hideOverlap: true }, splitLine: { lineStyle: { color: line } } };
  const valAxis = { type: "value" as const, ...axis, axisLabel: { ...axis.axisLabel, formatter: (v: number) => (Math.abs(v) >= 10000 ? new Intl.NumberFormat("en-US", { notation: "compact" }).format(v) : f(v)) } };
  const catAxis = { type: "category" as const, data: labels, ...axis, splitLine: { show: false } };
  if (type === "bar") return { ...base, xAxis: valAxis, yAxis: { ...catAxis, inverse: true }, series: [{ type: "bar", name, data: values as number[], barMaxWidth: 22, itemStyle: { color: accent, borderRadius: [0, 3, 3, 0] } }] };
  if (type === "column") return { ...base, xAxis: catAxis, yAxis: valAxis, series: [{ type: "bar", name, data: values as number[], barMaxWidth: 36, itemStyle: { color: accent, borderRadius: [3, 3, 0, 0] } }] };
  return { ...base, xAxis: { ...catAxis, boundaryGap: false }, yAxis: valAxis, series: [{ type: "line", name, data: values as number[], symbolSize: 5, showSymbol: rows.length <= 12, lineStyle: { width: 2, color: accent }, itemStyle: { color: accent }, ...(type === "area" ? { areaStyle: { opacity: 0.1 } } : {}) }] };
}

export function Chart({ type, name, rows }: { type: ChartType; name: string; rows: ChartRow[] }) {
  const ref = useRef<HTMLDivElement>(null), inst = useRef<echarts.ECharts | null>(null);
  const settings = useApp((s) => s.config?.settings);
  useEffect(() => {
    if (!ref.current) return;
    const c = (inst.current = echarts.init(ref.current));
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(ref.current);
    return () => { ro.disconnect(); c.dispose(); };
  }, []);
  useEffect(() => {
    inst.current?.setOption(buildOption(type, name, rows, (v) => fmt(v, "number", settings?.locale, settings?.currency)), true);
  }, [type, name, rows, settings?.locale, settings?.currency, settings?.accent, settings?.theme]);
  return <div ref={ref} role="img" aria-label={`${type} chart of ${name}`} style={{ flex: 1, minHeight: 0, width: "100%", height: "100%" }} />;
}
