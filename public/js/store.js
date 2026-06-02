/* =====================================================================
 * store.js — talks to the Crowther & Shaw API (same origin).
 * Auth = JWT stored in localStorage. The SERVER enforces who can see what;
 * this layer just carries the token and surfaces friendly errors.
 * ===================================================================== */

const Store = (() => {
  const useCloud = true; // always backed by the API now

  /* ---- session ---- */
  const TOKEN = "mt_token", USER = "mt_user";
  function token() { return localStorage.getItem(TOKEN); }
  function currentUser() { try { return JSON.parse(localStorage.getItem(USER)); } catch { return null; } }
  function setSession(tok, user) {
    localStorage.setItem(TOKEN, tok);
    localStorage.setItem(USER, JSON.stringify(user));
  }
  function logout() { localStorage.removeItem(TOKEN); localStorage.removeItem(USER); }

  /* ---- fetch wrapper ---- */
  async function api(path, { method = "GET", body } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token() ? { Authorization: "Bearer " + token() } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error("Can't reach the server. Check your connection.");
    }
    let json = null;
    try { json = await res.json(); } catch { /* no body */ }
    if (!res.ok) {
      if (res.status === 401) logout();
      throw new Error((json && json.error) || `Request failed (${res.status}).`);
    }
    return json;
  }

  async function ready() { /* nothing to preload */ }

  /* ---- auth ---- */
  async function registerUser({ name, phone, role, pin }) {
    const { token, user } = await api("/api/register", { method: "POST", body: { name, phone, role, pin } });
    setSession(token, user);
    return user;
  }
  async function login(name, pin) {
    const { token, user } = await api("/api/login", { method: "POST", body: { name, pin } });
    setSession(token, user);
    return user;
  }

  /* ---- timesheets ---- */
  async function getWeek(_engineer, weekStart) {
    return api(`/api/week?weekStart=${encodeURIComponent(weekStart)}`);
  }
  async function saveWeek(sheet) {
    return api("/api/week", { method: "POST", body: { weekStart: sheet.week_start, data: sheet.data } });
  }
  async function submitWeek(sheet) {
    return api("/api/week/submit", { method: "POST", body: { weekStart: sheet.week_start } });
  }
  async function signWeek(sheet, _signer) {
    return api("/api/week/sign", { method: "POST", body: { id: sheet.id } });
  }
  async function listWeek(weekStart) {
    return api(`/api/review?weekStart=${encodeURIComponent(weekStart)}`);
  }

  /* ---- date helpers (client side) ---- */
  function iso(d) {
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  }
  function mondayOf(date) {
    const d = new Date(date);
    const day = d.getDay();
    const diff = (day === 0 ? -6 : 1) - day;
    d.setDate(d.getDate() + diff);
    d.setHours(0, 0, 0, 0);
    return iso(d);
  }

  return {
    useCloud, ready, iso, mondayOf,
    currentUser, logout,
    registerUser, login,
    getWeek, saveWeek, submitWeek, signWeek, listWeek,
  };
})();

window.Store = Store;
