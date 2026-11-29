import assert from "node:assert/strict";
import test from "node:test";
import { s3Message } from "./s3Errors.ts";

test("each S3 refusal says what to fix", () => {
  const cases: [string, RegExp][] = [
    ["HTTP Error: 403 (Forbidden) AccessDenied", /refused access/],
    ["The AWS Access Key Id you provided does not exist: InvalidAccessKeyId", /refused these keys/],
    ["SignatureDoesNotMatch", /refused these keys/],
    ["NoSuchBucket", /bucket doesn't exist/],
    ["301 Moved PermanentRedirect", /different region/],
    ["ExpiredToken", /expired/],
    ["Could not resolve hostname", /couldn't reach/],
  ];
  for (const [raw, want] of cases) assert.match(s3Message(raw), want, raw);
});
test("raw details don't reach people", () => {
  assert.equal(s3Message("Something new\nsecret detail"), "Something new");
});
