import { api, HttpError } from "@/server/auth";
import { getRuns } from "@/server/files";
import { runAll, runPipeline } from "@/server/jobs";
import { isLimited } from "@/server/rls";
import { viewerRun } from "@/lib/viewer";
import type { Run } from "@/lib/types";

// The list is polled, so it leaves out the bulky parts; ?id= returns one run whole
export const GET = api("viewer", (req, user) => {
  const id = new URL(req.url).searchParams.get("id"), runs = getRuns(), limited = isLimited(user);
  const shown = (r: Run) => (user.role === "viewer" ? viewerRun(r, limited) : r);
  if (id == null) return runs.map((x) => { const { messages: _m, ...r } = shown(x); void _m; return r; });
  const run = runs.find((r) => r.id === id);
  if (!run) throw new HttpError(404, "This run no longer exists.");
  return shown(run);
});

export const POST = api("editor", async (req, user) => {
  const b = await req.json();
  if (b.kind === "sync") return runPipeline(String(b.id), "manual", user.name);
  if (b.kind === "all") return runAll(user.name);
  throw new HttpError(400, "Unknown run type.");
});
