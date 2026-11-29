import crypto from "node:crypto";
import { api, HttpError } from "@/server/auth";
import { openSource } from "@/server/connectors";
import { withConn } from "@/server/engine";
import { audit, deleteSecret, getConfig, getRuns, saveConfig, saveSecret } from "@/server/files";
import { ensureSampleSource } from "@/server/jobs";
import { checkBucket } from "@/server/s3";
import { detectPii, piiLabel } from "@/lib/pii";
import { s3Message } from "@/lib/s3Errors";
import { q } from "@/lib/sql";
import type { Connection, Pipeline, StreamCfg } from "@/lib/types";

const slugify = (s: string, taken: string[]) => {
  const base = s.toLowerCase().replace(/\W+/g, "_").replace(/^_+|_+$/g, "") || "source";
  let slug = base, i = 2;
  while (taken.includes(slug)) slug = `${base}_${i++}`;
  return slug;
};

/** A PostgreSQL source or an S3 export destination, checked for the fields each can't work without. */
function draft(b: Record<string, unknown>): Connection {
  const text = (k: string) => String(b[k] ?? "").trim() || undefined;
  if (b.type === "s3") {
    if (!b.database) throw new HttpError(400, "Enter the bucket.");
    const chain = b.auth === "chain";
    if (!chain && (!b.user || !b.password)) throw new HttpError(400, "Enter the access key ID and secret.");
    return { id: "", name: String(b.name || b.database), type: "s3", slug: "", database: text("database"), prefix: text("prefix"), region: text("region"), host: text("host"), ...(chain ? { auth: "chain" as const } : { user: text("user") }), createdAt: "" };
  }
  if (b.type !== "postgres") throw new HttpError(400, "Basalt connects to PostgreSQL databases.");
  if (!b.host || !b.database || !b.user) throw new HttpError(400, "Enter the host, database and user.");
  const ca = b.ssl ? text("ca") : undefined;
  if (ca && !ca.includes("-----BEGIN CERTIFICATE-----")) throw new HttpError(400, "Paste the CA certificate in PEM format.");
  return { id: "", name: String(b.name || b.database), type: "postgres", slug: "", host: String(b.host), port: Number(b.port) || undefined, database: String(b.database), user: String(b.user), ssl: !!b.ssl, ...(ca ? { ca, caOnly: !!b.caOnly } : {}), createdAt: "" };
}
const streamDefaults = (name: string, pk?: string): StreamCfg => ({ name, enabled: true, mode: "full_refresh", primaryKey: pk, rules: {} });

/** Reads catalog and personal data findings for one source. */
async function inspect(conn: Connection, password?: string) {
  if (conn.type === "sample") await ensureSampleSource();
  const src = await openSource(conn, password);
  // A full sync reads every row, so it can hold back a column this sample looked fine in. It still has to be listed here to get a rule.
  const pl = getConfig().pipelines.find((p) => p.connectionId === conn.id);
  const lastSync = pl && getRuns().find((r) => r.kind === "sync" && r.refId === pl.id && r.status !== "running");
  try {
    const checks = await src.check();
    const streams = await src.discover();
    const out = [];
    for (const s of streams) {
      const cols = [];
      const held = lastSync?.streams?.find((x) => x.name === s.name)?.heldBack ?? [];
      for (const c of s.columns) {
        const found = detectPii(c.name, await src.sample(s.name, c.name).catch(() => [])) ?? (held.includes(c.name) ? { kind: "Personal data found in a nested field", rule: "drop" as const } : null);
        cols.push({ ...c, pii: piiLabel(found), suggested: found?.rule ?? null });
      }
      out.push({ ...s, columns: cols, rowCount: await src.count(s.name).catch(() => undefined) });
    }
    return { checks, streams: out };
  } finally { await src.close().catch(() => {}); }
}
const checkS3 = (conn: Connection, secret: string) => checkBucket(conn, secret).then((checks) => ({ checks, streams: [] })).catch((e: Error) => { throw new HttpError(400, s3Message(e.message)); });

