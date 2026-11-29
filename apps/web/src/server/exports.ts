import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { s3Message } from "@/lib/s3Errors";
import { lit, q } from "@/lib/sql";
import type { Connection } from "@/lib/types";
import { raise, resolve } from "./alerts";
import { HttpError } from "./auth";
import { scratchDb, withConn } from "./engine";
import { getConfig, getSecret, readJson, writeJson } from "./files";
import { bucketUrl, openBucket } from "./s3";

// Called indirectly on purpose: the bundler reads a direct path.join with variable parts as a glob over the project, which lists ./data in the build
const joinPath = path.join.bind(path);

export const EXT: Record<string, { copy: string; type: string }> = {
  csv: { copy: "FORMAT csv, HEADER true", type: "text/csv" },
  parquet: { copy: "FORMAT parquet", type: "application/vnd.apache.parquet" },
};
type Col = { name: string; type: string };
export const parts = (table: string) => { const m = /^(\w+)\.(\w+)$/.exec(table); if (!m) throw new HttpError(400, "Choose a table to export."); return [m[1], m[2]]; };
const checkFormat = (format: string) => { if (!EXT[format]) throw new HttpError(400, "Choose CSV or Parquet."); };

/** Rows leave the warehouse only through this read, so an export can only contain data that's already masked. */
async function rowsOf<T>(table: string, fn: (cols: Col[], rows: AsyncIterable<(string | null)[]>) => Promise<T>) {
  const [schema, name] = parts(table);
  return withConn(async (c) => {
    const cols = ((await c.runAndReadAll(`SELECT column_name n, data_type t FROM information_schema.columns WHERE table_schema = ${lit(schema)} AND table_name = ${lit(name)} ORDER BY ordinal_position`)).getRowObjectsJson() as { n: string; t: string }[]).map((x) => ({ name: x.n, type: x.t }));
    if (!cols.length) throw new HttpError(404, `${table} isn't in the warehouse.`);
    const r = await c.stream(`SELECT ${cols.map((x) => `CAST(${q(x.name)} AS VARCHAR)`).join(", ")} FROM ${q(schema)}.${q(name)}`);
    async function* iter() {
      for (;;) {
        const chunk = await r.fetchChunk();
        if (!chunk || chunk.rowCount === 0) return;
        for (const row of chunk.getRows()) yield row.map((v) => (v == null ? null : String(v)));
      }
    }
    return fn(cols, iter());
  });
}

async function toNdjson(cols: Col[], rows: AsyncIterable<(string | null)[]>, file: string) {
  const out = fs.createWriteStream(file);
  for await (const r of rows) {
    const o = Object.fromEntries(cols.map((c, i) => [c.name, r[i]]));
    if (!out.write(`${JSON.stringify(o)}\n`)) await new Promise<void>((d) => out.once("drain", () => d()));
  }
  await new Promise<void>((d) => out.end(() => d()));
}

/** Writes a warehouse table as a file, to a bucket or to a temporary local path. The warehouse has no file or network access, so a separate engine writes it. */
export async function writeFile(table: string, format: string, target: string, conn?: Connection) {
  checkFormat(format);
  const tmp = joinPath(os.tmpdir(), `basalt-${crypto.randomUUID()}`);
  const gate = conn ? await openBucket(conn, getSecret(conn.id) ?? "") : await scratchDb().then(async (db) => { const c = await db.connect(); return { c, close: () => { c.closeSync(); db.closeSync(); } }; });
  try {
    const cols = await rowsOf(table, async (c, rows) => { await toNdjson(c, rows, tmp); return c; });
    // All columns were written as text; the warehouse's own types are restored here
    const typed = cols.map((c) => `TRY_CAST(${q(c.name)} AS ${c.type}) AS ${q(c.name)}`).join(", ");
    const from = `read_json(${lit(tmp)}, format = 'newline_delimited', columns = {${cols.map((c) => `${lit(c.name)}: 'VARCHAR'`).join(", ")}}, maximum_object_size = 268435456)`;
    await gate.c.run(`COPY (SELECT ${typed} FROM ${from}) TO ${lit(target)} (${EXT[format].copy})`);
  } finally { gate.close(); fs.rmSync(tmp, { force: true }); }
}

/** Sends one table to a bucket. Shared by the Export button and schedules. */
export async function deliver(table: string, format: string, conn: Connection, target?: string) {
  const name = parts(table)[1];
  checkFormat(format);
  if (conn.type !== "s3") throw new HttpError(400, "Basalt only ever reads from a database. Choose a bucket to export to.");
  const rel = String(target ?? "").replace(/^\/+/, "") || `exports/${name}.${format}`;
  if (rel.split("/").includes("..")) throw new HttpError(400, "Enter a path inside this bucket.");
  const to = bucketUrl(conn, rel);
  await writeFile(table, format, to, conn).catch((e: Error) => { throw e instanceof HttpError ? e : new Error(s3Message(e.message)); });
  return { written: to };
}

export type ScheduledExport = { id: string; table: string; format: string; connectionId: string; path?: string; every: number; createdBy: string; lastAt?: string; lastError?: string };
const FILE = "scheduled-exports.json";
export const getScheduled = () => readJson<ScheduledExport[]>(FILE, []);
export const saveScheduled = (l: ScheduledExport[]) => writeJson(FILE, l);
export async function runScheduledExports() {
  const list = getScheduled(), now = Date.now(); let changed = false;
  for (const x of list) {
    if (x.lastAt && now - Date.parse(x.lastAt) < x.every * 60000) continue;
    const conn = getConfig().connections.find((c) => c.id === x.connectionId), key = `export:${x.id}`;
    x.lastAt = new Date(now).toISOString(); changed = true;
    try {
      if (!conn) throw new Error("Its connection was removed.");
      await deliver(x.table, x.format, conn, x.path);
      x.lastError = undefined; await resolve(key, `Export working again: ${x.table}`, "/pipelines");
    } catch (e) { x.lastError = e instanceof Error ? e.message : String(e); await raise(key, "bad", `Export failed: ${x.table}`, x.lastError, "/pipelines"); }
  }
  if (changed) { const fresh = getScheduled(); saveScheduled(fresh.map((f) => list.find((y) => y.id === f.id) ?? f)); }
}
