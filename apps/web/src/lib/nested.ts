import { q } from "./sql.ts";

export const isNestedType = (type: string) => /^(JSON$|STRUCT\s*\(|MAP\s*\(|UNION\s*\()|\[\d*\]$/i.test(type.trim());

/** How a column travels as text. JSON, because DuckDB's own print of a STRUCT or list isn't reliably read back. */
// A JSON column is already JSON text, and a database reader can hand it over as VARCHAR, which to_json would encode a second time
export const asTextSql = (name: string, type: string) => `CAST(${isNestedType(type) && !/^JSON$/i.test(type.trim()) ? `to_json(${q(name)})` : q(name)} AS VARCHAR) AS ${q(name)}`;
/** The reverse of asTextSql: a value that doesn't fit comes back empty. */
export const fromTextSql = (name: string, type: string) => {
  const c = q(name), t = type.trim();
  if (/^JSON$/i.test(t)) return `TRY_CAST(${c} AS JSON)`;
  return isNestedType(t) ? `TRY_CAST(TRY_CAST(${c} AS JSON) AS ${t})` : `TRY_CAST(${c} AS ${t})`;
};

/** A PostgreSQL array literal, as logical replication sends it, as JSON text. Null when it isn't one. */
export function pgArrayJson(text: string): string | null {
  let i = 0;
  const array = (): unknown[] => {
    const out: unknown[] = [];
    i++;
    if (text[i] === "}") { i++; return out; }
    for (;;) {
      if (text[i] === "{") out.push(array());
      else if (text[i] === '"') {
        let s = "";
        for (i++; text[i] !== '"'; i++) { if (i >= text.length) throw new Error("open quote"); if (text[i] === "\\") i++; s += text[i]; }
        i++;
        out.push(s);
      } else {
        const start = i;
        while (i < text.length && text[i] !== "," && text[i] !== "}") i++;
        const raw = text.slice(start, i);
        out.push(raw === "NULL" ? null : raw);
      }
      if (text[i] === ",") { i++; continue; }
      if (text[i] === "}") { i++; return out; }
      throw new Error("bad array");
    }
  };
  try {
    if (text[0] !== "{") return null;
    const out = array();
    return i === text.length ? JSON.stringify(out) : null;
  } catch { return null; }
}

/** A cell's value on one line: objects as JSON, never "[object Object]". */
export const cellText = (v: unknown) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Indented JSON when a cell holds nested data, including JSON stored as text. Null for anything else. */
export function prettyNested(v: unknown): string | null {
  if (v && typeof v === "object") return JSON.stringify(v, null, 2);
  if (typeof v !== "string" || !/^\s*[{[]/.test(v)) return null;
  try { const d = JSON.parse(v); return d && typeof d === "object" ? JSON.stringify(d, null, 2) : null; } catch { return null; }
}
