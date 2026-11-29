"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import DataTable from "@/components/DataTable";
import { Icon } from "@/components/icons";
import { ErrorState, GoLink, LoadingTable, Empty, PageHead, StatusBadge, Tabs } from "@/components/ui";
import { call, took, when } from "@/lib/client";
import type { LogMessage, Run, StreamStat } from "@/lib/types";

type Msg = LogMessage & { n: number };
const rowCheck = (s: StreamStat) => (s.status !== "ok" ? "Failed" : s.sourceRows === s.copyRows ? "Match" : "Different");
const messageText = (m: LogMessage) => (m.type === "RECORD" ? `${m.records?.toLocaleString("en-US")} records` : m.type === "STATE" ? JSON.stringify(m.state) : m.type === "CATALOG" ? `${(m.catalog as { streams: unknown[] }).streams.length} streams discovered` : m.message ?? "");

function RunDetail({ run: item }: { run: Run }) {
  const tabs = ["Tables", "Log"];
  const [tab, setTab] = useState(tabs[0]);
  const [full, setFull] = useState<Run | null>(null), [failed, setFailed] = useState("");
  const load = () => { call<Run>(`/api/runs?id=${item.id}`).then((r) => { setFull(r); setFailed(""); }, (e) => setFailed(e.message)); };
  // The list refreshes every 10 seconds: a running run reloads with it, a finished one only once
  const version = item.status === "running" ? item : item.endedAt;
  useEffect(load, [item.id, version]);
  const run = full ?? item;
  const messages: Msg[] = (run.messages ?? []).map((m, n) => ({ ...m, n }));
  return (
    <>
      <PageHead title={run.name} help="Run history"><StatusBadge s={run.status} /></PageHead>
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      <div className="body">
        {run.summary && <p>{run.summary}</p>}
        {tab !== "Tables" && !full ? (failed ? <ErrorState title="This run's details couldn't load" retry={load}>{failed}</ErrorState> : <LoadingTable label="Loading run details" />) : <>
        {tab === "Tables" && <DataTable<StreamStat> id="run-tables" rows={run.streams ?? []} rowKey={(s) => s.name} selectable={false} exportable exportName="run-tables" searchPlaceholder="Search tables"
          filters={[{ id: "status", label: "Status", value: (s) => s.status }, { id: "check", label: "Row check", value: rowCheck }, { id: "held", label: "Held back", value: (s) => (s.heldBack.length ? "Yes" : "No") }]}
          columns={[
            { id: "table", header: "Table", width: 200, hideable: false, sortValue: (s) => s.name, searchValue: (s) => s.name, cell: (s) => s.name },
            { id: "status", header: "Status", width: 110, sortValue: (s) => s.status, cell: (s) => <StatusBadge s={s.status} /> },
            { id: "read", header: "Rows read", width: 110, align: "end", sortValue: (s) => s.read, cell: (s) => s.read.toLocaleString("en-US") },
            { id: "source", header: "Rows in source", width: 130, align: "end", sortValue: (s) => s.sourceRows ?? 0, cell: (s) => s.sourceRows?.toLocaleString("en-US") },
            { id: "copy", header: "Rows in copy", width: 120, align: "end", sortValue: (s) => s.copyRows ?? 0, cell: (s) => s.copyRows?.toLocaleString("en-US") },
            { id: "check", header: "Row check", width: 190, wrap: true, sortValue: rowCheck, cell: (s) => (s.status !== "ok" ? <span className="err small">{s.error}</span> : s.sourceRows === s.copyRows ? <span className="badge good"><Icon name="check" size={12} />Match</span> : <span className="badge warn"><Icon name="warn" size={12} />Off by {Math.abs((s.sourceRows ?? 0) - (s.copyRows ?? 0)).toLocaleString("en-US")}</span>) },
            { id: "held", header: "Held back", width: 200, sortValue: (s) => s.heldBack.join(", "), searchValue: (s) => s.heldBack.join(" "), cell: (s) => <span className="mono small">{s.heldBack.join(", ")}</span> },
          ]} />}
        {tab === "Log" && <><p className="muted small">Each sync checks the connection, discovers tables, reads rows and saves how far it got. Rows read are grouped by table.</p>
          <DataTable<Msg> id="run-messages" rows={messages} rowKey={(m) => String(m.n)} selectable={false} exportable exportName="run-messages" searchPlaceholder="Search messages" defaultPageSize={50}
            filters={[{ id: "type", label: "Type", value: (m) => m.type }, { id: "stream", label: "Table", value: (m) => m.stream }, { id: "level", label: "Level", value: (m) => m.level }]}
            columns={[
              { id: "time", header: "Time", width: 120, sortValue: (m) => m.n, exportValue: (m) => m.at, cell: (m) => <span className="num small">{new Date(m.at).toLocaleTimeString("en-US")}</span> },
                    { id: "stream", header: "Table", width: 180, sortValue: (m) => m.stream ?? "", searchValue: (m) => m.stream ?? "", cell: (m) => <span className="mono small">{m.stream}</span> },
              { id: "message", header: "Message", width: 520, wrap: true, sortValue: messageText, searchValue: messageText, exportValue: messageText, cell: (m) => <span className="small">{messageText(m)}</span> },
            ]} /></>}
        </>}
      </div>
    </>
  );
}

