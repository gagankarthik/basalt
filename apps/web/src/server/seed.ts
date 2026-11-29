import type { Config, Pipeline, SavedQuery, StreamCfg } from "@/lib/types";

export const SAMPLE_ID = "sample-northfork";

/** Fictional meal-subscription company. Fixed seed, so every install starts with the same numbers. */
export const SAMPLE_SQL = `
CREATE SCHEMA IF NOT EXISTS sample;
SELECT setseed(0.42);
CREATE OR REPLACE MACRO pick(l) AS l[1 + floor(random() * len(l))::INT];
CREATE OR REPLACE TABLE sample.kitchens AS SELECT * FROM (VALUES
  (1,'Williamsburg','New York',900),(2,'Astoria','New York',650),(3,'Park Slope','New York',500),(4,'Harlem','New York',450),
  (5,'East Austin','Austin',700),(6,'North Loop','Austin',520),(7,'River North','Chicago',480)) t(kitchen_id,name,city,capacity);
CREATE OR REPLACE TABLE sample.customers AS
SELECT i AS customer_id, fn || ' ' || ln AS full_name, pick(['212','312','512','646','718','773']) || '555' || lpad(floor(random()*1e4)::INT::VARCHAR, 4, '0') AS phone,
  CASE WHEN random() < .3 THEN pick(['212','312','512','646','718','773']) || '555' || lpad(floor(random()*1e4)::INT::VARCHAR, 4, '0') END AS alt_phone,
  lower(fn) || '.' || lower(ln) || i || pick(['@gmail.com','@outlook.com','@yahoo.com','@proton.me']) AS email,
  floor(1 + random()*900)::INT || ', ' || pick(['Maple St','Oak Ave','Main St','Lakeview Dr','Park Pl']) AS delivery_address,
  pick(['New York','New York','New York','Austin','Austin','Chicago']) AS city,
  pick(['Lunch only','Dinner only','Lunch + dinner','Lunch + dinner']) AS plan,
  pick(['Student','Professional','Professional','Family','Senior']) AS segment,
  TIMESTAMP '2025-01-01' + to_days(floor(pow(random(), .55) * 660)::INT) + to_minutes(floor(random()*1440)::INT) AS signup_at
FROM (SELECT i, pick(['Emma','Liam','Olivia','Noah','Ava','Ethan','Sophia','Mason','Mia','Lucas','Maya','Diego','Grace','Owen','Zoe','Caleb','Nina','Marcus','Ella','Jordan']) fn,
  pick(['Smith','Johnson','Garcia','Lee','Brown','Davis','Martinez','Wilson','Nguyen','Clark','Lopez','Hall','Young','King','Rivera','Carter']) ln FROM generate_series(1, 6500) g(i));
CREATE OR REPLACE TABLE sample.subscriptions AS
WITH b AS (SELECT c.customer_id, c.plan, c.city, c.signup_at, random() r, random() r2 FROM sample.customers c)
SELECT customer_id AS subscription_id, customer_id, CASE city
    WHEN 'Austin' THEN pick([5,5,6]) WHEN 'Chicago' THEN 7 ELSE pick([1,1,1,2,2,3,3,4]) END AS kitchen_id, plan,
  CASE plan WHEN 'Lunch only' THEN 149 WHEN 'Dinner only' THEN 169 ELSE 269 END AS monthly_price,
  CASE WHEN r < .34 THEN 'cancelled' WHEN r < .38 THEN 'paused' ELSE 'active' END AS status, signup_at AS started_at,
  CASE WHEN r < .34 THEN least(signup_at + to_days(20 + floor(r2*300)::INT), TIMESTAMP '2026-10-29') END AS cancelled_at,
  CASE WHEN r < .34 THEN pick(['Too expensive','Too expensive','Too expensive','Moved out of delivery area','Moved out of delivery area','Food quality','Late delivery','Other']) END AS cancel_reason
FROM b;
CREATE OR REPLACE TABLE sample.orders AS
SELECT row_number() OVER () AS order_id, customer_id, kitchen_id, pick(['Lunch','Dinner']) AS meal, round(monthly_price/24.0, 2) AS amount,
  CASE WHEN random() < .025 THEN 'cancelled' WHEN random() < .01 THEN 'refunded' ELSE 'delivered' END AS status,
  started_at + to_days(d) + to_minutes(690 + floor(random()*180)::INT) AS ordered_at, floor(18 + random()*random()*70)::INT AS delivery_minutes,
  CASE WHEN random() < .45 THEN greatest(1, least(5, floor(5.6 - random()*random()*5)::INT)) END AS rating,
  started_at + to_days(d) + to_minutes(690) AS updated_at
FROM (SELECT *, unnest(range(0, greatest(1, date_diff('day', started_at, coalesce(cancelled_at, TIMESTAMP '2026-10-29'))), 9)) AS d FROM sample.subscriptions);
CREATE OR REPLACE TABLE sample.payments AS
SELECT row_number() OVER () AS payment_id, customer_id, subscription_id, monthly_price AS amount, pick(['Credit card','Credit card','Credit card','Debit card','ACH','Apple Pay']) AS method,
  lpad((10000 + customer_id)::VARCHAR, 5, '0') AS billing_zip,
  CASE WHEN random() < .028 THEN 'failed' WHEN random() < .006 THEN 'refunded' ELSE 'paid' END AS status, started_at + to_days(d) AS paid_at
FROM (SELECT *, unnest(range(0, greatest(1, date_diff('day', started_at, coalesce(cancelled_at, TIMESTAMP '2026-10-29'))), 30)) AS d FROM sample.subscriptions);
CREATE OR REPLACE TABLE sample.tickets AS
SELECT i AS ticket_id, 1 + floor(random()*6500)::INT AS customer_id, pick(['Late delivery','Late delivery','Wrong item','Food quality','Billing','Pause request','App issue']) AS category,
  pick(['Low','Normal','Normal','Normal','High','Urgent']) AS priority, CASE WHEN c < TIMESTAMP '2026-10-20' OR random() < .6 THEN 'resolved' ELSE pick(['open','open','waiting']) END AS status,
  c AS created_at, c + to_minutes(floor(30 + random()*random()*4000)::INT) AS resolved_at, CASE WHEN random() < .4 THEN 1 + floor(random()*random()*5)::INT END AS csat
FROM (SELECT i, TIMESTAMP '2025-02-01' + to_days(floor(pow(random(), .6) * 635)::INT) + to_minutes(floor(random()*1440)::INT) AS c FROM generate_series(1, 9500) g(i));
CREATE OR REPLACE TABLE sample.delivery_partners AS
SELECT i AS partner_id, pick(['Carlos','James','Tanya','Andre','Luis','Kevin','Rosa','Sam']) || ' ' || pick(['Reyes','Moore','Scott','Hill','Ward']) AS full_name,
  pick(['212','312','512']) || '555' || lpad(floor(random()*1e4)::INT::VARCHAR, 4, '0') AS phone, lpad(floor(random()*1e12)::BIGINT::VARCHAR, 14, '5') AS bank_account,
  1 + floor(random()*7)::INT AS kitchen_id, TIMESTAMP '2025-01-15' + to_days(floor(random()*600)::INT) AS joined_at
FROM generate_series(1, 148) g(i);
`;

