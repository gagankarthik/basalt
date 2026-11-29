import assert from "node:assert/strict";
import { test } from "node:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { checkViewerRead, type ViewerLimits } from "./rowSecurity.ts";
import { RUN_HIDDEN, viewerConfig, viewerRun } from "./viewer.ts";
import type { Config, Run } from "./types.ts";

const cfg = { connections: [{ id: "c", name: "c", type: "postgres", slug: "c", host: "BODY", user: "BODY", ca: "BODY", createdAt: "" }], pipelines: [], queries: [{ id: "q", name: "x", sql: "BODY", owner: "Ada", updatedAt: "" }, { id: "own", name: "y", sql: "s", owner: "Vi", updatedAt: "" }], settings: {} } as unknown as Config;

test("viewer config has no connection details or other people's SQL", () => {
  const v = viewerConfig(cfg, { name: "Vi" });
  assert.ok(!JSON.stringify(v).includes("BODY"));
  assert.deepEqual(v.queries.map((q) => q.id), ["own"]);
  assert.deepEqual(v.connections.map((c) => c.id), ["c"]);
});
test("viewer run: no error text, and limited viewers no counts", () => {
  const r: Run = { id: "r", kind: "sync", refId: "p", name: "n", status: "failed", startedAt: "", trigger: "manual", actor: "a", summary: "VALUE",
    streams: [{ name: "s", status: "failed", read: 5, written: 5, heldBack: ["h"], error: "VALUE" }],
    messages: [{ type: "STATE", at: "", state: { cursor: "VALUE" } }, { type: "LOG", at: "", message: "VALUE" }, { type: "TRACE", at: "", level: "ERROR", message: "VALUE" }, { type: "TRACE", at: "", level: "INFO", message: "COMPLETE" }] };
  const plain = viewerRun(r, false);
  assert.ok(!JSON.stringify(plain).includes("VALUE"));
  assert.equal(plain.summary, RUN_HIDDEN);
  assert.deepEqual(plain.messages!.map((m) => m.message), ["COMPLETE"]);
  const lim = viewerRun(r, true);
  assert.ok(!JSON.stringify(lim).includes("VALUE"));
  assert.equal(lim.messages, undefined);
  assert.equal(lim.streams![0].read, 0);
});

const c = await (await DuckDBInstance.create(":memory:")).connect();
await c.run(`CREATE SCHEMA a_dbt_test__audit; CREATE TABLE a_dbt_test__audit.f(i INT); CREATE SCHEMA raw_x; CREATE TABLE raw_x.t(i INT)`);
const open: ViewerLimits = { revoked: new Set(), limited: false };
const closed: ViewerLimits = { revoked: new Set(["raw_x.t"]), limited: true };
const refused = (sql: string, l: ViewerLimits) => assert.rejects(checkViewerRead(c, sql, l), sql);
test("stored failures and view source are refused for every viewer, however they're reached", async () => {
  for (const l of [open, closed]) for (const sql of [
    "select * from a_dbt_test__audit.f", 'select * from "A_DBT_TEST__AUDIT"."f"', "with x as (select * from a_dbt_test__audit.f) select * from x", "select (select max(i) from a_dbt_test__audit.f)", "select 1; select * from a_dbt_test__audit.f",
    "select * from query('select * from a_dbt' || '_test__audit.f')", "select * from query_table('a_dbt_test__audit.f')", "summarize a_dbt_test__audit.f", "select sql from duckdb_views()", "select * from duckdb_views", "select sql from sqlite_master", "select view_definition from information_schema.views", "select definition from pg_catalog.pg_views",
  ]) await refused(sql, l);
});
test("a viewer with no limits keeps what worked", async () => {
  for (const sql of ["explain select 1", "select * from generate_series(1,2)", "select * from raw_x.t", "select * from information_schema.columns", "describe raw_x.t", "with views as (select 1) select * from views"]) await checkViewerRead(c, sql, open);
});
test("revoked tables", async () => {
  for (const sql of ["select * from raw_x.t", "select * from RAW_X.T", "with x as (select * from raw_x.t) select * from x", "explain select 1", "select * from read_csv('x')"]) await refused(sql, closed);
  for (const sql of ["with loose2 as (select 1) select * from loose2", "select * from information_schema.columns", "select * from range(2)"]) await checkViewerRead(c, sql, closed);
});
