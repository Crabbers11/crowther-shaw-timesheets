/* =====================================================================
 * app.js — UI controller (vanilla JS, no build step).
 * ===================================================================== */

const App = (() => {
  const cfg = window.APP_CONFIG;
  const $ = (id) => document.getElementById(id);
  const el = $("app");
  const DOW = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];

  let state = {
    user: Store.currentUser(),
    weekStart: Store.mondayOf(new Date()),
    sheet: null,
    view: "engineer",     // engineer | review
    reviewWeek: Store.mondayOf(new Date()),
    openDay: null,
  };

  /* ---------- tiny helpers ---------- */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const hrs = (h) => (h === 0 ? "0" : (Math.round(h*100)/100).toString());
  function prettyDate(iso) {
    const d = new Date(iso+"T00:00:00");
    return d.toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"});
  }
  function weekLabel(monIso) {
    const a = new Date(monIso+"T00:00:00");
    const b = new Date(a); b.setDate(b.getDate()+6);
    const f = (d)=>d.toLocaleDateString("en-GB",{day:"numeric",month:"short"});
    return `${f(a)} – ${f(b)}`;
  }
  function shiftWeek(monIso, deltaWeeks) {
    const d = new Date(monIso+"T00:00:00");
    d.setDate(d.getDate()+deltaWeeks*7);
    return Store.iso(d);
  }
  function toast(msg, kind="info") {
    const b = document.createElement("div");
    b.className = `banner ${kind}`;
    b.innerHTML = `<span>${esc(msg)}</span><span class="x">✕</span>`;
    b.querySelector(".x").onclick = ()=>b.remove();
    el.prepend(b);
    if (kind!=="error") setTimeout(()=>b.remove(), 4000);
  }

  /* ---------- logo ---------- */
  function loadLogo() {
    const img = $("brandLogo");
    img.alt = cfg.company.name;
    document.title = `${cfg.company.name} · Timesheets`;
    img.src = cfg.company.logo;
    img.onerror = () => { img.onerror=null; img.src = cfg.company.logoFallback; };
  }

  /* ---------- reminders ---------- */
  function reminderBanner() {
    const now = new Date();
    const dow = now.getDay(), hour = now.getHours();
    let msg = null;
    if (dow === 5 && hour >= 12) msg = `It's ${cfg.reminders.weekdaySubmit} — please submit your timesheet for the week.`;
    else if (dow === 0) msg = `Working this weekend? Submit your timesheet ${cfg.reminders.weekendSubmit}.`;
    else if (dow === 6) msg = `Reminder: submit weekend timesheets ${cfg.reminders.weekendSubmit}.`;
    if (!msg) return "";
    return `<div class="banner remind"><span>⏰ ${esc(msg)}</span></div>`;
  }

  /* ================= AUTH ================= */
  function authView() {
    const cloud = Store.useCloud
      ? `<small>Connected to shared cloud backend.</small>`
      : `<span class="local-flag">LOCAL MODE — data saved on this device only</span>`;
    el.innerHTML = `
      <div class="card">
        <h1>Sign in</h1>
        <div id="loginBox">
          <label>Your name</label>
          <input id="liName" placeholder="e.g. Brandon Lancaster" autocomplete="name" />
          <label>PIN</label>
          <input id="liPin" type="password" inputmode="numeric" placeholder="4-digit PIN" />
          <button class="btn" id="loginBtn">Sign in</button>
          <p class="center" style="margin:14px 0 0"><button class="link-btn" id="toReg">New here? Register</button></p>
        </div>
        <div id="regBox" hidden>
          <label>Full name</label>
          <input id="rgName" placeholder="e.g. Brandon Lancaster" />
          <label>Mobile (for WhatsApp reminders)</label>
          <input id="rgPhone" inputmode="tel" placeholder="07… or +44…" />
          <label>Role</label>
          <select id="rgRole">
            <option value="engineer">Engineer</option>
            <option value="pm">Project Manager</option>
            <option value="admin">Office Admin</option>
          </select>
          <label>Choose a PIN</label>
          <input id="rgPin" type="password" inputmode="numeric" placeholder="4-digit PIN" />
          <button class="btn" id="regBtn">Create account</button>
          <p class="center" style="margin:14px 0 0"><button class="link-btn" id="toLogin">Back to sign in</button></p>
        </div>
        <p style="margin-top:14px" class="center">${cloud}</p>
      </div>`;

    $("toReg").onclick = ()=>{ $("loginBox").hidden=true; $("regBox").hidden=false; };
    $("toLogin").onclick = ()=>{ $("regBox").hidden=true; $("loginBox").hidden=false; };
    $("loginBtn").onclick = async ()=>{
      try {
        const u = await Store.login($("liName").value, $("liPin").value);
        state.user = u; render();
      } catch(e){ toast(e.message, "error"); }
    };
    $("regBtn").onclick = async ()=>{
      try {
        if (!$("rgName").value.trim() || !$("rgPin").value.trim())
          throw new Error("Name and PIN are required.");
        const u = await Store.registerUser({
          name: $("rgName").value, phone: $("rgPhone").value,
          role: $("rgRole").value, pin: $("rgPin").value,
        });
        await Store.login(u.name, u.pin);
        state.user = u; render();
      } catch(e){ toast(e.message, "error"); }
    };
  }

  /* ================= ENGINEER WEEK ================= */
  async function loadSheet() {
    state.sheet = await Store.getWeek(state.user, state.weekStart);
  }

  function engineerView() {
    const s = state.sheet;
    const week = Calc.computeWeek(s.data.days);
    const locked = s.status === "signed";
    const submitted = s.status === "submitted" || locked;

    el.innerHTML = `
      ${reminderBanner()}
      ${!Store.useCloud ? `<div class="banner info"><span><span class="local-flag">LOCAL MODE</span> &nbsp;Data is on this device only. Add Supabase keys in <code>js/config.js</code> to share across the team.</span></div>` : ""}
      <div class="card">
        <div class="weeknav">
          <button class="btn secondary small" id="prevWk">‹</button>
          <div class="wk">Week commencing<br><strong>${weekLabel(state.weekStart)}</strong></div>
          <button class="btn secondary small" id="nextWk">›</button>
        </div>
        <p class="center" style="margin:8px 0 0">
          Status: <span class="pill ${s.status}">${s.status.toUpperCase()}</span>
        </p>
      </div>

      <div class="card">
        <h2>Your days</h2>
        <div id="days"></div>
      </div>

      <div class="card">
        <h2>Weekly summary</h2>
        <div id="summary"></div>
      </div>

      <div class="card">
        <h2>Sign-off</h2>
        <div id="signoffs"></div>
      </div>
    `;

    $("prevWk").onclick = async ()=>{ state.weekStart=shiftWeek(state.weekStart,-1); state.openDay=null; await loadSheet(); engineerView(); };
    $("nextWk").onclick = async ()=>{ state.weekStart=shiftWeek(state.weekStart, 1); state.openDay=null; await loadSheet(); engineerView(); };

    renderDays(week, locked);
    renderSummary($("summary"), week, s, { engineerActions: true, submitted, locked });
    renderSignoffs($("signoffs"), s, { canSign:false });
  }

  function renderDays(week, locked) {
    const wrap = $("days");
    wrap.innerHTML = "";
    state.sheet.data.days.forEach((day, idx) => {
      const dr = week.dayResults[idx];
      const open = state.openDay === idx;
      const card = document.createElement("div");
      card.className = "day";
      const hoursLabel = dr.hasWork
        ? `${hrs(dr.paidHours)}h${dr.overtimeHours>0?` <span class="${dr.otRate>=2?"ot2":"ot"}">+${hrs(dr.overtimeHours)} OT</span>`:""}`
        : `<small>—</small>`;
      card.innerHTML = `
        <div class="day-head" data-idx="${idx}">
          <span class="dname">${DOW[idx]}</span>
          <small>${prettyDate(day.dateStr)}</small>
          <span class="dtype ${dr.type}">${dr.type==="bankholiday"?"Bank Hol":dr.type[0].toUpperCase()+dr.type.slice(1)}</span>
          <span class="dhours">${hoursLabel}</span>
        </div>
        <div class="day-body" ${open?"":"hidden"}>
          <div class="entries"></div>
          ${locked?"":`<button class="btn secondary small addEntry">+ Add job / time block</button>`}
          ${dr.hasWork?`<div class="entry-mini" style="margin-top:8px">Day span ${Calc.fmtClock(dr.startMin)}–${Calc.fmtClock(dr.finishMin%(24*60))} · lunch −${dr.lunchMin}m · paid ${hrs(dr.paidHours)}h</div>`:""}
          <label class="flagline"><input type="checkbox" class="bhFlag" ${day.flags.bankHoliday?"checked":""} ${locked?"disabled":""}/> Bank holiday (2× pay)</label>
        </div>`;
      wrap.appendChild(card);

      card.querySelector(".day-head").onclick = ()=>{ state.openDay = open?null:idx; renderDays(Calc.computeWeek(state.sheet.data.days), locked); };

      // entries
      const ebox = card.querySelector(".entries");
      (day.entries||[]).forEach((entry, ei)=>{
        ebox.appendChild(entryEl(idx, ei, entry, locked));
      });

      const addBtn = card.querySelector(".addEntry");
      if (addBtn) addBtn.onclick = ()=>{ day.entries.push({start:"",end:"",jobRef:"",notes:""}); state.openDay=idx; persistThenRerender(); };

      const bh = card.querySelector(".bhFlag");
      if (bh) bh.onchange = ()=>{ day.flags.bankHoliday = bh.checked; persistThenRerender(); };
    });
  }

  function entryEl(dayIdx, ei, entry, locked) {
    const dur = Calc.entryMinutes(entry);
    const div = document.createElement("div");
    div.className = "entry";
    div.innerHTML = `
      <div class="grid">
        <div><label>Start</label><input type="time" class="f-start" value="${esc(entry.start)}" ${locked?"disabled":""}></div>
        <div><label>Finish</label><input type="time" class="f-end" value="${esc(entry.end)}" ${locked?"disabled":""}></div>
        <div class="full"><label>Job number / reference</label><input class="f-ref" value="${esc(entry.jobRef)}" placeholder="e.g. 6122 / Beckfoot" ${locked?"disabled":""}></div>
        <div class="full"><label>Notes (optional)</label><input class="f-notes" value="${esc(entry.notes)}" placeholder="e.g. 21 Whisperwood Rd" ${locked?"disabled":""}></div>
      </div>
      <div class="entry-mini">
        ${entry.start&&entry.end?`${hrs(Calc.fmtHrs(dur))}h on this block`:"Enter start & finish"}
        ${locked?"":`· <button class="link-btn del">Remove</button>`}
      </div>`;
    const day = state.sheet.data.days[dayIdx];
    if (!locked) {
      div.querySelector(".f-start").onchange = (e)=>{ entry.start=e.target.value; persistThenRerender(); };
      div.querySelector(".f-end").onchange   = (e)=>{ entry.end=e.target.value; persistThenRerender(); };
      div.querySelector(".f-ref").onchange   = (e)=>{ entry.jobRef=e.target.value; persistThenRerender(false); };
      div.querySelector(".f-notes").onchange = (e)=>{ entry.notes=e.target.value; persistThenRerender(false); };
      div.querySelector(".del").onclick = ()=>{ day.entries.splice(ei,1); persistThenRerender(); };
    }
    return div;
  }

  let saveTimer=null;
  async function persistThenRerender(rerenderDays=true) {
    // debounce-save then refresh the parts that show totals
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async ()=>{ try { await Store.saveWeek(state.sheet); } catch(e){ toast("Save failed: "+e.message,"error"); } }, 400);
    const week = Calc.computeWeek(state.sheet.data.days);
    if (rerenderDays) renderDays(week, state.sheet.status==="signed");
    renderSummary($("summary"), week, state.sheet, { engineerActions:true, submitted: state.sheet.status!=="draft", locked: state.sheet.status==="signed" });
  }

  /* ---------- summary (shared by engineer + review) ---------- */
  function renderSummary(node, week, sheet, opts={}) {
    const t = week.totals;
    const jobRows = week.jobSummary.length
      ? week.jobSummary.map(j=>`<tr><td>${esc(j.ref)}</td><td class="num">${hrs(j.hours)}h</td></tr>`).join("")
      : `<tr><td colspan="2" class="muted">No job time logged yet.</td></tr>`;

    const dayRows = week.dayResults.map((d,i)=>{
      if (!d.hasWork) return `<tr><td>${DOW[i]}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td></tr>`;
      const otCls = d.otRate>=2?"ot2":"ot";
      return `<tr>
        <td>${DOW[i]} <small>${d.type==="bankholiday"?"(BH 2×)":d.type==="sunday"?"(2×)":d.type==="saturday"?"(1.5×)":""}</small></td>
        <td class="num">${Calc.fmtClock(d.startMin)}–${Calc.fmtClock(d.finishMin%(24*60))}</td>
        <td class="num">${hrs(d.paidHours)}</td>
        <td class="num ${d.overtimeHours>0?otCls:""}">${d.overtimeHours>0?hrs(d.overtimeHours):"–"}</td>
      </tr>`;
    }).join("");

    node.innerHTML = `
      <h3>Per day</h3>
      <table>
        <thead><tr><th>Day</th><th class="num">Span</th><th class="num">Paid h</th><th class="num">OT</th></tr></thead>
        <tbody>${dayRows}</tbody>
      </table>

      <h3 style="margin-top:14px">Per job</h3>
      <table>
        <thead><tr><th>Job ref</th><th class="num">Hours</th></tr></thead>
        <tbody>${jobRows}</tbody>
      </table>

      <div class="totals" style="margin-top:14px">
        <div class="stat"><div class="v">${hrs(t.paidHours)}h</div><div class="k">Total paid hours</div></div>
        <div class="stat"><div class="v">${hrs(t.standardHours)}h</div><div class="k">Standard</div></div>
        <div class="stat"><div class="v ot">${hrs(t.overtime15Hours)}h</div><div class="k">Overtime ×1.5</div></div>
        <div class="stat"><div class="v ot2">${hrs(t.overtime2Hours)}h</div><div class="k">Overtime ×2</div></div>
        <div class="stat" style="grid-column:1/-1"><div class="v">${hrs(t.equivalentHours)}h</div><div class="k">Pay-equivalent hours (std + OT×rate)</div></div>
      </div>

      ${opts.engineerActions ? engineerActionsHtml(sheet) : ""}
    `;

    if (opts.engineerActions) {
      const sub = node.querySelector("#submitBtn");
      const wa = node.querySelector("#waBtn");
      if (sub) sub.onclick = async ()=>{
        if (!confirm("Submit this week for sign-off? You can still view it but not edit.")) return;
        try { await Store.submitWeek(sheet); toast("Submitted — your PM/admin can now sign it off."); await loadSheet(); engineerView(); }
        catch(e){ toast(e.message,"error"); }
      };
      if (wa) wa.onclick = ()=> shareWhatsApp(sheet, week);
    }
  }

  function engineerActionsHtml(sheet) {
    const canSubmit = sheet.status === "draft";
    return `
      <button class="btn ${canSubmit?"":"secondary"}" id="submitBtn" ${canSubmit?"":"disabled"}>
        ${canSubmit?"Submit week for sign-off":"Already submitted"}
      </button>
      <button class="btn secondary" id="waBtn">Share summary to WhatsApp</button>
      <p class="fab-note">Submit by ${esc(cfg.reminders.weekdaySubmit)}, or ${esc(cfg.reminders.weekendSubmit)} if you worked the weekend.</p>
    `;
  }

  /* ---------- WhatsApp share ---------- */
  function shareWhatsApp(sheet, week) {
    const t = week.totals;
    const lines = [];
    lines.push(`*${cfg.company.name} — Timesheet*`);
    lines.push(`${sheet.engineer_name} · w/c ${weekLabel(sheet.week_start)}`);
    lines.push("");
    week.dayResults.forEach((d,i)=>{
      if (!d.hasWork) return;
      lines.push(`${DOW[i].slice(0,3)} ${Calc.fmtClock(d.startMin)}–${Calc.fmtClock(d.finishMin%(24*60))} = ${hrs(d.paidHours)}h${d.overtimeHours>0?` (+${hrs(d.overtimeHours)} OT ×${d.otRate})`:""}`);
    });
    lines.push("");
    lines.push("*Jobs:*");
    week.jobSummary.forEach(j=> lines.push(`• ${j.ref}: ${hrs(j.hours)}h`));
    lines.push("");
    lines.push(`Total ${hrs(t.paidHours)}h — Std ${hrs(t.standardHours)}h, OT×1.5 ${hrs(t.overtime15Hours)}h, OT×2 ${hrs(t.overtime2Hours)}h`);
    const url = "https://wa.me/?text=" + encodeURIComponent(lines.join("\n"));
    window.open(url, "_blank");
  }

  /* ---------- sign-offs ---------- */
  function renderSignoffs(node, sheet, opts={}) {
    const list = (sheet.signoffs||[]).map(s=>`
      <div class="signoff"><span class="who">${esc(s.name)}</span>
        <span class="role-badge">${esc(s.role)}</span>
        <small style="margin-left:auto">${new Date(s.at).toLocaleString("en-GB")}</small></div>`).join("");
    node.innerHTML = `
      ${sheet.status==="draft" ? `<p class="muted">Not submitted yet.</p>` : ""}
      ${sheet.status!=="draft" ? `<p><small>Submitted ${sheet.submitted_at?new Date(sheet.submitted_at).toLocaleString("en-GB"):""}</small></p>` : ""}
      ${list || (sheet.status!=="draft" ? `<p class="muted">Awaiting sign-off.</p>` : "")}
      ${opts.canSign ? `<button class="btn success" id="signBtn">Sign off this timesheet</button>` : ""}
    `;
    if (opts.canSign) {
      $("signBtn").onclick = async ()=>{
        if (!confirm(`Sign off ${sheet.engineer_name}'s timesheet for ${weekLabel(sheet.week_start)}?`)) return;
        try { await Store.signWeek(sheet, state.user); await render(); toast("Signed off."); }
        catch(e){ toast(e.message,"error"); }
      };
    }
  }

  /* ================= PM / ADMIN REVIEW ================= */
  let reviewSelected = null;
  async function reviewView() {
    reviewSelected = null;
    el.innerHTML = `
      <div class="card">
        <div class="weeknav">
          <button class="btn secondary small" id="rPrev">‹</button>
          <div class="wk">Week commencing<br><strong>${weekLabel(state.reviewWeek)}</strong></div>
          <button class="btn secondary small" id="rNext">›</button>
        </div>
      </div>
      <div class="card">
        <h2>${state.user.role==="admin"?"All engineers":"Timesheets to review"}</h2>
        <div id="sheetList"><p class="muted">Loading…</p></div>
      </div>
      <div id="reviewDetail"></div>
    `;
    $("rPrev").onclick = ()=>{ state.reviewWeek=shiftWeek(state.reviewWeek,-1); reviewView(); };
    $("rNext").onclick = ()=>{ state.reviewWeek=shiftWeek(state.reviewWeek, 1); reviewView(); };

    let sheets = [];
    try { sheets = await Store.listWeek(state.reviewWeek); }
    catch(e){ $("sheetList").innerHTML = `<p class="banner error">${esc(e.message)}</p>`; return; }

    const box = $("sheetList");
    if (!sheets.length) { box.innerHTML = `<p class="muted">No timesheets for this week.</p>`; return; }
    box.innerHTML = "";
    sheets.forEach(sh=>{
      const wk = Calc.computeWeek(sh.data.days);
      const row = document.createElement("div");
      row.className="sheet-row";
      row.innerHTML = `
        <div>
          <div class="nm">${esc(sh.engineer_name)}</div>
          <small>${wk.jobSummary.map(j=>j.ref).slice(0,4).join(", ")||"no jobs"}</small>
        </div>
        <span class="pill ${sh.status}">${sh.status.toUpperCase()}</span>
        <span class="hr">${hrs(wk.totals.paidHours)}h</span>`;
      row.onclick = ()=> openReview(sh);
      box.appendChild(row);
    });
  }

  function openReview(sheet) {
    const wk = Calc.computeWeek(sheet.data.days);
    const node = $("reviewDetail");
    const canSign = (state.user.role==="pm" || state.user.role==="admin") && sheet.status!=="draft";
    node.innerHTML = `
      <div class="card">
        <h2>${esc(sheet.engineer_name)} <span class="pill ${sheet.status}">${sheet.status.toUpperCase()}</span></h2>
        <small>Week commencing ${weekLabel(sheet.week_start)}</small>
        <div id="rSummary" style="margin-top:10px"></div>
        <button class="btn secondary" id="rWa">Share summary to WhatsApp</button>
      </div>
      <div class="card">
        <h2>Sign-off</h2>
        <div id="rSign"></div>
      </div>`;
    renderSummary($("rSummary"), wk, sheet, {});
    renderSignoffs($("rSign"), sheet, { canSign });
    $("rWa").onclick = ()=> shareWhatsApp(sheet, wk);
    node.scrollIntoView({behavior:"smooth"});
  }

  /* ================= SHELL / ROUTING ================= */
  function navBar() {
    const u = state.user;
    const showReview = u.role==="pm" || u.role==="admin";
    if (!showReview) return "";
    return `<div class="tabs">
      <button id="tabEng" class="${state.view==="engineer"?"active":""}">My timesheet</button>
      <button id="tabRev" class="${state.view==="review"?"active":""}">${u.role==="admin"?"Office (all)":"Review & sign"}</button>
    </div>`;
  }

  async function render() {
    $("logoutBtn").hidden = !state.user;
    if (!state.user) { authView(); return; }

    const isReviewer = state.user.role === "pm" || state.user.role === "admin";
    if (state.view === "review" && isReviewer) {
      await reviewView();
    } else {
      state.view = "engineer";
      await loadSheet();
      engineerView();
    }
    // Views render the whole #app; put the role tabs back on top.
    const nav = navBar();
    if (nav) { $("app").insertAdjacentHTML("afterbegin", nav); wireTabs(); }
  }

  function wireTabs() {
    const e=$("tabEng"), r=$("tabRev");
    if (e) e.onclick=()=>{ state.view="engineer"; render(); };
    if (r) r.onclick=()=>{ state.view="review"; render(); };
  }

  /* ---------- boot ---------- */
  async function init() {
    loadLogo();
    $("logoutBtn").onclick = ()=>{ Store.logout(); state.user=null; render(); };
    try { await Store.ready(); }
    catch(e){ toast(e.message + " Running in local mode.", "error"); }
    render();
  }

  return { init };
})();

document.addEventListener("DOMContentLoaded", App.init);
