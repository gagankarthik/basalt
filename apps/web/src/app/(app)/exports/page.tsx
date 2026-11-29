"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { Btn, Empty, Field, PageHead, SectionHead, Sel, Spinner, toast } from "@/components/ui";
import { call, download, useApp, useTables, when } from "@/lib/client";

type Scheduled = { id: string; table: string; format: string; connectionId: string; path?: string; every: number; lastAt?: string; lastError?: string };
const FORMATS: [string, string][] = [["parquet", "Parquet"], ["csv", "CSV"]];
const EVERY: [string, string][] = [["0", "Once, now"], ["60", "Every hour"], ["360", "Every 6 hours"], ["1440", "Every day"]];

/** Masked tables leave the warehouse only from here, as a download or into an S3 bucket. */
export default function Exports() {
  const config = useApp((s) => s.config)!, can = useApp((s) => s.can), tables = useTables();
  const buckets = config.connections.filter((c) => c.type === "s3");
  const [table, setTable] = useState(""), [format, setFormat] = useState("parquet"), [to, setTo] = useState(""), [path, setPath] = useState(""), [every, setEvery] = useState("0");
  const [busy, setBusy] = useState(false), [list, setList] = useState<Scheduled[]>([]);
  const load = () => call<{ scheduled: Scheduled[] }>("/api/exports").then((r) => setList(r.scheduled)).catch(() => {});
  useEffect(() => { void load(); }, []);
  const chosen = table || tables?.[0]?.full || "", bucket = to || buckets[0]?.id || "";

  // A download streams a file, so it can't go through call(), which reads JSON
  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/exports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ table: chosen, format }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `The server returned an error (${res.status}).`);
      download(`${chosen.split(".").pop()}.${format}`, await res.blob(), res.headers.get("content-type") ?? undefined);
    } catch (e) { toast((e as Error).message, true); }
    setBusy(false);
  };
  const send = async () => {
    setBusy(true);
    try { const r = await call<{ written: string }>("/api/exports", { json: { table: chosen, format, connectionId: bucket, path: path || undefined, every: Number(every) } }); toast(`Written to ${r.written}`); void load(); } catch (e) { toast((e as Error).message, true); }
    setBusy(false);
  };
  const stop = async (x: Scheduled) => { await call("/api/exports", { method: "PUT", json: { action: "delete", id: x.id } }).catch((e) => toast((e as Error).message, true)); void load(); };

  if (!can("editor")) return <><PageHead title="Exports" /><div className="body"><Empty icon="upload" title="Only editors and admins can export">Ask an editor for a copy of the table you need.</Empty></div></>;
  return (
    <>
      <PageHead title="Exports" />
      <div className="body">
        {!tables?.length ? <Empty icon="upload" title="Nothing to export yet" action={<Link className="btn primary" href="/pipelines">Go to pipelines</Link>}>Sync a pipeline first. Exports only ever contain masked data.</Empty> : <section style={{ display: "grid", gap: 12, maxWidth: 640 }}>
          <div className="form-row">
            <Field label="Table"><Sel options={tables.map((t) => t.full)} value={chosen} onChange={setTable} /></Field>
            <Field label="Format"><Sel options={FORMATS} value={format} onChange={setFormat} /></Field>
          </div>
          <div><Btn icon="download" disabled={busy || !chosen} onClick={save}>{busy ? <><Spinner />Exporting</> : "Download"}</Btn></div>
          <SectionHead title="Send to S3" desc="Write a snapshot now, or on a schedule. Each run replaces the file." />
          {!buckets.length ? <p className="muted small">{can("admin") ? <>Add a bucket on the <Link className="link" href="/connections">Connections</Link> page first.</> : "An admin can add a bucket to export to."}</p> : <>
            <div className="form-row">
              <Field label="Bucket"><Sel options={buckets.map((b) => [b.id, b.name] as [string, string])} value={bucket} onChange={setTo} /></Field>
              <Field label="Path" hint="Inside the bucket's folder"><input className="input" value={path} onChange={(e) => setPath(e.target.value)} placeholder={`exports/${chosen.split(".").pop()}.${format}`} /></Field>
            </div>
            <Field label="How often"><Sel options={EVERY} value={every} onChange={setEvery} /></Field>
            <div><Btn variant="primary" icon="upload" disabled={busy || !chosen} onClick={send}>{every === "0" ? "Send now" : "Send now and schedule"}</Btn></div>
          </>}
        </section>}
        <section>
          <SectionHead title="Scheduled exports" />
          {!list.length ? <p className="muted small">None yet.</p> : <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Table</th><th>Sent to</th><th>Schedule</th><th>Last run</th><th /></tr></thead><tbody>
            {list.map((x) => <tr key={x.id}><td className="mono small">{x.table}</td><td>{config.connections.find((c) => c.id === x.connectionId)?.name ?? "Connection removed"}</td><td>{EVERY.find(([v]) => Number(v) === x.every)?.[1] ?? `Every ${x.every} minutes`}</td><td>{x.lastError ? <span className="badge bad" title={x.lastError}><Icon name="warn" size={12} />Failed</span> : x.lastAt ? when(x.lastAt) : "Not yet"}</td><td className="r"><Btn variant="ghost" icon="trash" aria-label={`Stop exporting ${x.table}`} onClick={() => stop(x)} /></td></tr>)}
          </tbody></table></div>}
        </section>
      </div>
    </>
  );
}
