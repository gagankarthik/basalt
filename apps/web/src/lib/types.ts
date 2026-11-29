export type Role = "admin" | "editor" | "viewer";
export type Rule = "keep" | "mask" | "hash" | "month" | "drop";
export type SyncMode = "full_refresh" | "incremental_append" | "incremental_dedupe";
/** "sample" is the demo company loaded on first run, every real source is PostgreSQL, and S3 is only ever written to by exports. */
export type ConnectorType = "sample" | "postgres" | "s3";

export type Column = { name: string; type: string };
export type Kind = "number" | "date" | "bool" | "text" | "json";
export type Result = { columns: (Column & { kind: Kind })[]; rows: Record<string, unknown>[]; ms: number; truncated: boolean; cached?: boolean };

export type Connection = {
  id: string; name: string; type: ConnectorType; slug: string;
  host?: string; port?: number; database?: string; user?: string; ssl?: boolean; createdAt: string;
  /** PEM certificates for a PostgreSQL server signed by a private CA. caOnly skips the host name check, for servers whose certificate doesn't name the host. */
  ca?: string; caOnly?: boolean;
  /** S3: the bucket is in database, the access key ID in user and host is an optional S3-compatible endpoint. "chain" signs in as the machine Basalt runs on. */
  prefix?: string; region?: string; auth?: "chain";
};
export type StreamInfo = { name: string; columns: Column[]; primaryKey?: string; rowCount?: number; cursor?: string };
export type StreamCfg = { name: string; enabled: boolean; mode: SyncMode; cursor?: string; primaryKey?: string; rules: Record<string, Rule>; maxRows?: number };
export type Pipeline = {
  trackDeletes?: boolean;
  id: string; name: string; connectionId: string; schedule: number; // minutes, 0 = manual
  paused: boolean; retries?: number; staleHours?: number; streams: StreamCfg[];
};
export type StreamStat = { deleted?: number; name: string; status: "ok" | "failed" | "skipped"; read: number; written: number; sourceRows?: number; copyRows?: number; heldBack: string[]; error?: string };
export type LogMessage = { type: "LOG" | "CATALOG" | "RECORD" | "STATE" | "TRACE"; at: string; stream?: string; level?: "INFO" | "WARN" | "ERROR"; message?: string; records?: number; state?: unknown; catalog?: unknown };
export type Run = {
  id: string; kind: "sync"; refId: string; name: string; status: "running" | "succeeded" | "partial" | "failed";
  startedAt: string; endedAt?: string; trigger: "manual" | "schedule" | "setup"; actor: string;
  streams?: StreamStat[]; messages?: LogMessage[]; summary?: string;
};

export type Sort = { column: string; dir: "asc" | "desc" };

export type SavedQuery = { id: string; name: string; sql: string; owner: string; updatedAt: string };
export type Settings = { workspace: string; accent: string; theme: "light" | "dark" | "system"; density: "compact" | "regular"; currency: string; locale: string; timezone: string };
export type Config = { connections: Connection[]; pipelines: Pipeline[]; queries: SavedQuery[]; settings: Settings };
export type AuditEntry = { id: string; at: string; actor: string; action: string; detail: string; sensitive: boolean };
export type RlsRule = { id: string; userId: string; column: string; values: string[] };
export type SalesRequest = { id: string; at: string; name: string; email: string; company: string; teamSize: string; sources: string; message: string };
export type Member = { id: string; email: string; name: string; role: Role; createdAt: string; mfaOn?: boolean; mfaCodesLeft?: number };
