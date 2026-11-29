import type { Config, Run } from "./types.ts";

export const RUN_HIDDEN = "This run failed. An editor or admin can open it to see why.";

/** What a viewer's browser receives. Viewers can't save config, so nothing here can overwrite the real definitions. */
export function viewerConfig(c: Config, who: { name: string }): Config {
  return {
    ...c,
    // Addresses, logins and certificates stay with editors
    connections: c.connections.map((x) => ({ id: x.id, name: x.name, type: x.type, slug: x.slug, createdAt: x.createdAt })),
    queries: c.queries.filter((q) => q.owner === who.name),
  };
}

/**
 * Error text and logs can quote row values, including columns held back from the warehouse, so no viewer gets them.
 * Someone limited to certain rows also doesn't get counts, which describe rows outside their limit.
 */
export function viewerRun(r: Run, limited: boolean): Run {
  const { messages, ...rest } = r;
  if (limited) return { ...rest, summary: undefined, streams: r.streams?.map((s) => ({ name: s.name, status: s.status, read: 0, written: 0, heldBack: [] })) };
  return {
    ...rest,
    summary: r.status === "failed" ? RUN_HIDDEN : r.summary,
    streams: r.streams?.map((s) => (s.error ? { ...s, error: RUN_HIDDEN } : s)),
    messages: messages?.filter((m) => m.type === "RECORD" || m.type === "CATALOG" || (m.type === "TRACE" && m.level !== "ERROR")),
  };
}
