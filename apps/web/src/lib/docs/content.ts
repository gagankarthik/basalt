/* Every public docs page. Write what someone does in the interface, checked against the code. Inline code is «like this», code blocks use ~~~. See markdown.ts. */

export type Topic = { slug: string; group: string; title: string; description: string; body: string };

export const TOPICS: Topic[] = [
  { slug: "get-started", group: "Get started", title: "Get started", description: "Sign in to Basalt, connect your PostgreSQL database, mask personal data and run your first query.", body: `
Basalt copies your PostgreSQL database into a fast columnar warehouse, masks personal data before it's stored, and can keep the copy fresh in seconds. Your production database only ever sees read-only sessions.

## Sign in

Open your workspace's address and sign in with the email and password from your admin, or with single sign-on if your workspace uses it. To change what you can do, ask an admin. See [Admin](/docs/admin).

If you're the first person in a new workspace, you'll see a setup screen instead. Enter the workspace name, your name, your email and a password of at least 10 characters. You become the admin. Leave the sample company ticked if you want data to try things on.

## Your first query

1. Go to **Connections** and choose **Connect PostgreSQL**. Use a read replica and a read-only login. See [Connections](/docs/connections).
2. On the pipeline that opens, turn on the tables you want and choose how often they sync. See [Pipelines](/docs/pipelines).
3. Go to **Personal data** and choose a rule for each flagged column. See [Personal data](/docs/personal-data).
4. Run the sync.
5. Open the **SQL editor** and query the copy. See [SQL editor](/docs/sql-editor).
6. To follow changes as they happen, turn on [real-time sync](/docs/real-time).

## Find your way around

| Control | What it does |
|---|---|
| New, at the top of the sidebar | Creates a connection, a query or a member. Editors and admins only |
| Search in the top bar, or Ctrl K | Finds pages, pipelines and saved queries |
| Bell | Shows failed syncs, stale data and other alerts |
| Collapse, at the bottom of the sidebar | Shrinks the sidebar to icons |
| Docs | Opens this documentation |
` },

  { slug: "connections", group: "Bring in data", title: "Connections", description: "Connect PostgreSQL on Amazon RDS, Aurora, Cloud SQL, Supabase or your own server, and add an S3 bucket for exports.", body: `
A connection tells Basalt where a database is and how to sign in to it. Each PostgreSQL connection gets a pipeline.

## Connect PostgreSQL

1. Go to **Connections** and choose **Connect PostgreSQL**.
2. Enter the host, port, database, user and password.
3. Choose **Test connection**. You can't save until a test passes.
4. Save. Basalt opens the connection's pipeline.

Use a read-only login, and a read replica if you have one, so analytics never adds load to production. Basalt opens every session as read-only and warns you if the login is a superuser or can write to tables. Passwords are encrypted and are never shown again.

An admin can choose **Edit** to change the host, port, login or certificate later. The copied data and the pipeline stay.

## Certificates

**Encrypt the connection with TLS** verifies the server's certificate.

| Provider | What to do |
|---|---|
| Amazon RDS, Aurora, Cloud SQL | Paste the provider's CA certificate |
| Supabase, Azure Database and other public CAs | Leave the CA certificate empty |
| Cloud SQL by IP address | Paste the CA certificate, and tick **Check the CA only**, because its certificate doesn't name the IP |

## Add an S3 bucket for exports

Basalt only writes to a bucket, and only when you export. Admins add one from **Connections**, with **Add an S3 bucket**.

| Field | What to enter |
|---|---|
| Bucket and folder | Where exports go, such as «acme-analytics» and «basalt» |
| Region | The bucket's region, such as «us-east-1» |
| Endpoint | Only for S3-compatible storage, such as MinIO or Cloudflare R2 |
| Access key ID and secret | A login that can list and write to the folder |

**Sign in as this server** uses the cloud identity of the machine Basalt runs on instead of a key. Ask your admin before choosing it.
` },

  { slug: "pipelines", group: "Bring in data", title: "Pipelines", description: "Choose tables, sync modes, schedules, retries and stale data alerts for a Basalt pipeline.", body: `
Each PostgreSQL connection has a pipeline, which copies the tables you choose into the schema «raw_» followed by the connection's name.

## Set up a pipeline

1. Open it from **Pipelines**.
2. Tick the tables to sync.
3. Choose a sync mode for each table, and its cursor column and primary key if the mode needs them.
4. In **Settings**, set **Schedule**, **If a sync fails** and **Alert if data is older than**.
5. Run it, and read the result in **Run history**.

## Sync modes

| Mode | What happens | You need |
|---|---|---|
| Full refresh: replace the copy | Replaces the copy each time | Nothing |
| Incremental: add new rows | Adds rows newer than the last sync | A cursor column |
| Incremental: add and update by key | Adds new rows and updates changed ones | A cursor column and a primary key |

**Add new rows** won't run without a cursor column, because every sync would add every row again. **Add and update by key** still runs without one, but reads every row on each sync.

A cursor column must be copied, not held back or left out. A primary key used for updates must be kept as is or replaced with a code, because masked text can match other rows. A sync that can't meet these stops with a message and leaves the copy as it was.

If a table has the same key twice in one sync, the last row wins. Rows with no key are all kept.

## Other settings

| Setting | Choices |
|---|---|
| Schedule | Manual only, or every 15 minutes, hour, 6 hours or day |
| Rows deleted in the source | Keep them, or mark them in a «_basalt_deleted» column |
| If a sync fails | Don't retry, retry once, or retry 3 times. Retries wait 5 minutes |
| Alert if data is older than | Never, 1 hour, 6 hours, 1 day or 3 days |
| Status | Active or paused |

## Checks on every sync

Each sync compares row counts with the source. A new source column that looks like personal data is held back rather than copied. A column removed from the source stays in the copy and fills with empty values.
` },

  { slug: "real-time", group: "Bring in data", title: "Real-time sync", description: "Follow inserts, updates and deletes from PostgreSQL within seconds, using logical replication.", body: `
Inserts, updates and deletes arrive within seconds, through a small worker program that reads PostgreSQL's replication log. Changes are masked with the same rules as a full sync before they're stored.

## Turn it on

1. On your PostgreSQL server, set «wal_level=logical» and create a login with the «REPLICATION» role.
2. Check that each table is ticked on the pipeline and has a primary key, with no masking rule on that key.
3. On the pipeline, an admin chooses **Turn on real-time sync**. The worker's settings appear, including a token that's shown only once. **Get a new worker token** replaces it.
4. Give the settings to whoever runs the worker for your workspace.
5. Once the worker has started, run one full sync.

The pipeline then shows the worker's status, its last check-in and the number of changes applied. Basalt raises an alert after 10 minutes without a check-in. While the worker is stopped, PostgreSQL keeps changes for it, which uses disk on that database. The worker catches up from where it stopped.

## What to expect

- While a sync of the pipeline runs, changes wait until it finishes.
- A table with no primary key, or with a masked one, is skipped and listed on the pipeline.
- A new column in the source isn't copied until a sync runs, and the pipeline says so.
- A row deleted in the source stays in an incremental copy. Set **Rows deleted in the source** to mark them in a «_basalt_deleted» column, then filter on it in your queries. A full refresh removes them anyway.
- A column with no rule that looks like personal data arrives empty until you choose a rule.
` },

  { slug: "personal-data", group: "Bring in data", title: "Personal data", description: "How Basalt finds personal data, holds it back, and the masking rules you can apply to each column.", body: `
Basalt checks source columns for personal data. A flagged column is held back from the warehouse until someone chooses a rule, so nothing sensitive is copied by accident.

## Choose rules

1. Go to **Personal data**. Each source lists its flagged columns, with what was found.
2. Choose a rule for each column.
3. Run a sync.

A rule applies from the next sync and to real-time changes. Run a full refresh to rewrite what's already copied.

## Rules

| Rule | Result | Example |
|---|---|---|
| Mask characters | Keeps the first 2 and last 2 characters. A value of 4 characters or fewer is fully masked | «Jordan» becomes «Jo••an» |
| Replace with a code | The same value always gets the same code, so joins still work | «id_» followed by 12 characters |
| Round date to month | Dates become the first of the month | «1990-06-14» becomes «1990-06-01» |
| Leave out | The column isn't copied | None |
| Keep as is | The value is copied unchanged | None |

## What gets flagged

| Found by column name | Also found by sampled values |
|---|---|
| Government IDs, such as SSN, EIN or passport | Yes, «123-45-6789» patterns |
| Financial accounts, such as bank account, routing or card numbers | Yes, 16-digit card patterns |
| Email addresses | Yes |
| Phone numbers | Yes, US formats |
| Postal addresses | No |
| Person names | No |
| Dates of birth | No |
| IP addresses | No |
| Credentials, such as passwords, tokens and API keys | No |

## JSON and array columns

«json», «jsonb» and array columns stay as real JSON or LIST columns. Every field name and value inside one is checked, on every row of each full or incremental sync. If one holds personal data, the whole column is held back until you choose a rule. A rule applies to the whole column, not to one field inside it. Choosing **Keep as is** turns off this check for that column.

## Limits

The checks can miss personal data, such as a name inside free-text notes, so review your columns.
` },

  { slug: "sql-editor", group: "Query and export", title: "SQL editor", description: "Query the masked copy with DuckDB SQL, save queries, chart results, and see which statements each role can run.", body: `
The **SQL editor** runs DuckDB SQL on the warehouse. Synced tables are in schemas named «raw_» followed by the connection's name, such as «raw_app.orders».

## Run a query

- Run with **Run** or Ctrl Enter. **Explain** shows the query plan.
- See results as a table or as a column, bar, line, area or donut chart.
- **Save** keeps a query in the sidebar for everyone. **History** lists the queries you ran in this browser.
- **Export CSV** downloads the result.

~~~
SELECT date_trunc('month', paid_at) AS month, sum(amount) AS revenue
FROM raw_app.payments
WHERE status = 'paid'
GROUP BY 1
ORDER BY 1;
~~~

JSON columns work with DuckDB's operators, such as «doc->>'$.customer.city'».

## What each role can run

| Statements | Viewer | Editor | Admin |
|---|---|---|---|
| SELECT, EXPLAIN | Yes | Yes | Yes |
| INSERT, UPDATE, DELETE, MERGE | No | Yes | Yes |
| CREATE, ALTER, DROP | No | Yes | Yes |
| BEGIN, COMMIT, ROLLBACK | No | Yes | Yes |
| GRANT, REVOKE | No | No | Yes |

Viewers can't use EXPLAIN ANALYZE, because it really runs the statement. Statements of any other kind are refused for everyone. Several statements run together succeed or fail as one. Changes to data and structure go in the audit log.

## Grant and revoke

~~~
REVOKE SELECT ON raw_app.orders FROM 'person@example.com';
GRANT SELECT ON raw_app.orders TO 'person@example.com';
GRANT editor TO 'person@example.com';
SHOW GRANTS;
~~~

Table access limits viewers only, because editors and admins can change data. A table an editor builds from a revoked table is readable by that viewer, so revoke it too.
` },

  { slug: "exports", group: "Query and export", title: "Exports", description: "Download a masked table as CSV or Parquet, or write it to an S3 bucket now or on a schedule.", body: `
Exports only ever contain what's in the warehouse, so personal data leaves Basalt masked. Editors and admins can export.

## Download a table

1. Go to **Pipelines**, then **Exports**.
2. Choose the table and **Parquet** or **CSV**.
3. Choose **Download**.

## Send to S3

1. An admin adds a bucket first. See [Connections](/docs/connections).
2. On **Exports**, choose the table, format and bucket, and optionally a path inside the bucket's folder.
3. Choose **How often**: once, or every hour, 6 hours or day.
4. Choose **Send now**. A scheduled export also runs on its schedule, replacing the file each time.

Scheduled exports are listed below the form with their last run. A failed export raises an alert. Every download and export is recorded in the audit log.
` },

  { slug: "admin", group: "Operate", title: "Admin", description: "Manage members, roles, row access, single sign-on, the audit log and workspace settings in Basalt.", body: `
## Add a member

Go to **Members and audit**, choose **Add member**, and enter a name, email, temporary password and role.

## Roles

| Role | Can do |
|---|---|
| Admin | Everything, including members, single sign-on, buckets and removing connections |
| Editor | Connections, pipelines, personal data rules, exports and any SQL |
| Viewer | Read-only SQL on masked data |

## Limit which rows a viewer sees

1. In **Members and audit**, find **Limit which rows a viewer can see**.
2. Choose the viewer, a field and the allowed values.

The rule applies to everything the viewer queries. Tables without that field are hidden from them.

## Session limits

Admins set these under **Members and audit**, then **Sign-in rules**: how long without activity before someone is signed out, and the longest a session can last. Changes apply to people already signed in. Signing out ends your session on every device. An admin can also sign out one member, or everyone else.

## Two-factor sign-in

Open **Your account** from your profile menu and choose **Set up**. Scan the code with an authenticator app, enter the code it shows, and save your recovery codes. Each recovery code works once.

An admin can require it for everyone under **Sign-in rules**, after turning it on for their own account, and can reset it for someone who has lost their phone. People using single sign-on follow your provider's rules.

## Single sign-on

1. In **Members and audit**, under **Single sign-on**, enter your OpenID Connect provider's issuer URL, client ID and client secret.
2. Add the redirect address shown there to your provider.
3. Choose the role for new people.
4. Set an allowed email domain. Without one, anyone your provider signs in can join, including someone you removed.

When single sign-on is required, admins keep password access in case the provider is down.

## Settings

| Section | What it holds |
|---|---|
| Workspace | Workspace name |
| Alerts | What raises an alert, and a Slack, Teams or other webhook for them |
| Email server | Server, port, user, password and sender, for emailing alerts to admins |
| Query performance | How many reads came from memory, and the slowest queries |
| Appearance | Accent color, theme and density |
| Numbers and dates | Currency, number format and time zone |
` },

  { slug: "how-basalt-handles-data", group: "Help", title: "How Basalt handles data", description: "How Basalt stores, copies, protects and checks your data, in plain terms.", body: `
- **Read-only sources.** Every source session is opened as read-only, and each sync reads in a single consistent snapshot.
- **Masking before storage.** Raw rows stay in memory during a sync. If a large sync has to spill to disk, those temporary files are encrypted. Only the masked result is written to the warehouse file.
- **Columnar storage.** The warehouse stores data by column and compresses it, so totals over millions of rows stay fast.
- **Fast repeated reads.** A read that has already run is answered from memory until the warehouse changes, and for at most five minutes. Each viewer's answers are kept apart and end when their access changes.
- **Incremental sync.** A cursor column records how far the last sync got. The next sync reads only newer rows and can update by primary key.
- **Schema changes.** New columns are detected on each sync. Personal data waits for a rule, and other columns are added automatically.
- **Sandboxed SQL.** SQL can't read server files or reach the network, and viewers can only run SELECT.
` },

  { slug: "current-limits", group: "Help", title: "Current limits", description: "What Basalt doesn't do yet, and what hasn't been tested against real cloud accounts.", body: `
- PostgreSQL is the only source. MySQL, files, SaaS tools and other warehouses can't be connected.
- Certificate checks were tested with test certificates, not yet on a managed cloud database such as RDS, Cloud SQL or Supabase.
- S3 exports were tested against an emulator, not yet a real AWS account.
- The warehouse runs on one server. Large syncs and writes take turns with each other.
- Charts cover a single value column. There are no dashboards.
- The checks can miss personal data in free text. Review your columns. See [Personal data](/docs/personal-data).
` },

  { slug: "troubleshooting", group: "Help", title: "Troubleshooting", description: "What common Basalt messages mean and what to do about them.", body: `
| What you see | What to do |
|---|---|
| Your session has ended | Sign in again. You return to the same page |
| You're offline | Reconnect. New changes won't save until you do |
| This is taking longer than usual | Wait, or check your connection |
| Too many attempts | Wait a few minutes, then sign in again |
| Held back on a column | Choose a rule in [Personal data](/docs/personal-data) |
| Row counts differ | Run a full sync. If it continues, check the cursor column |
| Adding new rows needs a cursor column | Choose one on the pipeline. Without it, the table won't sync |
| The cursor column is held back or left out | Choose a rule that keeps it, or another cursor column |
| The primary key can't update rows with this rule | Keep it as is or replace it with a code |
| Basalt couldn't verify this server's certificate | Paste your provider's CA certificate. See [Connections](/docs/connections) |
| Basalt syncs from PostgreSQL only | The connection was made before v1. Remove it |
| Real-time sync stopped | Ask whoever runs the worker to restart it. It catches up from where it stopped |
| A sync of this pipeline is running | Real-time changes wait until the sync finishes. Nothing is lost |
| Run a full sync first | The real-time table hasn't been copied yet. Run one full sync |
| S3 refused these keys | Check the access key and secret on the bucket's connection |

Need more help? [Contact us](/sales).
` },
];
export const GROUPS = [...new Set(TOPICS.map((t) => t.group))];
