# Basalt

**Zero-impact PostgreSQL analytics with automatic PII masking, on one server.**

Basalt copies your PostgreSQL database into a DuckDB warehouse on the same server, masks personal data before anything is stored, and keeps the copy fresh in seconds with logical replication. Your team gets fast SQL over every table without touching production, and without raw customer data reaching analysts.

It's built for 10 to 50 person companies on PostgreSQL (RDS, Aurora, Cloud SQL, Supabase or self-hosted) that would otherwise pay for an ETL tool, a cloud warehouse and a BI tool.

## Features

**Sync**
- Full and incremental sync from PostgreSQL, on a schedule, from a read replica with a read-only session
- Real-time sync through logical replication, with the Rust worker in `services/cdc-worker`
- TLS with the server certificate verified, including RDS, Aurora and Cloud SQL CAs
- Row-count checks on every sync, retries, and alerts for failures and stale data to Slack, Teams or email

**Protect**
- Personal data found by column name, sampled values and fields inside JSON, and held back until someone chooses a rule
- Mask, replace with a stable code, round dates to the month, or leave out, applied before storage on both full syncs and real-time changes

**Query**
- A SQL editor on DuckDB with saved queries, history, query plans and simple charts
- Roles, row rules per viewer, GRANT and REVOKE on tables, single sign-on, two-factor sign-in and an audit log

**Export**
- Download any table as CSV or Parquet, or write it to S3 now or on a schedule

## Repository layout

- `apps/web`: the Basalt application (Next.js and TypeScript).
  - `src/app`: pages and API routes.
  - `src/components`: shared UI.
  - `src/lib`: logic that runs anywhere, with its tests beside it.
  - `src/server`: server-only code: the warehouse, sync, real-time sync, exports and auth.
- `services/cdc-worker`: the real-time sync worker (Rust).
- `data`: your data, created at the repo root on first run. Set `BASALT_DATA` to keep it elsewhere.

Run commands from the repo root. `npm run dev`, `npm test` and `npm run lint` go to the app, and `npm run worker:test` to the worker.

## Install

You need Node 24.

```bash
npm install
npm run build
npm start
```

Open http://127.0.0.1:3000/login. The first visit creates your admin account and can load a sample company so there's data to explore.

To serve a team, put Basalt behind a reverse proxy with HTTPS. Back up the `data` folder, and keep it private because it holds your data and encryption key.

## Deploy

Basalt runs as one server. Every host has the same three requirements:

- **A persistent disk for the `data` folder.** Set `BASALT_DATA` to a folder on it. Use a block disk rather than a network file share, because the warehouse is a DuckDB file.
- **One instance only.** DuckDB allows one writer, so don't run replicas or autoscale. To grow, move to a larger machine.
- **TLS in front.** Basalt serves plain HTTP, so keep its port private and put a load balancer or reverse proxy with HTTPS in front.

Follow the install steps on the machine, or build the included `Dockerfile` and mount the disk at `/data`. Basalt downloads DuckDB extensions when first needed, so it needs outbound internet access. Snapshot the disk for backups.

**Managed PostgreSQL.** Paste your provider's CA certificate on the connection for RDS, Aurora and Cloud SQL. Supabase and Azure Database use public CAs, so they need none. For Cloud SQL by IP address, also choose to check the CA only, because its certificate doesn't name the IP.

**S3 exports from the machine.** An S3 bucket can use the instance's IAM role or EKS web identity instead of an access key, but not an ECS task role.

`/api/health` answers without sign-in, for a load balancer or monitor. It returns 503 if the warehouse, app database or disk can't be used.

## Hosting for customers

Set `BASALT_HOSTED=1` when Basalt runs on your servers for other companies, one container and disk per customer. It refuses what's only safe on someone's own server: signing in with the server's own cloud identity, and connections to internal addresses. Give customer containers no route to internal networks as well, because a hostname can change after it's checked.

## Real-time sync

Real-time sync needs a small worker alongside Basalt, and requires Rust to build.

1. On your PostgreSQL server, set `wal_level=logical` and create a login with the `REPLICATION` role.
2. In Basalt, open the pipeline and choose **Turn on real-time sync**. Copy the settings it shows.
3. Build the worker with `npm run worker:build`, then run `target/release/basalt-cdc` with those settings.
4. Run one full sync.

The worker requires TLS unless `SOURCE_URL` sets its own `sslmode`, so add `?sslmode=disable` for a local server without TLS. It checks every 200 ms (`POLL_MS`). Rebuild it after upgrading Basalt.

## Measured limits

One run on one Windows desktop, everything on the same machine, 13-column table of 1 to 2.3 million rows. DuckDB has one writing process, so writes batch and compete with syncs.

| PostgreSQL changes a second | Commit to queryable p50 / p99 | Read p50 / p99 |
| --- | --- | --- |
| 100 | 84 / 1,072 ms | 5 / 58 ms |
| 1,000 | 76 / 204 ms | 5 / 14 ms |
| 10,000 | 144 / 424 ms | 6 / 12 ms |
| 20,000 | 387 / 718 ms | 6 / 29 ms |
| 30,000 (falls behind) | 7,769 / 22,351 ms | 8 / 36 ms |

## Current limits

- PostgreSQL is the only source.
- Certificate checks were tested on a local server with test certificates, not yet on RDS, Aurora, Cloud SQL or Supabase.
- S3 exports were tested against an emulator, not yet a real AWS account. The Dockerfile hasn't been built or run on a real host yet.
- The real-time worker uses the machine's own trusted certificates, so a private CA must be installed there.
- Basalt runs on one server and doesn't spread work across machines. SQL queries stop after 60 seconds for viewers and 5 minutes for others, which `BASALT_QUERY_SECONDS` changes.
- Email needs your own mail server, set in Settings.
- Connections made before v1 to MySQL, files, Airbyte or cloud sources stay in the config but no longer sync. Remove them on the Connections page.
