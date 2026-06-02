/* =====================================================================
 * server.js — Crowther & Shaw Timesheets
 * Serves the web app (public/) AND the JSON API, backed by Postgres.
 *
 * Security model (enforced here on the SERVER, not just the UI):
 *   • Each request carries a JWT identifying the user + role.
 *   • Engineers can only read/write THEIR OWN week.
 *   • Only 'pm' / 'admin' (back office) can list everyone and sign off.
 * ===================================================================== */
const path = require("path");
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("./db");

const app = express();
app.use(express.json({ limit: "1mb" }));

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "dev-only-insecure-secret-change-me";
if (JWT_SECRET.startsWith("dev-only")) {
  console.warn("[auth] JWT_SECRET not set — set it in Railway variables for production.");
}

/* ---------------- helpers ---------------- */
function signToken(u) {
  return jwt.sign({ id: u.id, name: u.name, role: u.role }, JWT_SECRET, { expiresIn: "30d" });
}
function publicUser(u) {
  return { id: u.id, name: u.name, phone: u.phone, role: u.role };
}
function auth(req, res, next) {
  const h = req.headers.authorization || "";
  const tok = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!tok) return res.status(401).json({ error: "Not signed in." });
  try { req.user = jwt.verify(tok, JWT_SECRET); next(); }
  catch { return res.status(401).json({ error: "Session expired — sign in again." }); }
}
function requireRole(...roles) {
  return (req, res, next) =>
    roles.includes(req.user.role) ? next() : res.status(403).json({ error: "Not allowed." });
}
function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function blankDays(weekStart) {
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStart + "T00:00:00");
    d.setDate(d.getDate() + i);
    days.push({ dateStr: iso(d), entries: [], flags: {} });
  }
  return days;
}
function rowToSheet(r) {
  return {
    id: r.id, engineer_id: r.engineer_id, engineer_name: r.engineer_name,
    week_start: r.week_start, data: r.data, status: r.status,
    submitted_at: r.submitted_at, signoffs: r.signoffs,
  };
}
const wk = "to_char(week_start,'YYYY-MM-DD') as week_start";

/* ---------------- auth routes ---------------- */
app.post("/api/register", async (req, res) => {
  try {
    let { name, phone, role, pin } = req.body || {};
    name = (name || "").trim();
    role = ["engineer","pm","admin"].includes(role) ? role : "engineer";
    if (!name || !pin) return res.status(400).json({ error: "Name and PIN are required." });
    const exists = await db.query("select 1 from app_users where lower(name)=lower($1)", [name]);
    if (exists.rowCount) return res.status(409).json({ error: "That name is already registered." });
    const pin_hash = await bcrypt.hash(String(pin), 10);
    const { rows } = await db.query(
      "insert into app_users (name, phone, role, pin_hash) values ($1,$2,$3,$4) returning *",
      [name, (phone||"").trim(), role, pin_hash]);
    const u = rows[0];
    res.json({ token: signToken(u), user: publicUser(u) });
  } catch (e) { console.error(e); res.status(500).json({ error: "Could not register." }); }
});

app.post("/api/login", async (req, res) => {
  try {
    const { name, pin } = req.body || {};
    const { rows } = await db.query("select * from app_users where lower(name)=lower($1)", [(name||"").trim()]);
    const u = rows[0];
    if (!u) return res.status(404).json({ error: "No user with that name. Ask admin to add you, or register." });
    const ok = await bcrypt.compare(String(pin||""), u.pin_hash);
    if (!ok) return res.status(401).json({ error: "Wrong PIN." });
    res.json({ token: signToken(u), user: publicUser(u) });
  } catch (e) { console.error(e); res.status(500).json({ error: "Login failed." }); }
});

