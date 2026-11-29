import { api, HttpError } from "@/server/auth";
import { audit, getConfig, saveConfig } from "@/server/files";
import { applyDelta, configProblem, type ConfigDelta } from "@/lib/configCheck";
import { viewerConfig } from "@/lib/viewer";
import type { Config } from "@/lib/types";

export const GET = api("viewer", (_req, user) => (user.role === "viewer" ? viewerConfig(getConfig(), user) : getConfig()));

/** Rule changes are written to the sensitive audit trail by comparing old and new. */
export const PUT = api("editor", async (req, user) => {
  const body: Config & { delta?: ConfigDelta } = await req.json(), prev = getConfig();
  let next: Config = body;
  // Changes go on top of the latest save, read after the request arrives, with no waiting from here to the write
  if (body?.delta) { try { next = applyDelta(prev, body.delta); } catch { throw new HttpError(400, "This change wasn't saved because it isn't in the right form."); } }
  const problem = configProblem(next);
  if (problem) throw new HttpError(400, `This change wasn't saved because ${problem} isn't in the right form.`);
  for (const p of next.pipelines) {
    const old = prev.pipelines.find((x) => x.id === p.id);
    for (const s of p.streams) {
      const was = old?.streams.find((x) => x.name === s.name)?.rules ?? {};
      for (const [col, rule] of Object.entries(s.rules)) if (was[col] !== rule) audit(user.name, "Changed personal data rule", `${s.name}.${col}: ${was[col] ?? "none"} to ${rule}`, true);
    }
  }
  // connections are managed through /api/connections so credentials go through one audited path
  saveConfig({ ...next, connections: prev.connections });
});
