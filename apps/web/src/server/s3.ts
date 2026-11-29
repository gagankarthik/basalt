import "server-only";
import { assertHostedAllowed } from "@/lib/hosted";
import { lit } from "@/lib/sql";
import type { Connection } from "@/lib/types";
import { scratchDb } from "./engine";

/** A throwaway engine with network access for writing to a bucket. It's separate from the warehouse, which stays locked, and user SQL never reaches it. */
export async function openBucket(conn: Connection, secret = "") {
  await assertHostedAllowed(conn);
  const db = await scratchDb(), c = await db.connect();
  try {
    await c.run("INSTALL httpfs; LOAD httpfs;");
    // "chain" uses the identity of the machine Basalt runs on, such as an EC2 instance role
    if (conn.auth === "chain") await c.run("INSTALL aws; LOAD aws;");
    const opts = ["TYPE s3", ...(conn.auth === "chain" ? ["PROVIDER credential_chain", "CHAIN 'env;web_identity;instance;config'"] : [`KEY_ID ${lit(conn.user ?? "")}`, `SECRET ${lit(secret)}`])];
    if (conn.region) opts.push(`REGION ${lit(conn.region)}`);
    if (conn.host) {
      const u = new URL(/:\/\//.test(conn.host) ? conn.host : `https://${conn.host}`);
      opts.push(`ENDPOINT ${lit(u.host)}`, "URL_STYLE 'path'", `USE_SSL ${u.protocol === "https:"}`);
    }
    await c.run(`CREATE SECRET (${opts.join(", ")})`).catch((e: Error) => { throw conn.auth === "chain" ? new Error("Basalt found no AWS credentials on this server. Use an access key instead.") : e; });
  } catch (e) { c.closeSync(); db.closeSync(); throw e; }
  return { c, close: () => { c.closeSync(); db.closeSync(); } };
}

export const bucketUrl = (conn: Connection, rest = "") => `s3://${conn.database}/${[conn.prefix?.replace(/^\/+|\/+$/g, ""), rest].filter(Boolean).join("/")}`;

/** Lists the folder, which proves the bucket exists and the login works before anything is saved. */
export async function checkBucket(conn: Connection, secret = "") {
  const b = await openBucket(conn, secret);
  try { await b.c.run(`SELECT count(*) FROM glob(${lit(bucketUrl(conn, "*"))})`); return [`Reached ${bucketUrl(conn)}`]; } finally { b.close(); }
}
