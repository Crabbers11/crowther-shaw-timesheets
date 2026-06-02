/* =====================================================================
 * calc.js — the hours / overtime engine.
 *
 * Pay is worked out on the FULL DAY SPAN (first start -> last finish)
 * minus the unpaid lunch, exactly like the paper sheet's "HRS worked"
 * row. The per-job breakdown is separate and is only used to show how
 * the day was split across job references.
 *
 * Worked example from the brief:
 *   Job 6122  08:00–10:00 = 2h
 *   Job 6133  11:00–17:00 = 6h
 *   Day span  08:00–17:00 = 9h  -> minus 30m lunch = 8.5 paid
 *   Standard 8h, so 0.5h overtime @1.5  ✔
 * ===================================================================== */

const Calc = (() => {
  const R = () => window.APP_CONFIG.rules;

  // "08:30" -> minutes since midnight
  function toMin(hhmm) {
    if (!hhmm) return null;
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  }
  function fmtHrs(mins) {
    return Math.round((mins / 60) * 100) / 100; // 2dp hours
  }
  function fmtClock(mins) {
    const h = Math.floor(mins / 60), m = mins % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  // Duration of a single entry, supporting a finish past midnight.
  function entryMinutes(entry) {
    let s = toMin(entry.start), e = toMin(entry.end);
    if (s == null || e == null) return 0;
    if (e <= s) e += 24 * 60; // crossed midnight (e.g. 22:00 -> 01:00)
    return e - s;
  }

  // Decide the kind of day from the date + flags.
  // type: "weekday" | "saturday" | "sunday" | "bankholiday"
  function dayType(dateStr, flags = {}) {
    if (flags.bankHoliday || isBankHoliday(dateStr)) return "bankholiday";
    const dow = new Date(dateStr + "T00:00:00").getDay(); // 0 Sun ... 6 Sat
    if (dow === 0) return "sunday";
    if (dow === 6) return "saturday";
    return "weekday";
  }

  function isBankHoliday(dateStr) {
    return (window.APP_CONFIG.bankHolidays || []).includes(dateStr);
  }

  // Core: work out hours for one day.
  // entries: [{start, end, jobRef, notes}]
  function computeDay(dateStr, entries, flags = {}) {
    const r = R();
    const valid = (entries || []).filter(e => e.start && e.end);
    const type = dayType(dateStr, flags);

    if (valid.length === 0) {
      return {
        dateStr, type,
        hasWork: false,
        startMin: null, finishMin: null,
        spanMin: 0, lunchMin: 0, paidMin: 0,
        standardMin: 0, overtimeMin: 0, otRate: 0,
        paidHours: 0, standardHours: 0, overtimeHours: 0,
        equivalentHours: 0, jobMinutes: {},
      };
    }

    // Day span = earliest start -> latest finish (handle midnight crossings).
    let startMin = Infinity, finishMin = -Infinity;
    valid.forEach(e => {
      let s = toMin(e.start), en = toMin(e.end);
      if (en <= s) en += 24 * 60;
      if (s < startMin) startMin = s;
      if (en > finishMin) finishMin = en;
    });
    let spanMin = finishMin - startMin;

    // Lunch deduction
    const lunchMin = spanMin >= r.lunchThresholdHours * 60 ? r.lunchMinutes : 0;
    const paidMin = Math.max(0, spanMin - lunchMin);

    // Split standard vs overtime depending on day type
    let standardMin = 0, overtimeMin = 0, otRate = 0;
    if (type === "weekday") {
      otRate = r.weekdayOvertimeRate;
      standardMin = Math.min(paidMin, r.standardHours * 60);
      overtimeMin = Math.max(0, paidMin - r.standardHours * 60);
    } else if (type === "saturday") {
      otRate = r.saturdayRate;
      if (r.saturdayHasStandardBand) {
        standardMin = Math.min(paidMin, r.standardHours * 60);
        overtimeMin = Math.max(0, paidMin - r.standardHours * 60);
      } else {
        overtimeMin = paidMin;
      }
    } else if (type === "sunday") {
      otRate = r.sundayRate;
      overtimeMin = paidMin;
    } else { // bankholiday
      otRate = r.bankHolidayRate;
      overtimeMin = paidMin;
    }

    // Pay-equivalent hours (what payroll multiplies by the base rate)
    const equivalentMin = standardMin + overtimeMin * otRate;

    // Per-job minutes (cost allocation — uses actual job durations, not span)
    const jobMinutes = {};
    valid.forEach(e => {
      const ref = (e.jobRef || "Unassigned").trim() || "Unassigned";
      jobMinutes[ref] = (jobMinutes[ref] || 0) + entryMinutes(e);
    });

    return {
      dateStr, type, hasWork: true,
      startMin, finishMin, spanMin, lunchMin, paidMin,
      standardMin, overtimeMin, otRate,
      paidHours: fmtHrs(paidMin),
      standardHours: fmtHrs(standardMin),
      overtimeHours: fmtHrs(overtimeMin),
      equivalentHours: fmtHrs(equivalentMin),
      jobMinutes,
    };
  }

  // Roll a week (array of {dateStr, entries, flags}) into totals.
  function computeWeek(days) {
    const dayResults = days.map(d => computeDay(d.dateStr, d.entries, d.flags));

    const totals = {
      paidHours: 0, standardHours: 0,
      overtime15Hours: 0, overtime2Hours: 0,
      overtimeHours: 0, equivalentHours: 0,
    };
    const jobTotals = {}; // ref -> minutes

    dayResults.forEach(d => {
      totals.paidHours += d.paidHours;
      totals.standardHours += d.standardHours;
      totals.overtimeHours += d.overtimeHours;
      totals.equivalentHours += d.equivalentHours;
      if (d.otRate === 1.5) totals.overtime15Hours += d.overtimeHours;
      if (d.otRate === 2) totals.overtime2Hours += d.overtimeHours;
      Object.entries(d.jobMinutes).forEach(([ref, mins]) => {
        jobTotals[ref] = (jobTotals[ref] || 0) + mins;
      });
    });

    // round totals
    Object.keys(totals).forEach(k => totals[k] = Math.round(totals[k] * 100) / 100);

    const jobSummary = Object.entries(jobTotals)
      .map(([ref, mins]) => ({ ref, hours: fmtHrs(mins) }))
      .sort((a, b) => b.hours - a.hours);

    return { dayResults, totals, jobSummary };
  }

  return { toMin, fmtHrs, fmtClock, entryMinutes, dayType, isBankHoliday, computeDay, computeWeek };
})();

window.Calc = Calc;
