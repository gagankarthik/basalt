import type { Config } from "./types.ts";

/** The sample company replaces these lists, so it's only offered while there's nothing of the workspace's own to lose. */
export const canLoadSample = (c: Pick<Config, "connections" | "pipelines" | "queries">) => [c.connections, c.pipelines, c.queries].every((list) => !list.length);
