import "server-only";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { backUpMigrated, createAppStore, migrateJsonFiles, type AppStore } from "@/lib/appStore";
import { DATA_DIR, dataPath } from "./engine";

export const APP_DB = "app.sqlite";

// On globalThis because API routes are bundled separately, and all of them must share one connection
const g = globalThis as unknown as { __basaltAppDb?: AppStore };

/** Settings, people, runs and the audit log. Opened on first use; JSON files from before are imported then. */
export function appDb(): AppStore {
  if (g.__basaltAppDb) return g.__basaltAppDb;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const file = dataPath(APP_DB);
  // Private like the key file, since it holds sealed secrets and everyone's password hashes
  if (!fs.existsSync(file)) fs.closeSync(fs.openSync(file, "a", 0o600));
  const store = createAppStore(new DatabaseSync(file));
  const moved = migrateJsonFiles(store, DATA_DIR);
  if (moved.length) { backUpMigrated(DATA_DIR, moved); console.log(`Basalt moved ${moved.length} JSON file${moved.length === 1 ? "" : "s"} into ${APP_DB}. The originals are in pre-sqlite-backup in the data folder.`); }
  return (g.__basaltAppDb = store);
}
