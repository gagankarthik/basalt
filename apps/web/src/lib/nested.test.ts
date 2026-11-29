import assert from "node:assert/strict";
import nodeModule, { createRequire } from "node:module";
import test from "node:test";
import { asTextSql, cellText, fromTextSql, isNestedType, pgArrayJson, prettyNested } from "./nested.ts";
import { detectPii, findInNested, maskExpr, piiLabel, scanStructured } from "./pii.ts";

const { DuckDBInstance } = createRequire(import.meta.url)("@duckdb/node-api");
type Row = Record<string, unknown>;
const withDb = async <T,>(fn: (run: (sql: string) => Promise<Row[]>) => Promise<T>) => {
  const db = await DuckDBInstance.create(":memory:"), c = await db.connect();
  try { return await fn(async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJson() as Row[]); } finally { c.closeSync(); db.closeSync(); }
};

/* ---- personal data in nested values ---- */
test("a nested email is found by key, at any depth, in any array", () => {
  assert.deepEqual(findInNested("doc", '{"a":{"b":[{"c":1},{"email":null}]}}'), { kind: "Email address", rule: "drop", path: "doc.a.b[].email" });
  assert.equal(findInNested("doc", '{"billingFirstName":"Ann"}')?.kind, "Person name");
  assert.equal(findInNested("customer", '{"name":"Ann"}')?.path, "customer.name");
  assert.equal(findInNested("doc", '{"ns:ssn":"x"}')?.kind, "Government ID");
});
test("a nested email is found by value, whatever the key is called", () => {
  assert.deepEqual(findInNested("doc", '{"x":{"y":["z","a.b@c.io"]}}'), { kind: "Email address", rule: "drop", path: "doc.x.y[]" });
  assert.equal(findInNested("doc", '{"note":"reach me at a.b@c.io today"}')?.kind, "Email address");
  assert.equal(findInNested("doc", '{"x":"123-45-6789"}')?.kind, "Government ID");
  assert.equal(findInNested("doc", '{"x":"4111 1111 1111 1111"}')?.kind, "Financial account");
  assert.equal(findInNested("doc", '{"x":"(212) 555-0142"}')?.kind, "Phone number");
  assert.equal(findInNested("doc", '{"x":2125550142}')?.kind, "Phone number");
  assert.equal(findInNested("doc", '{"payload":"{\\"email\\":\\"hidden\\"}"}')?.path, "doc.payload.email", "JSON inside a JSON string");
});
test("text that isn't JSON is still read: DuckDB prints, XML, hstore, array literals", () => {
  assert.equal(findInNested("c", "{'email': NULL, 'n': 1}")?.kind, "Email address");
  assert.equal(findInNested("c", "<a><b>x@y.co</b></a>")?.kind, "Email address");
  assert.equal(findInNested("c", "<a><ns:email>hidden</ns:email></a>")?.kind, "Email address");
  assert.equal(findInNested("c", '"phone"=>"x"')?.kind, "Phone number");
  assert.equal(findInNested("c", "{x@y.co,z}")?.kind, "Email address");
});
test("clean nested data passes, and what can't be finished counts as found", () => {
  assert.equal(findInNested("doc", '{"sku":"A-1","qty":3,"tags":["x","y"],"ok":true,"id":1712345678,"z":null}'), null);
  assert.equal(findInNested("doc", "[1, 2, 3]"), null);
  const deep = "[".repeat(5000) + "]".repeat(5000);
  assert.equal(findInNested("doc", deep)?.kind, "Nested too deeply to check");
});
test("detectPii looks inside samples, and one nested match is enough", () => {
  const f = detectPii("doc", ['{"a":1}', null, '{"contact":{"home":"a@b.co"}}']);
  assert.deepEqual(f, { kind: "Email address", rule: "drop", path: "doc.contact.home" });
  assert.equal(piiLabel(f), "Email address in doc.contact.home");
  assert.equal(detectPii("doc", ['{"a":1}', '{"b":[2]}']), null);
  assert.equal(detectPii("field_7", ["(212) 555-0142", "312-555-0199", "5125550173"])?.rule, "mask", "plain values keep their old rule");
  assert.equal(detectPii("contact", ["call (212) 555-0142"]), null, "plain text isn't nested");
  assert.equal(scanStructured("x", "plain a@b.co"), null);
});
test("every rule hides a nested email in real DuckDB", () => withDb(async (run) => {
  await run(`CREATE TABLE t AS SELECT {'email': 'a@b.co', 'n': 1} AS "c"`);
  for (const rule of ["hash", "mask", "month"] as const) {
    // A rule that can't apply to this type fails the sync, which also keeps the value out
    const rows = await run(`SELECT ${maskExpr("c", rule, "salt")} FROM t`).catch(() => []);
    assert.doesNotMatch(JSON.stringify(rows), /a@b\.co/, rule);
  }
  assert.equal(maskExpr("c", "drop", "salt"), null);
}));

