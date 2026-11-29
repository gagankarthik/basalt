import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BACKUP_FOLDER, backUpMigrated, createAppStore, migrateJsonFiles } from "./appStore.ts";

const fresh = () => createAppStore(new DatabaseSync(":memory:"));

test("docs round-trip, and undefined deletes", () => {
  const s = fresh();
  assert.deepEqual(s.getDoc("x", 1), 1);
  s.setDoc("x", { a: 2 });
  assert.deepEqual(s.getDoc("x", null), { a: 2 });
  s.setDoc("x", undefined);
  assert.equal(s.getDoc("x", null), null);
});

test("a failed transaction keeps the old value", () => {
  const s = fresh();
  s.setDoc("x", 1);
  assert.throws(() => s.tx(() => { s.setDoc("x", 2); throw new Error("boom"); }));
  assert.equal(s.getDoc("x", 0), 1);
});

test("runs keep the newest first, patch doesn't reorder, and old ones are dropped", () => {
  const s = fresh();
  for (const id of ["a", "b", "c"]) s.saveRun({ id }, 2);
  assert.deepEqual(s.getRuns<{ id: string }>().map((r) => r.id), ["c", "b"]);
  s.patchRun({ id: "b", done: true } as { id: string });
  assert.deepEqual(s.getRuns<{ id: string; done?: boolean }>(), [{ id: "c" }, { id: "b", done: true }]);
});

test("audit hands back the overflow oldest first", () => {
  const s = fresh();
  for (const n of [1, 2]) s.addAudit({ n }, 2);
  const { overflow, upTo } = s.addAudit({ n: 3 }, 2);
  assert.deepEqual(overflow, [{ n: 1 }]);
  s.dropAudit(upTo);
  assert.deepEqual(s.getAudit(), [{ n: 3 }, { n: 2 }]);
});

test("JSON files migrate once and move to the backup folder", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "basalt-store-"));
  fs.writeFileSync(path.join(dir, "config.json"), '{"a":1}');
  fs.writeFileSync(path.join(dir, "runs.json"), '[{"id":"new"},{"id":"old"}]');
  fs.writeFileSync(path.join(dir, "broken.json"), "{");
  const s = fresh(), moved = migrateJsonFiles(s, dir);
  assert.deepEqual(moved.sort(), ["config.json", "runs.json"]);
  assert.deepEqual(s.getDoc("config.json", null), { a: 1 });
  assert.deepEqual(s.getRuns<{ id: string }>().map((r) => r.id), ["new", "old"]);
  assert.deepEqual(migrateJsonFiles(s, dir), []);
  backUpMigrated(dir, moved);
  assert.ok(fs.existsSync(path.join(dir, BACKUP_FOLDER, "config.json")));
  assert.ok(fs.existsSync(path.join(dir, "broken.json")));
  fs.rmSync(dir, { recursive: true, force: true });
});
