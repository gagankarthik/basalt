import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync, StatementSync } from "node:sqlite";

/**
 * App state (settings, people, runs and the audit log) in one SQLite file, apart from the warehouse.
 * Every change is a transaction, so a crash keeps either the old value or the new one.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS docs (name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit (seq INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS runs_seq ON runs (seq);
`;
export const MIGRATED = "migrated_json";
export const BACKUP_FOLDER = "pre-sqlite-backup";

export type AppStore = ReturnType<typeof createAppStore>;

export function createAppStore(db: DatabaseSync) {
  // FULL because this holds the audit log, secrets and sync cursors: a power cut mustn't lose a write that was reported done
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 10000;");
  db.exec(SCHEMA);
  const stmts = new Map<string, StatementSync>();
  const st = (sql: string) => { let s = stmts.get(sql); if (!s) { s = db.prepare(sql); stmts.set(sql, s); } return s; };
  let depth = 0;
  /** Nested calls join the outer transaction, so helpers can be combined safely. */
  function tx<T>(fn: () => T): T {
    if (depth) { depth++; try { return fn(); } finally { depth--; } }
    db.exec("BEGIN IMMEDIATE"); depth = 1;
    try {
      const out = fn();
      db.exec("COMMIT");
      return out;
    } catch (e) { db.exec("ROLLBACK"); throw e; } finally { depth = 0; }
  }

  const store = {
    tx,
    getDoc<T>(name: string, fallback: T): T {
      const r = st("SELECT value FROM docs WHERE name = ?").get(name) as { value: string } | undefined;
      if (!r) return fallback;
      try { return JSON.parse(r.value) as T; } catch { return fallback; }
    },
    setDoc(name: string, value: unknown) {
      if (value === undefined) st("DELETE FROM docs WHERE name = ?").run(name);
      else st("INSERT INTO docs (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(name, JSON.stringify(value));
    },
    /** Newest first. */
    getAudit<T>(): T[] { return (st("SELECT data FROM audit ORDER BY seq DESC").all() as { data: string }[]).map((r) => JSON.parse(r.data)); },
    /** Adds an entry and hands back the oldest ones past `keep`, oldest first, for archiving. Call dropAudit after they're archived. */
    addAudit<T>(entry: T, keep: number): { overflow: T[]; upTo: number } {
      store.insertAudit(entry);
      const rows = st("SELECT seq, data FROM audit ORDER BY seq DESC LIMIT -1 OFFSET ?").all(keep) as { seq: number; data: string }[];
      return { overflow: rows.reverse().map((r) => JSON.parse(r.data)), upTo: rows.length ? rows[rows.length - 1].seq : 0 };
    },
    insertAudit(entry: unknown) { st("INSERT INTO audit (data) VALUES (?)").run(JSON.stringify(entry)); },
    dropAudit(upTo: number) { if (upTo) st("DELETE FROM audit WHERE seq <= ?").run(upTo); },
    /** Most recently saved first, like the list they replace. */
    getRuns<T>(limit = 500): T[] { return (st("SELECT data FROM runs ORDER BY seq DESC LIMIT ?").all(limit) as { data: string }[]).map((r) => JSON.parse(r.data)); },
    saveRun(run: { id: string }, keep = 500) {
      tx(() => {
        st("INSERT INTO runs (id, seq, data) VALUES (?, (SELECT coalesce(max(seq), 0) + 1 FROM runs), ?) ON CONFLICT (id) DO UPDATE SET seq = excluded.seq, data = excluded.data").run(run.id, JSON.stringify(run));
        const cut = st("SELECT seq FROM runs ORDER BY seq DESC LIMIT 1 OFFSET ?").get(keep) as { seq: number } | undefined;
        if (cut) st("DELETE FROM runs WHERE seq <= ?").run(cut.seq);
      });
    },
    /** Changes a run without moving it to the front. */
    patchRun(run: { id: string }) { st("UPDATE runs SET data = ? WHERE id = ?").run(JSON.stringify(run), run.id); },
    migrated() { return !!st("SELECT 1 FROM meta WHERE key = ?").get(MIGRATED); },
    markMigrated() { st("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run(MIGRATED, new Date().toISOString()); },
  };
  return store;
}

const readParsed = (file: string): unknown => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return undefined; } };

/**
 * Brings the JSON files from before SQLite into the store, once. Files that can't be read stay where they are, as the app ignored them
 * anyway. Imported files then move to a backup folder, after the commit, so a crash in between can only leave copies behind, never lose them.
 */
export function migrateJsonFiles(store: AppStore, dataDir: string) {
  if (store.migrated()) return [];
  const moved: string[] = [];
  store.tx(() => {
    if (store.migrated()) return;
    for (const f of (fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : []).filter((x) => x.endsWith(".json"))) {
      const v = readParsed(path.join(dataDir, f));
      if (v === undefined) continue;
      if (f === "audit.json" && Array.isArray(v)) { for (const e of [...v].reverse()) store.insertAudit(e); }
      else if (f === "runs.json" && Array.isArray(v)) { for (const r of [...v].reverse()) store.saveRun(r as { id: string }); }
      else store.setDoc(f, v);
      moved.push(f);
    }
    // Inside the same transaction, so a half-done import is never marked done
    store.markMigrated();
  });
  return moved;
}

/** Moves imported files aside so they can be put back by hand if ever needed. */
export function backUpMigrated(dataDir: string, moved: string[]) {
  const to = path.join(dataDir, BACKUP_FOLDER);
  fs.mkdirSync(to, { recursive: true });
  for (const f of moved) {
    try { fs.renameSync(path.join(dataDir, f), path.join(to, f)); } catch (e) { console.warn(`Basalt couldn't move ${f} to ${BACKUP_FOLDER} after importing it:`, e); }
  }
}