const stream = (name: string, primaryKey: string, cursor: string | undefined, rules: StreamCfg["rules"] = {}): StreamCfg =>
  ({ name, enabled: true, mode: cursor ? "incremental_dedupe" : "full_refresh", primaryKey, cursor, rules });

const samplePipeline: Pipeline = {
  id: "pl-northfork", name: "Northfork Meals production to warehouse", connectionId: SAMPLE_ID, schedule: 0, paused: false,
  streams: [
    // alt_phone and bank_account deliberately have no rule: they show how a personal data column is held back
    stream("customers", "customer_id", undefined, { full_name: "mask", phone: "mask", email: "hash", delivery_address: "drop" }),
    stream("kitchens", "kitchen_id", undefined),
    stream("subscriptions", "subscription_id", undefined),
    stream("orders", "order_id", "updated_at"),
    stream("payments", "payment_id", "paid_at", { billing_zip: "drop" }),
    stream("tickets", "ticket_id", "created_at"),
    stream("delivery_partners", "partner_id", undefined, { full_name: "mask", phone: "mask" }),
  ],
};

const R = "raw_northfork";
const query = (id: string, name: string, sql: string, now: string): SavedQuery => ({ id, name, sql: sql.trim(), owner: "Data team", updatedAt: now });

export function defaultConfig(): Config {
  return {
    connections: [], pipelines: [], queries: [],
    settings: { workspace: "My workspace", accent: "#4124fb", theme: "system", density: "compact", currency: "USD", locale: "en-US", timezone: "America/New_York" },
  };
}

export function sampleConfig(): Partial<Config> {
  const now = new Date().toISOString();
  return {
    connections: [{ id: SAMPLE_ID, name: "Northfork Meals production (sample)", type: "sample", slug: "northfork", createdAt: now }],
    pipelines: [samplePipeline],
    queries: [
      query("q-revenue", "Revenue by month", `
SELECT date_trunc('month', paid_at)::DATE AS month, sum(amount) AS revenue, count(DISTINCT customer_id) AS paying_customers
FROM ${R}.payments
WHERE status = 'paid'
GROUP BY 1
ORDER BY 1;`, now),
      query("q-late", "Late deliveries by kitchen", `
SELECT k.name AS kitchen, count(*) AS orders, round(avg(o.delivery_minutes), 1) AS avg_minutes,
       round(100.0 * count(*) FILTER (WHERE o.delivery_minutes > 45) / count(*), 1) AS late_pct
FROM ${R}.orders o
JOIN ${R}.kitchens k USING (kitchen_id)
GROUP BY 1
ORDER BY late_pct DESC;`, now),
      query("q-churn", "Why subscribers cancel", `
SELECT cancel_reason, count(*) AS cancellations
FROM ${R}.subscriptions
WHERE status = 'cancelled'
GROUP BY 1
ORDER BY 2 DESC;`, now),
      query("q-masked", "Customers, with personal data masked", `
-- full_name and phone are masked and email is replaced with a code, before the data reached the warehouse
SELECT customer_id, full_name, email, phone, city, plan
FROM ${R}.customers
LIMIT 100;`, now),
    ],
  };
}
