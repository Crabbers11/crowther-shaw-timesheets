/* =====================================================================
 * db.js — Postgres connection + schema bootstrap.
 * Uses DATABASE_URL (Railway injects this when you link a Postgres service).
 * ===================================================================== */
const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  console.warn("[db] DATABASE_URL is not set — the API will fail until a Postgres service is linked.");
}

// On Railway, the app connects to Postgres over the private network
// (host *.railway.internal) which does NOT use TLS. If you instead use the
// public proxy URL, set DATABASE_SSL=true in the service variables.
const ssl = process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : false;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl,
  max: 5,
});

async function query(text, params) {
  return pool.query(text, params);
}

// Create tables on boot (idempotent).
async function init() {
  await query(`
    create table if not exists app_users (
      id          bigserial primary key,
      name        text not null,
      phone       text,
      role        text not null default 'engineer'
                  check (role in ('engineer','pm','admin')),
      pin_hash    text not null,
      created_at  timestamptz default now()
    );
  `);
  await query(`create unique index if not exists app_users_name_lower on app_users (lower(name));`);

  await query(`
    create table if not exists timesheets (
      id            bigserial primary key,
      engineer_id   bigint not null references app_users(id) on delete cascade,
      engineer_name text not null,
      week_start    date not null,
      data          jsonb not null default '{"days":[]}'::jsonb,
      status        text not null default 'draft'
                    check (status in ('draft','submitted','signed')),
      submitted_at  timestamptz,
      signoffs      jsonb not null default '[]'::jsonb,
      updated_at    timestamptz default now(),
      unique (engineer_id, week_start)
    );
  `);
  await query(`create index if not exists timesheets_week on timesheets (week_start);`);
  console.log("[db] schema ready");
}

module.exports = { query, init, pool };
