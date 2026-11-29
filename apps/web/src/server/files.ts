import "server-only";
import fs from "node:fs";
import crypto from "node:crypto";
import { appDb } from "./appdb";
import { DATA_DIR, dataPath } from "./engine";
import { defaultConfig } from "./seed";
import type { AuditEntry, Config, Member, RlsRule, Role, Run, SalesRequest } from "@/lib/types";

/** A named piece of app state, stored in app.sqlite. Each read is a fresh copy, so callers can change it before saving. */
export const readJson = <T>(name: string, fallback: T): T => appDb().getDoc(name, fallback);
/** Saved in one transaction, so a crash keeps either the old value or the new one. */
export const writeJson = (name: string, value: unknown) => appDb().setDoc(name, value);

export const getConfig = () => readJson<Config>("config.json", defaultConfig());
export const saveConfig = (c: Config) => writeJson("config.json", c);

export const getRuns = () => appDb().getRuns<Run>();
export const saveRun = (run: Run) => appDb().saveRun(run);
/** Changes a run without moving it to the front of the list. */
export const patchRun = (run: Run) => appDb().patchRun(run);
export const getStreamState = () => readJson<Record<string, Record<string, string>>>("stream-state.json", {});
export const saveStreamState = (s: Record<string, Record<string, string>>) => writeJson("stream-state.json", s);

export const AUDIT_ARCHIVE = "audit-archive.jsonl";
export const getAudit = () => appDb().getAudit<AuditEntry>();
export function audit(actor: string, action: string, detail = "", sensitive = false) {
  const db = appDb();
  db.tx(() => {
    const { overflow, upTo } = db.addAudit<AuditEntry>({ id: crypto.randomUUID(), at: new Date().toISOString(), actor, action, detail, sensitive }, 5000);
    // Archived before the old entries are dropped, so a crash between the two can only repeat an entry, never lose one
    if (overflow.length) fs.appendFileSync(dataPath(AUDIT_ARCHIVE), overflow.map((a) => JSON.stringify(a)).join("\n") + "\n", { mode: 0o600 });
    db.dropAudit(upTo);
  });
}

export const getSalesRequests = () => readJson<SalesRequest[]>("sales-requests.json", []);
export const saveSalesRequest = (r: SalesRequest) => writeJson("sales-requests.json", [r, ...getSalesRequests()].slice(0, 5000));

/* ---- users ---- */
export type StoredUser = Member & { salt: string; hash: string; sessions?: number; ssoId?: string; mfa?: { lastStep: number; recovery: string[]; enabledAt: string } };
export type Revoked = { userId: string; table: string };
export const getRevoked = () => readJson<Revoked[]>("revoked.json", []);
export const saveRevoked = (r: Revoked[]) => writeJson("revoked.json", r);
export const getRls = () => readJson<RlsRule[]>("rls.json", []);
export const saveRls = (r: RlsRule[]) => writeJson("rls.json", r);
export const getUsers = () => readJson<StoredUser[]>("users.json", []);
export const saveUsers = (u: StoredUser[]) => writeJson("users.json", u);
export const publicUser = (u: StoredUser): Member => ({ id: u.id, email: u.email, name: u.name, role: u.role, createdAt: u.createdAt, ...(u.mfa ? { mfaOn: true, mfaCodesLeft: u.mfa.recovery.length } : {}) });
export function hashPassword(pw: string, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, hash: crypto.scryptSync(pw, salt, 64).toString("hex") };
}
export function checkPassword(u: StoredUser, pw: string) {
  return crypto.timingSafeEqual(Buffer.from(hashPassword(pw, u.salt).hash, "hex"), Buffer.from(u.hash, "hex"));
}
export function createUser(email: string, name: string, role: Role, password: string) {
  const u: StoredUser = { id: crypto.randomUUID(), email: email.toLowerCase(), name, role, createdAt: new Date().toISOString(), ...hashPassword(password) };
  saveUsers([...getUsers(), u]);
  return u;
}

/* ---- keys and secrets: connection passwords are encrypted at rest and never sent back to the browser ---- */
export function appKey(): Buffer {
  const p = dataPath(".key");
  try { return Buffer.from(fs.readFileSync(p, "utf8"), "hex"); } catch {
    const k = crypto.randomBytes(32);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(p, k.toString("hex"), { mode: 0o600 });
    return k;
  }
}
export const maskSalt = () => crypto.createHmac("sha256", appKey()).update("mask-salt").digest("hex");
const seal = (secret: string) => {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", appKey(), iv);
  const data = Buffer.concat([c.update(secret, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("hex")).join(".");
};
const unseal = (v: string) => {
  const [iv, tag, data] = v.split(".").map((h) => Buffer.from(h, "hex"));
  const d = crypto.createDecipheriv("aes-256-gcm", appKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
};
/** A cursor with a personal data rule is an original value, so it's encrypted in the saved progress like a password. */
export const sealCursor = (v: string) => `sealed:${seal(v)}`;
export const openCursor = (v?: string) => (v?.startsWith("sealed:") ? unseal(v.slice(7)) : v);
export function saveSecret(id: string, secret: string) {
  writeJson("secrets.json", { ...readJson<Record<string, string>>("secrets.json", {}), [id]: seal(secret) });
}
export function getSecret(id: string): string | undefined {
  const v = readJson<Record<string, string>>("secrets.json", {})[id];
  return v ? unseal(v) : undefined;
}
export function deleteSecret(id: string) {
  const all = readJson<Record<string, string>>("secrets.json", {});
  delete all[id];
  writeJson("secrets.json", all);
}
