import dns from "node:dns/promises";
import net from "node:net";
import { isInternal } from "./webhook.ts";
import type { Connection } from "./types.ts";

/** Set when Basalt runs on our servers for customers, rather than on a customer's own machine. Things that are fine on your own server aren't fine on ours. */
export const isHosted = (env: Record<string, string | undefined> = process.env) => env.BASALT_HOSTED === "1";

const NOT_HOSTED = "isn't available on hosted workspaces";
/** The host name a connection will reach. The sample company is on this server. */
export function connectionHosts(conn: Pick<Connection, "type" | "host">): string[] {
  if (conn.type === "sample") return [];
  return [conn.host ?? ""].map((h) => h.trim()).filter(Boolean).map((h) => { try { return new URL(/:\/\//.test(h) ? h : `https://${h}`).hostname.replace(/^\[|\]$/g, ""); } catch { return h; } });
}

/**
 * What stops a connection on a hosted workspace. On our servers, "this server's identity" would hand a customer our cloud account, and an internal address would let them reach our network.
 * shortcut: a name is checked when the connection opens, so one that later changes to an internal address could slip through; add a network rule blocking internal ranges from customer containers when hosting starts.
 */
export async function hostedProblem(conn: Pick<Connection, "type" | "host" | "auth">, resolve: (h: string) => Promise<{ address: string }[]> = (h) => dns.lookup(h, { all: true })): Promise<string | null> {
  if (conn.auth === "chain") return `Signing in with this server's own identity ${NOT_HOSTED}. Use an access key.`;
  for (const h of connectionHosts(conn)) {
    const list = net.isIP(h) ? [{ address: h }] : await resolve(h).catch(() => []);
    if (list.some((a) => isInternal(a.address))) return "This address points to an internal network, which a hosted workspace can't reach.";
  }
  return null;
}
export async function assertHostedAllowed(conn: Pick<Connection, "type" | "host" | "auth">) {
  if (!isHosted()) return;
  const why = await hostedProblem(conn);
  if (why) throw new Error(why);
}