/* ---- staying typed through text ---- */
test("nested types survive the trip through text exactly", () => withDb(async (run) => {
  await run(`CREATE TABLE s AS SELECT {'first name': 'it''s, "x"', 'n': [1, 2], 'big': 9007199254740993} AS st, [{'k': 1}, {'k': 2}] AS ls, map {'x': 1} AS m, map {1: 'a'} AS mi, '{"a":[1,{"b":null}],"s":"x"}'::JSON AS j, ['a,b', 'c d', NULL] AS strs, [[1], [2, 3]] AS deep, CAST(NULL AS INTEGER[]) AS none`);
  const cols = await run(`SELECT column_name n, data_type t FROM information_schema.columns WHERE table_name = 's' ORDER BY ordinal_position`);
  assert.ok(cols.every((c) => isNestedType(String(c.t))), JSON.stringify(cols));
  const text = cols.map((c) => asTextSql(String(c.n), String(c.t))).join(", ");
  await run(`CREATE TABLE l AS SELECT ${text} FROM s`);
  const back = cols.map((c) => `${fromTextSql(String(c.n), String(c.t))} AS ${c.n}`).join(", ");
  await run(`CREATE TABLE b AS SELECT ${back} FROM l`);
  assert.deepEqual(await run(`SELECT data_type t FROM information_schema.columns WHERE table_name = 'b' ORDER BY ordinal_position`), cols.map((c) => ({ t: c.t })));
  assert.deepEqual(await run("SELECT * FROM b"), await run("SELECT * FROM s"));
}));
test("a value that doesn't fit is empty, not an error", () => withDb(async (run) => {
  await run(`CREATE TABLE l AS SELECT 'nope' AS a, '[1,"x"]' AS b`);
  assert.deepEqual(await run(`SELECT ${fromTextSql("a", "JSON")} a, ${fromTextSql("b", "INTEGER[]")} b FROM l`), [{ a: null, b: [1, null] }]);
}));
test("PostgreSQL array literals", () => withDb(async (run) => {
  assert.equal(pgArrayJson("{1,2}"), '["1","2"]');
  assert.equal(pgArrayJson(`{a,"b,c","d\\"e",NULL}`), '["a","b,c","d\\"e",null]');
  assert.equal(pgArrayJson("{{1,2},{3,4}}"), '[["1","2"],["3","4"]]');
  assert.equal(pgArrayJson("{}"), "[]");
  assert.equal(pgArrayJson("[1,2]"), null);
  assert.equal(pgArrayJson("{1,2"), null);
  assert.deepEqual(await run(`SELECT TRY_CAST('["1","2"]' AS INTEGER[]) a, TRY_CAST('[["1"],["2"]]' AS INTEGER[][]) b`), [{ a: [1, 2], b: [[1], [2]] }]);
}));

/* ---- viewing ---- */
test("cells never read [object Object]", () => {
  assert.equal(cellText({ a: [1] }), '{"a":[1]}');
  assert.equal(cellText(null), "");
  assert.equal(cellText(5), "5");
  assert.equal(prettyNested({ a: 1 }), '{\n  "a": 1\n}');
  assert.equal(prettyNested('[1,2]'), "[\n  1,\n  2\n]");
  assert.equal(prettyNested("[not json"), null);
  assert.equal(prettyNested("plain"), null);
  assert.equal(prettyNested(5), null);
});

/* ---- row security: the real code, with its server-only imports stubbed ---- */
test("JSON functions work for a restricted viewer, and row rules still hold", async () => {
  const stub = (src: string) => ({ url: `data:text/javascript,${encodeURIComponent(src)}`, shortCircuit: true });
  type Next = (s: string, c: { parentURL?: string }) => unknown;
  const hooks = (nodeModule as unknown as { registerHooks(h: { resolve(s: string, c: { parentURL?: string }, n: Next): unknown }): { deregister(): void } }).registerHooks({ resolve(spec, ctx, next) {
    if (spec === "server-only") return stub("");
    if (spec === "./auth") return stub("export class HttpError extends Error { constructor(s, m) { super(m); this.status = s; } }");
    if (spec === "./files") return stub("export const getRevoked = () => []; export const getRls = () => []; export const getConfig = () => ({ models: [] });");
    if (spec.startsWith("@/lib/")) return next(new URL(`../lib/${spec.slice(6)}.ts`, ctx.parentURL).href, ctx);
    return next(spec, ctx);
  } });
  const { applyRowSecurity } = await import("../server/rls.ts");
  hooks.deregister();
  const db = await DuckDBInstance.create(":memory:"), c = await db.connect();
  const all = async (sql: string) => (await c.runAndReadAll(sql)).getRowObjectsJson() as Row[];
  await c.run(`CREATE SCHEMA a; CREATE TABLE a.t AS SELECT * FROM (VALUES ('TX', '{"k":"tx","l":[1,2]}'::JSON, {'p': 1}, [1, 2]), ('NY', '{"k":"ny","l":[3]}'::JSON, {'p': 2}, [3])) v(state, doc, st, ls)`);
  const as = async (sql: string) => all(await applyRowSecurity(c as never, sql, [{ userId: "u", column: "state", values: ["TX"] }] as never));
  assert.deepEqual(await as(`SELECT doc->>'$.k' k, st.p p, ls[1] one FROM a.t`), [{ k: "tx", p: 1, one: 1 }]);
  assert.deepEqual(await as(`SELECT json_extract_string(doc, '$.l[1]') x FROM a.t`), [{ x: "2" }]);
  assert.deepEqual(await as(`SELECT e.key FROM a.t x, json_each(x.doc) e ORDER BY 1`), [{ key: "k" }, { key: "l" }]);
  assert.deepEqual(await as(`SELECT unnest(ls) v FROM a.t ORDER BY 1`), [{ v: 1 }, { v: 2 }]);
  assert.deepEqual(await as(`SELECT e.value FROM json_each((SELECT doc FROM a.t WHERE state = 'NY')) e`), [], "a subquery in the argument is filtered too");
  await assert.rejects(as(`SELECT * FROM json_execute_serialized_sql('x')`), /doesn't allow this function/);
  await assert.rejects(as(`SELECT * FROM read_json('x.json')`), /doesn't allow this function/);
  c.closeSync(); db.closeSync();
});
