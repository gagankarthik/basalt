import { test } from "node:test";
import assert from "node:assert/strict";
import { q, lit, toCsv } from "./sql.ts";
import { detectPii, maskExpr } from "./pii.ts";

test("identifiers and literals are escaped", () => {
  assert.equal(q('a"b'), '"a""b"');
  assert.equal(lit("o'brien"), "'o''brien'");
});
test("personal data detection", () => {
  assert.equal(detectPii("customer_email")?.rule, "hash");
  assert.equal(detectPii("plan"), null);
  assert.equal(detectPii("field_7", ["(212) 555-0142", "312-555-0199", "5125550173"])?.kind, "Phone number");
  assert.equal(detectPii("field_8", ["123-45-6789", "987-65-4321", "111-22-3333"])?.kind, "Government ID");
  assert.equal(detectPii("routing_number")?.kind, "Financial account");
  assert.equal(detectPii("order_count"), null);
  assert.equal(detectPii("cancelled_at"), null);
  assert.equal(detectPii("cell_phone")?.kind, "Phone number");
  assert.equal(maskExpr("x", "drop", "s"), null);
  assert.match(maskExpr("x", "hash", "s")!, /sha256/);
});
test("CSV", () => {
  assert.equal(toCsv({ columns: [{ name: "a", type: "", kind: "text" }], rows: [{ a: 'x,"y' }] }), 'a\n"x,""y"');
});
