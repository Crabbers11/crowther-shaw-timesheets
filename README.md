# Crowther & Shaw — Engineer Timesheets

A mobile-first web app where site engineers log start/finish times broken down by
job number, see overtime worked out automatically, and submit each week for
sign-off. Designed to be opened from a link shared in WhatsApp and "installed" to
the phone home screen.

This is a **single deployable service**: an Express server that serves the web app
**and** a JSON API, backed by a **Postgres** database. It runs on **Railway**.

---

## What it does

- **Log the day by job** — time blocks (start, finish, job ref, notes),
  e.g. `08:00–10:00 → 6122`, `11:00–17:00 → 6133`.
- **Per-job summary *and* full day** — `6122 = 2h`, `6133 = 6h`, plus the day span.
- **Automatic overtime** — standard 08:00–16:30 with 30-min unpaid lunch = 8 paid
  hours. Mon–Fri beyond 8h ×1.5, Saturday ×1.5, Sunday & bank holidays ×2.
- **OT per day and per week**, plus a pay-equivalent total.
- **Roles, enforced on the server:**
  - **Engineer** — sees and edits **only their own** week; submits the whole week.
  - **Project Manager** — "Review & sign" tab to view and sign engineers' weeks.
  - **Office Admin** (back office) — "Office (all)" tab: sees **everyone's** week.
- **Reminders** to submit (Fri afternoon / before 10pm Sun) + **WhatsApp share**.

> Isolation is enforced by the API using a login token — an engineer literally
> cannot fetch another engineer's data, not just "it's hidden in the UI".

---

## Architecture

```
public/            the web app (HTML/CSS/JS) — served as static files
  index.html
  css/ js/ assets/
server.js          Express: serves public/ + /api/* routes (auth, weeks, sign-off)
db.js              Postgres pool + schema bootstrap (runs on startup)
package.json       Node app (start: node server.js)
```

API summary (all under `/api`, JSON, token via `Authorization: Bearer`):
`POST /register`, `POST /login`, `GET /week`, `POST /week`, `POST /week/submit`,
`GET /review` (pm/admin), `POST /week/sign` (pm/admin).

---

## Deploy to Railway

You need: a **GitHub** account and your **Railway** account.

### 1. Put the code on GitHub
From this folder (`map-timesheet/`):

```bash
git init
git add .
git commit -m "Crowther & Shaw timesheets"
# create an EMPTY repo on github.com first (no README), then:
git remote add origin https://github.com/<you>/crowther-shaw-timesheets.git
git branch -M main
git push -u origin main
```

### 2. Create the Railway project
In the Railway dashboard:

1. **New Project → Deploy from GitHub repo →** pick the repo. (Authorise the
   Railway GitHub app for the repo if prompted.) Railway auto-detects Node and
   builds it.
2. In the project, **New → Database → Add PostgreSQL**.
3. Open your **app service → Variables** and add:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`  ← reference the DB service
   - `JWT_SECRET` = a long random string (see below)
   - *(leave `DATABASE_SSL` unset — the private network doesn't use TLS)*
4. **Settings → Networking → Generate Domain** to get a public URL.

The server creates its database tables automatically on first boot.

### 3. First user
Open the URL, tap **Register**, and create the first account. Pick the
**Office Admin** role for yourself so you can see everyone. Add engineers (they
register themselves) or pre-create them.

> **Security note on roles:** registration currently lets the person choose their
> role. For an internal crew that's usually fine. If you'd rather only admins
> create PM/admin accounts, that's a small change — ask and it can be locked down.

---

## A good JWT_SECRET

Any long random string. For example, paste this into Railway's `JWT_SECRET`
(generate your own — don't reuse one from a README):

```
use 40+ random characters, e.g. from a password manager
```

---

## Local development (optional)

Local dev needs Node + a Postgres database. With those installed:

```bash
npm install
# set DATABASE_URL and JWT_SECRET (see .env.example), then:
npm start          # serves on http://localhost:3000
```

(There's no built-in offline mode — the app always talks to the API.)

---

## Adjusting pay rules / branding

Frontend settings live in [`public/js/config.js`](public/js/config.js): company
name, logo path, overtime rules, lunch, bank-holiday dates, reminder wording. The
overtime maths is in [`public/js/calc.js`](public/js/calc.js).

To change the logo, replace [`public/assets/logo.png`](public/assets/logo.png).