/* ---------------- timesheet routes ---------------- */
// Engineer's own week (creates a blank skeleton if none yet).
app.get("/api/week", auth, async (req, res) => {
  try {
    const weekStart = req.query.weekStart;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return res.status(400).json({ error: "Bad weekStart." });
    const { rows } = await db.query(
      `select id, engineer_id, engineer_name, ${wk}, data, status, submitted_at, signoffs
         from timesheets where engineer_id=$1 and week_start=$2`,
      [req.user.id, weekStart]);
    if (rows[0]) return res.json(rowToSheet(rows[0]));
    res.json({
      id: null, engineer_id: req.user.id, engineer_name: req.user.name,
      week_start: weekStart, data: { days: blankDays(weekStart) },
      status: "draft", submitted_at: null, signoffs: [],
    });
  } catch (e) { console.error(e); res.status(500).json({ error: "Could not load week." }); }
});

// Save own week (only while it's still a draft).
app.post("/api/week", auth, async (req, res) => {
  try {
    const { weekStart, data } = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart || "")) return res.status(400).json({ error: "Bad weekStart." });
    const cur = await db.query("select status from timesheets where engineer_id=$1 and week_start=$2",
      [req.user.id, weekStart]);
    if (cur.rows[0] && cur.rows[0].status !== "draft")
      return res.status(409).json({ error: "This week is locked (submitted/signed)." });
    const { rows } = await db.query(
      `insert into timesheets (engineer_id, engineer_name, week_start, data, status, updated_at)
       values ($1,$2,$3,$4,'draft', now())
       on conflict (engineer_id, week_start)
       do update set data=excluded.data, engineer_name=excluded.engineer_name, updated_at=now()
       returning id, engineer_id, engineer_name, ${wk}, data, status, submitted_at, signoffs`,
      [req.user.id, req.user.name, weekStart, data || { days: [] }]);
    res.json(rowToSheet(rows[0]));
  } catch (e) { console.error(e); res.status(500).json({ error: "Save failed." }); }
});

// Submit own week for sign-off.
app.post("/api/week/submit", auth, async (req, res) => {
  try {
    const { weekStart } = req.body || {};
    const { rows } = await db.query(
      `update timesheets set status='submitted', submitted_at=now(), updated_at=now()
        where engineer_id=$1 and week_start=$2 and status='draft'
        returning id, engineer_id, engineer_name, ${wk}, data, status, submitted_at, signoffs`,
      [req.user.id, weekStart]);
    if (!rows[0]) return res.status(409).json({ error: "Nothing to submit (already submitted, or empty)." });
    res.json(rowToSheet(rows[0]));
  } catch (e) { console.error(e); res.status(500).json({ error: "Submit failed." }); }
});

// Back office: list everyone's sheets for a week.
app.get("/api/review", auth, requireRole("pm","admin"), async (req, res) => {
  try {
    const weekStart = req.query.weekStart;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart || "")) return res.status(400).json({ error: "Bad weekStart." });
    const { rows } = await db.query(
      `select id, engineer_id, engineer_name, ${wk}, data, status, submitted_at, signoffs
         from timesheets where week_start=$1 order by engineer_name`, [weekStart]);
    res.json(rows.map(rowToSheet));
  } catch (e) { console.error(e); res.status(500).json({ error: "Could not load." }); }
});

// Back office: sign off a timesheet by id.
app.post("/api/week/sign", auth, requireRole("pm","admin"), async (req, res) => {
  try {
    const { id } = req.body || {};
    const signoff = { by: req.user.id, name: req.user.name, role: req.user.role, at: new Date().toISOString() };
    const { rows } = await db.query(
      `update timesheets
          set signoffs = signoffs || $2::jsonb, status='signed', updated_at=now()
        where id=$1 and status<>'draft'
        returning id, engineer_id, engineer_name, ${wk}, data, status, submitted_at, signoffs`,
      [id, JSON.stringify([signoff])]);
    if (!rows[0]) return res.status(409).json({ error: "Cannot sign (not submitted yet)." });
    res.json(rowToSheet(rows[0]));
  } catch (e) { console.error(e); res.status(500).json({ error: "Sign-off failed." }); }
});

/* ---------------- static app ---------------- */
app.use(express.static(path.join(__dirname, "public")));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

/* ---------------- boot ---------------- */
db.init()
  .then(() => app.listen(PORT, () => console.log(`[server] listening on ${PORT}`)))
  .catch((e) => { console.error("[server] DB init failed:", e); process.exit(1); });
