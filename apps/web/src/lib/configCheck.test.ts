import assert from "node:assert/strict";
import test from "node:test";
import { applyDelta, configDelta, configProblem, emptyDelta } from "./configCheck.ts";

const good = () => ({ settings: {}, pipelines: [{ id: "p", name: "P", streams: [{ name: "s", rules: {} }] }], queries: [{ id: "q", name: "Q" }] });

const d = (id: string, name = id) => ({ id, name });
const p = (id: string, name = id) => ({ id, name, streams: [] });
const cfg = (over = {}) => ({ settings: { a: 1, b: 2 }, pipelines: [p("p1"), p("p2")], queries: [d("x"), d("y")], connections: [d("c")], ...over });

test("two people's changes both survive, whoever saves last", () => {
  const opened = cfg();
  // Both opened the same copy. One renames x and adds z, the other renames y and deletes p1
  const one = configDelta(opened, cfg({ queries: [d("x", "X2"), d("y"), d("z")] }));
  const two = configDelta(opened, cfg({ queries: [d("x"), d("y", "Y2")], pipelines: [p("p2")] }));
  const saved = applyDelta(applyDelta(opened, one), two);
  assert.deepEqual(saved.queries, [d("x", "X2"), d("y", "Y2"), d("z")]);
  assert.deepEqual(saved.pipelines, [p("p2")]);
});
test("a stale tab can't undo what it never touched", () => {
  const stale = cfg(), latest = cfg({ pipelines: [p("new")], settings: { a: 9, b: 2 } });
  const saved = applyDelta(latest, configDelta(stale, cfg({ settings: { a: 1, b: 5 }, queries: [d("k")] })));
  assert.deepEqual(saved.pipelines, [p("new")]);
  assert.deepEqual(saved.settings, { a: 9, b: 5 }, "each setting merges on its own");
  assert.deepEqual(saved.queries, [d("k")]);
});
test("no change means an empty delta, order is kept, and connections can't change here", () => {
  assert.ok(emptyDelta(configDelta(cfg(), cfg())));
  const moved = configDelta(cfg(), cfg({ queries: [d("y"), d("x")] }));
  assert.deepEqual(applyDelta(cfg({ queries: [d("x"), d("n"), d("y")] }), moved).queries.map((x) => x.id), ["y", "x", "n"]);
  const smuggled = configDelta(cfg(), cfg({ connections: [] }));
  assert.ok(emptyDelta(smuggled));
  assert.throws(() => applyDelta(cfg(), { lists: { connections: { upsert: [], remove: ["c"] } }, objects: {} }));
  assert.throws(() => applyDelta(cfg(), { lists: { queries: {} }, objects: {} } as never));
  assert.equal(configProblem(applyDelta(cfg(), { lists: { queries: { upsert: [null], remove: [] } }, objects: {} } as never)), "queries");
  const unset = configDelta(cfg(), cfg({ settings: { a: 1 } }));
  assert.deepEqual(applyDelta(cfg(), unset).settings, { a: 1 });
});

test("a sound config passes, and settings the app adds later still save", () => {
  assert.equal(configProblem(good()), null);
  assert.equal(configProblem({ ...good(), somethingNew: 1 }), null);
});

test("anything that would break a page is named", () => {
  for (const [what, c] of Object.entries({
    "the configuration": [null, [], "x"],
    settings: [{ ...good(), settings: undefined }, { ...good(), settings: [] }],
    queries: [{ ...good(), queries: "x" }, { ...good(), queries: [{ name: "no id" }] }, { ...good(), queries: [{ id: "", name: "x" }] }],
    pipelines: [{ ...good(), pipelines: undefined }, { ...good(), pipelines: [{ id: "p", name: "P" }] }, { ...good(), pipelines: [{ id: "p", name: "P", streams: [{ name: "s" }] }] }],
  })) for (const x of c) assert.equal(configProblem(x), what);
});