function Runs() {
  const pre = useSearchParams().get("r");
  const [runs, setRuns] = useState<Run[] | null>(null), [sel, setSel] = useState<string | null>(pre);
  const [failed, setFailed] = useState("");
  const fetchRuns = () => { call<Run[]>("/api/runs").then((r) => { setRuns(r); setFailed(""); }, (e) => setFailed(e.message)); };
  useEffect(() => { const t = fetchRuns; t(); const i = setInterval(t, 10000); return () => clearInterval(i); }, []);
  const run = runs?.find((r) => r.id === sel);
  if (run) return <><div className="toolbar"><GoLink back href="/runs" onClick={() => setSel(null)}>All runs</GoLink></div><RunDetail key={run.id} run={run} /></>;
  return <>
    <PageHead title="Run history" />
    <div className="body">{failed && runs === null ? <ErrorState title="Run history couldn't load" retry={fetchRuns}>{failed}</ErrorState> : runs === null ? <LoadingTable label="Loading runs" /> : !runs.length ? <Empty icon="history" title="No runs yet" editor action={<Link className="btn primary" href="/pipelines">Go to pipelines</Link>}>Runs appear here after a sync.</Empty> : <DataTable<Run> id="runs" rows={runs} rowKey={(r) => r.id} selectable={false} searchPlaceholder="Search runs" onRowClick={(r) => setSel(r.id)} initialSort={{ id: "started", dir: "desc" }}
      filters={[{ id: "status", label: "Status", value: (r) => STATUS[r.status] }, { id: "trigger", label: "Started by", value: (r) => (r.trigger === "schedule" ? "Schedule" : r.trigger === "setup" ? "Setup" : "Manual") }]}
      columns={[
        { id: "name", header: "Run", width: 280, hideable: false, sortValue: (r) => r.name, searchValue: (r) => r.name, cell: (r) => <b className="cell-strong">{r.name}</b> },
        { id: "status", header: "Status", width: 130, sortValue: (r) => r.status, cell: (r) => <StatusBadge s={r.status} /> },
        { id: "started", header: "Started", width: 170, sortValue: (r) => r.startedAt, cell: (r) => when(r.startedAt) },
        { id: "took", header: "Took", width: 90, align: "end", sortValue: (r) => (r.endedAt ? Date.parse(r.endedAt) - Date.parse(r.startedAt) : 0), cell: (r) => took(r.startedAt, r.endedAt) },
        { id: "summary", header: "Summary", width: 520, sortValue: (r) => r.summary ?? "", searchValue: (r) => r.summary ?? "", cell: (r) => <span className="small">{r.summary}</span> },
      ]} />}</div>
  </>;
}
const STATUS: Record<Run["status"], string> = { succeeded: "Succeeded", partial: "Partly failed", failed: "Failed", running: "Running" };
export default function Page() { return <Suspense><Runs /></Suspense>; }
