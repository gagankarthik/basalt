import type { Result, Kind } from "./types.ts";

export const q = (id: string) => `"${id.replace(/"/g, '""')}"`;
export const lit = (v: string) => `'${v.replace(/'/g, "''")}'`;
export const table = (full: string) => full.split(".").map(q).join(".");

export function kindOf(type: string): Kind {
  const t = type.toUpperCase();
  if (/\[\]|STRUCT|MAP|JSON|LIST/.test(t)) return "json";
  if (/INT|DOUBLE|FLOAT|REAL|DECIMAL|NUMERIC/.test(t)) return "number";
  if (/DATE|TIME/.test(t)) return "date";
  if (/BOOL/.test(t)) return "bool";
  return "text";
}

export function toCsv(r: Pick<Result, "columns" | "rows">) {
  const cell = (v: unknown) => { if (v == null) return ""; const s = typeof v === "object" ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [r.columns.map((c) => cell(c.name)).join(","), ...r.rows.map((row) => r.columns.map((c) => cell(row[c.name])).join(","))].join("\n");
}
