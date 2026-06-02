/* =====================================================================
 * Crowther & Shaw — Engineer Timesheet
 * config.js  —  all the bits you might want to change live here.
 * ===================================================================== */

window.APP_CONFIG = {
  company: {
    name: "Crowther & Shaw",
    // Drop your logo file into  assets/  and put the filename here.
    // (PNG or SVG both work.)  Until you do, a placeholder is shown.
    logo: "assets/logo.png",
    logoFallback: "assets/logo-placeholder.svg",
  },

  // ---- Pay rules ---------------------------------------------------
  // Standard day is 08:00 -> 16:30 with a 30 min unpaid lunch = 8 paid hours.
  rules: {
    standardHours: 8,          // paid standard hours in a normal weekday
    standardStart: "08:00",
    standardFinish: "16:30",
    lunchMinutes: 30,          // unpaid lunch deducted from the day span
    lunchThresholdHours: 6,    // only deduct lunch if the day span is at least this long

    // Overtime multipliers
    weekdayOvertimeRate: 1.5,  // Mon–Fri hours beyond standard
    saturdayRate: 1.5,         // all Saturday hours treated as overtime
    sundayRate: 2.0,           // all Sunday hours
    bankHolidayRate: 2.0,      // all bank-holiday hours

    // Should Saturday have its own 8h standard band, or is every Sat hour OT?
    // Default: every Saturday hour is overtime (typical for site work).
    saturdayHasStandardBand: false,
  },

  // ---- Reminders (shown in-app + used for WhatsApp reminder text) ---
  reminders: {
    weekdaySubmit: "Friday afternoon",
    weekendSubmit: "before 10pm on Sunday",
  },

  // UK bank holidays — add/adjust as needed (YYYY-MM-DD).
  bankHolidays: [
    "2025-01-01", "2025-04-18", "2025-04-21", "2025-05-05",
    "2025-05-26", "2025-08-25", "2025-12-25", "2025-12-26",
    "2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04",
    "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-28",
  ],

  // Backend is the bundled API + Postgres (see server.js). No client config needed.
};