export const GET = api("viewer", async (req) => {
  const id = new URL(req.url).searchParams.get("inspect");
  const conn = getConfig().connections.find((c) => c.id === id);
  if (!conn) throw new HttpError(404, "This connection no longer exists.");
  if (conn.type === "s3") throw new HttpError(400, "A bucket is only written to, so there's nothing to inspect.");
  return inspect(conn);
});

export const POST = api("editor", async (req, user) => {
  const b = await req.json(), cfg = getConfig(), password = String(b.password ?? "");
  const conn = draft(b);
  if (conn.type === "s3" && user.role !== "admin") throw new HttpError(403, "Only admins can add a bucket to export to.");
  if (b.action === "test") return conn.type === "s3" ? checkS3(conn, password) : inspect(conn, password);
  conn.id = crypto.randomUUID();
  conn.slug = slugify(conn.name, cfg.connections.map((c) => c.slug));
  conn.createdAt = new Date().toISOString();
  // Saved only once it works, so a bad login isn't kept
  const { streams } = conn.type === "s3" ? await checkS3(conn, password) : await inspect(conn, password);
  if (password) saveSecret(conn.id, password);
  // A bucket is a destination, so it gets no pipeline
  const pl: Pipeline | undefined = conn.type === "s3" ? undefined : { id: crypto.randomUUID(), name: `${conn.name} to warehouse`, connectionId: conn.id, schedule: 0, paused: false, streams: streams.map((s) => ({ ...streamDefaults(s.name, s.primaryKey), cursor: s.cursor })) };
  saveConfig({ ...cfg, connections: [...cfg.connections, conn], pipelines: pl ? [...cfg.pipelines, pl] : cfg.pipelines });
  audit(user.name, "Added connection", conn.name);
  return { connection: conn, pipeline: pl };
});

/** Host, port, TLS and login for a database connection. Its copied data and pipelines stay. The saved password is never sent back. */
export const PATCH = api("admin", async (req, user) => {
  const b = await req.json(), conn = getConfig().connections.find((c) => c.id === b.id), password = String(b.password ?? "");
  if (!conn) throw new HttpError(404, "This connection no longer exists.");
  if (conn.type !== "postgres") throw new HttpError(400, "Only PostgreSQL connections can be edited here.");
  const d = draft({ type: conn.type, name: conn.name, database: conn.database, host: b.host, port: b.port, user: b.user, ssl: b.ssl, ca: b.ca, caOnly: b.caOnly });
  const rest = { ...conn }; delete rest.ca; delete rest.caOnly;
  const next: Connection = { ...rest, host: d.host, port: d.port, user: d.user, ssl: d.ssl, ...(d.ca ? { ca: d.ca, caOnly: d.caOnly } : {}) };
  // Otherwise whoever can edit could send the saved password to a server of their choosing, or in the clear
  if ((next.host !== conn.host || next.port !== conn.port || (conn.ssl && !next.ssl)) && !password) throw new HttpError(400, "Enter the password again to use it with a new address or without TLS.");
  await inspect(next, password || undefined);
  const cfg = getConfig();
  saveConfig({ ...cfg, connections: cfg.connections.map((c) => (c.id === conn.id ? next : c)) });
  if (password) saveSecret(conn.id, password);
  const changed = (["host", "port", "user", "ssl", "ca", "caOnly"] as const).filter((k) => next[k] !== conn[k]);
  audit(user.name, "Edited connection", `${conn.name}: ${[...changed, ...(password ? ["password"] : [])].join(", ") || "nothing changed"}`, true);
  return { connection: next };
});

export const DELETE = api("admin", async (req, user) => {
  const id = new URL(req.url).searchParams.get("id"), cfg = getConfig();
  const conn = cfg.connections.find((c) => c.id === id);
  if (!conn) throw new HttpError(404, "This connection no longer exists.");
  // Data first: if this fails the connection is still there to retry, and nothing is left orphaned
  if (conn.type !== "s3") await withConn((c) => c.run(`DROP SCHEMA IF EXISTS ${q(`raw_${conn.slug}`)} CASCADE`));
  deleteSecret(conn.id);
  saveConfig({ ...cfg, connections: cfg.connections.filter((c) => c.id !== id), pipelines: cfg.pipelines.filter((p) => p.connectionId !== id) });
  audit(user.name, "Removed connection and its copied data", conn.name, true);
});
