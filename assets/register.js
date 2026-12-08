/* Gauge calibration due-date register — pure logic, no DOM, no network.
   Dates are calendar dates as "YYYY-MM-DD" strings, computed in UTC day numbers so
   time zones and DST never shift a due date. Works as a browser global and a
   CommonJS module. */
(function (root) {
  "use strict";

  var DAY_MS = 86400000;
  var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  // ---------- dates ----------
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysInMonth(y, m) { return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }
  function pad(n, w) { return String(n).padStart(w, "0"); }

  // "YYYY-MM-DD" -> {y,m,d}, or null when it is not a real calendar date.
  function parseISO(s) {
    var m = ISO_RE.exec(String(s == null ? "" : s).trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
    return { y: y, m: mo, d: d };
  }
  function fmtISO(p) { return pad(p.y, 4) + "-" + pad(p.m, 2) + "-" + pad(p.d, 2); }
  function dayNum(p) { return Math.round(Date.UTC(p.y, p.m - 1, p.d) / DAY_MS); }
  function fromDayNum(n) {
    var dt = new Date(n * DAY_MS);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
  }
  function isDate(s) { return parseISO(s) !== null; }

  function addDays(iso, n) {
    var p = parseISO(iso);
    return p ? fmtISO(fromDayNum(dayNum(p) + n)) : null;
  }

  // Calendar months; the day is clamped to the end of a shorter month
  // (31 Jan + 1 month = 28/29 Feb), the usual convention for recall intervals.
  function addMonths(iso, n) {
    var p = parseISO(iso);
    if (!p) return null;
    var t = p.y * 12 + (p.m - 1) + n;
    var y = Math.floor(t / 12), m = (t % 12) + 1;
    return fmtISO({ y: y, m: m, d: Math.min(p.d, daysInMonth(y, m)) });
  }

  // Whole days from a to b (b - a). null if either is invalid.
  function daysBetween(a, b) {
    var pa = parseISO(a), pb = parseISO(b);
    return pa && pb ? dayNum(pb) - dayNum(pa) : null;
  }

  // The user's local calendar date (not UTC) — "today" on the shop floor.
  function todayISO(date) {
    var d = date || new Date();
    return fmtISO({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() });
  }

  // Parse a date typed or exported from a spreadsheet in a declared order.
  // fmt: "YMD" | "DMY" | "MDY". Separators - / . are accepted; 2-digit years are refused
  // (ambiguous century). Returns "YYYY-MM-DD" or null.
  function parseDateFmt(s, fmt) {
    var t = String(s == null ? "" : s).trim();
    if (!t) return null;
    var parts = t.split(/[-\/.]/);
    if (parts.length !== 3 || !parts.every(function (x) { return /^\d+$/.test(x); })) return null;
    var y, m, d;
    if (fmt === "DMY") { d = parts[0]; m = parts[1]; y = parts[2]; }
    else if (fmt === "MDY") { m = parts[0]; d = parts[1]; y = parts[2]; }
    else { y = parts[0]; m = parts[1]; d = parts[2]; }
    if (y.length !== 4 || m.length > 2 || d.length > 2) return null;
    var iso = y + "-" + pad(+m, 2) + "-" + pad(+d, 2);
    return isDate(iso) ? iso : null;
  }

  // ---------- frequency ----------
  var UNITS = { M: "month", D: "day" };

  // "6", "M" -> {value:6, unit:"M"}. Accepts month(s)/year(s)/week(s)/day(s) words;
  // years become months and weeks become days. null when invalid.
  function parseFrequency(value, unit) {
    var v = String(value == null ? "" : value).trim();
    if (!/^\d+$/.test(v)) return null;
    var n = parseInt(v, 10);
    var u = String(unit == null || unit === "" ? "M" : unit).trim().toLowerCase();
    if (/^(m|mo|mon|month|months)$/.test(u)) u = "M";
    else if (/^(y|yr|yrs|year|years)$/.test(u)) { u = "M"; n *= 12; }
    else if (/^(w|wk|wks|week|weeks)$/.test(u)) { u = "D"; n *= 7; }
    else if (/^(d|day|days)$/.test(u)) u = "D";
    else return null;
    if (n < 1 || (u === "M" && n > 120) || (u === "D" && n > 3650)) return null;
    return { value: n, unit: u };
  }

  function freqLabel(inst) {
    var n = inst.freqValue, u = UNITS[inst.freqUnit] || "month";
    return n + " " + u + (n === 1 ? "" : "s");
  }

  // ---------- calibration records ----------
  var RESULTS = {
    pass: "Pass — within tolerance as found",
    adjusted: "Out of tolerance as found — adjusted / repaired",
    fail: "Fail — rejected, not restorable"
  };
  var ACCREDITATION = ["", "NABL (ISO/IEC 17025)", "PAB (ISO/IEC 17025)", "Other ISO/IEC 17025", "In-house", "Not accredited"];

  // Latest calibration by date (ties: the one recorded last). null if none.
  function latestCalibration(inst) {
    var best = null;
    (inst.calibrations || []).forEach(function (c) {
      if (!isDate(c.date)) return;
      if (!best || c.date >= best.date) best = c;
    });
    return best;
  }

  function nextDue(inst) {
    var last = latestCalibration(inst);
    if (!last) return null;
    return inst.freqUnit === "D" ? addDays(last.date, inst.freqValue) : addMonths(last.date, inst.freqValue);
  }

  // ISO 9001 7.1.5.2 asks you to decide whether earlier measurements were affected when a
  // gauge is found unfit; any non-pass record without a written assessment is "pending".
  function impactPending(inst) {
    return (inst.calibrations || []).some(function (c) {
      return c.result !== "pass" && !String(c.impactNote || "").trim();
    });
  }

  // ---------- status ----------
  var STATUS = {
    overdue: { label: "Overdue", rank: 0, usable: false },
    "no-record": { label: "No calibration record", rank: 1, usable: false },
    rejected: { label: "Rejected", rank: 2, usable: false },
    "due-soon": { label: "Due soon", rank: 3, usable: true },
    ok: { label: "Calibrated", rank: 4, usable: true },
    "out-of-service": { label: "Out of service", rank: 5, usable: false },
    retired: { label: "Retired", rank: 6, usable: false }
  };

  // status of one instrument on `today` with a due-soon window of `windowDays`.
  // A gauge due today is still "due soon" (usable today); the day after it is overdue.
  function statusOf(inst, today, windowDays) {
    var w = Math.max(0, windowDays | 0);
    var last = latestCalibration(inst);
    var due = nextDue(inst);
    var left = due ? daysBetween(today, due) : null;
    var code;
    if (inst.state === "retired") code = "retired";
    else if (inst.state === "out_of_service") code = "out-of-service";
    else if (!last) code = "no-record";
    else if (last.result === "fail") code = "rejected";
    else if (left < 0) code = "overdue";
    else if (left <= w) code = "due-soon";
    else code = "ok";
    return {
      code: code, label: STATUS[code].label, usable: STATUS[code].usable,
      last: last ? last.date : null, due: due, daysLeft: left, impactPending: impactPending(inst)
    };
  }

  function summarize(list, today, windowDays) {
    var out = { total: list.length, impactPending: 0 };
    Object.keys(STATUS).forEach(function (k) { out[k] = 0; });
    list.forEach(function (inst) {
      var s = statusOf(inst, today, windowDays);
      out[s.code]++;
      if (s.impactPending) out.impactPending++;
    });
    return out;
  }

  // Most urgent first: by status rank, then earliest due date, then code.
  function sortByUrgency(list, today, windowDays) {
    return list.map(function (inst) { return { inst: inst, s: statusOf(inst, today, windowDays) }; })
      .sort(function (a, b) {
        var r = STATUS[a.s.code].rank - STATUS[b.s.code].rank;
        if (r) return r;
        var da = a.s.due || "9999-99-99", db = b.s.due || "9999-99-99";
        if (da !== db) return da < db ? -1 : 1;
        return String(a.inst.code).localeCompare(String(b.inst.code));
      })
      .map(function (x) { return x.inst; });
  }

  // ---------- validation ----------
  function validateInstrument(inst, all) {
    var errs = [];
    var code = String(inst.code || "").trim();
    if (!code) errs.push("Gauge ID is required.");
    else if ((all || []).some(function (o) { return o.id !== inst.id && String(o.code).trim().toLowerCase() === code.toLowerCase(); }))
      errs.push("Gauge ID \"" + code + "\" is already in the register.");
    if (!String(inst.name || "").trim()) errs.push("Instrument description is required.");
    if (!parseFrequency(inst.freqValue, inst.freqUnit))
      errs.push("Calibration frequency must be a whole number from 1 to 120 months or 1 to 3650 days.");
    if (["active", "out_of_service", "retired"].indexOf(inst.state) < 0) errs.push("Unknown instrument state.");
    return errs;
  }

  function validateCalibration(rec, today) {
    var errs = [];
    if (!isDate(rec.date)) errs.push("Calibration date must be a real date.");
    else if (today && rec.date > today) errs.push("Calibration date cannot be in the future.");
    if (!RESULTS[rec.result]) errs.push("Pick a calibration result.");
    return errs;
  }

  // ---------- labels ----------
  // What goes on the printed status tag hung on the gauge.
  function labelFor(inst, today, windowDays) {
    var s = statusOf(inst, today, windowDays);
    var last = latestCalibration(inst);
    var verdict, ok = false;
    if (s.code === "ok" || s.code === "due-soon") { verdict = "CALIBRATED"; ok = true; }
    else if (s.code === "overdue") verdict = "CALIBRATION OVERDUE — DO NOT USE";
    else if (s.code === "rejected") verdict = "REJECTED — DO NOT USE";
    else if (s.code === "no-record") verdict = "NOT CALIBRATED — DO NOT USE";
    else if (s.code === "out-of-service") verdict = "OUT OF SERVICE — DO NOT USE";
    else verdict = "RETIRED — DO NOT USE";
    return {
      code: inst.code, name: inst.name, serial: inst.serial || "", verdict: verdict, ok: ok,
      calDate: last ? last.date : "", due: s.due || "", by: last ? (last.agency || "") : "",
      cert: last ? (last.certNo || "") : ""
    };
  }

  // ---------- ICS (RFC 5545) ----------
  function icsEscape(s) {
    return String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/;/g, "\\;")
      .replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
  }
  function utf8Len(ch) { var c = ch.codePointAt(0); return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }

  // Fold content lines at 75 octets (RFC 5545 3.1) without splitting a UTF-8 character.
  function icsFold(line) {
    var out = [], cur = "", n = 0, limit = 75;
    for (var ch of line) {
      var l = utf8Len(ch);
      if (n + l > limit) { out.push(cur); cur = " "; n = 1; limit = 75; }
      cur += ch; n += l;
    }
    out.push(cur);
    return out.join("\r\n");
  }
  function compact(iso) { return iso.replace(/-/g, ""); }
  function stamp(d) {
    return d.getUTCFullYear() + pad(d.getUTCMonth() + 1, 2) + pad(d.getUTCDate(), 2) + "T" +
      pad(d.getUTCHours(), 2) + pad(d.getUTCMinutes(), 2) + pad(d.getUTCSeconds(), 2) + "Z";
  }

  // One all-day event per in-service instrument on its due date, with a reminder
  // `windowDays` before. UID is stable per instrument + due date so re-importing
  // updates rather than duplicates. Rejected / no-record / out-of-service / retired
  // gauges have no meaningful due date and are left out.
  function buildICS(list, opts) {
    var o = opts || {};
    var w = Math.max(0, o.windowDays | 0);
    var now = o.now || new Date();
    var L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Open MSME//Gauge Calibration Register//EN",
      "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:" + icsEscape(o.calName || "Gauge calibration due dates")];
    var count = 0;
    list.forEach(function (inst) {
      var s = statusOf(inst, o.today || todayISO(now), w);
      if (["ok", "due-soon", "overdue"].indexOf(s.code) < 0) return;
      var last = latestCalibration(inst);
      var desc = [inst.name, inst.serial ? "Serial: " + inst.serial : "", inst.location ? "Location: " + inst.location : "",
        inst.custodian ? "Custodian: " + inst.custodian : "", "Frequency: " + freqLabel(inst),
        "Last calibrated: " + last.date + (last.certNo ? " (cert " + last.certNo + ")" : "")].filter(Boolean).join("\n");
      L.push("BEGIN:VEVENT",
        "UID:" + icsEscape(inst.id + "-" + compact(s.due)) + "@openmsme-gauge-register",
        "DTSTAMP:" + stamp(now),
        "DTSTART;VALUE=DATE:" + compact(s.due),
        "DTEND;VALUE=DATE:" + compact(addDays(s.due, 1)),
        "SUMMARY:" + icsEscape("Calibration due: " + inst.code + " " + inst.name),
        "DESCRIPTION:" + icsEscape(desc),
        "TRANSP:TRANSPARENT");
      if (inst.location) L.push("LOCATION:" + icsEscape(inst.location));
      if (w > 0) L.push("BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-P" + w + "D",
        "DESCRIPTION:" + icsEscape("Calibration due in " + w + " days: " + inst.code), "END:VALARM");
      L.push("END:VEVENT");
      count++;
    });
    L.push("END:VCALENDAR");
    return { text: L.map(icsFold).join("\r\n") + "\r\n", count: count };
  }

  // ---------- CSV (RFC 4180) ----------
  function csvCell(v) {
    var s = String(v == null ? "" : v);
    if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(rows) { return rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n"; }

  function parseCSV(text) {
    var s = String(text || "").replace(/^﻿/, "");
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && s[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += c;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x.trim() !== ""; }); });
  }

  var CSV_HEAD = ["code", "name", "type", "make", "serial", "range", "least_count", "location", "custodian",
    "frequency_value", "frequency_unit", "state", "last_calibrated", "next_due", "days_left", "status",
    "cert_no", "agency", "accreditation", "result", "impact_assessment_pending"];

  // The register as a spreadsheet: one row per instrument with its computed status.
  function registerCSV(list, today, windowDays) {
    var rows = [CSV_HEAD];
    sortByUrgency(list, today, windowDays).forEach(function (inst) {
      var s = statusOf(inst, today, windowDays), last = latestCalibration(inst) || {};
      rows.push([inst.code, inst.name, inst.type, inst.make, inst.serial, inst.range, inst.leastCount, inst.location,
        inst.custodian, inst.freqValue, inst.freqUnit, inst.state, s.last || "", s.due || "",
        s.daysLeft == null ? "" : s.daysLeft, s.label, last.certNo, last.agency, last.accreditation,
        last.result || "", s.impactPending ? "yes" : "no"]);
    });
    return toCSV(rows);
  }

  function makeId() {
    var c = root.crypto;
    if (c && c.randomUUID) return c.randomUUID();
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function blankInstrument() {
    return { id: makeId(), code: "", name: "", type: "", make: "", serial: "", range: "", leastCount: "",
      location: "", custodian: "", freqValue: 12, freqUnit: "M", state: "active", notes: "", calibrations: [] };
  }

  // Header names are matched loosely: "Last Calibrated", "last-calibrated", "LAST_CALIBRATED".
  function norm(h) { return String(h).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""); }
  var ALIASES = {
    code: ["code", "gauge_id", "id", "instrument_id", "id_no"], name: ["name", "description", "instrument"],
    type: ["type"], make: ["make", "manufacturer"], serial: ["serial", "serial_no", "sr_no"], range: ["range"],
    leastCount: ["least_count", "resolution"], location: ["location"], custodian: ["custodian", "owner", "user"],
    freqValue: ["frequency_value", "frequency", "interval"], freqUnit: ["frequency_unit", "unit", "interval_unit"],
    state: ["state"], last: ["last_calibrated", "last_calibration", "calibration_date", "cal_date"],
    certNo: ["cert_no", "certificate_no", "certificate"], agency: ["agency", "lab", "calibrated_by"],
    accreditation: ["accreditation"], result: ["result"], impactNote: ["impact_note", "impact_assessment"]
  };

  // Spreadsheet rows -> instruments. Each row with a last-calibrated date also gets one
  // calibration record. Rows with problems are skipped and reported by line number.
  function importRows(rows, opts) {
    var o = opts || {};
    var out = { instruments: [], errors: [] };
    if (!rows.length) { out.errors.push("The file is empty."); return out; }
    var head = rows[0].map(norm), col = {};
    Object.keys(ALIASES).forEach(function (k) {
      for (var i = 0; i < ALIASES[k].length; i++) {
        var at = head.indexOf(ALIASES[k][i]);
        if (at >= 0) { col[k] = at; break; }
      }
    });
    ["code", "name", "freqValue"].forEach(function (k) {
      if (col[k] == null) out.errors.push("Missing column: " + ALIASES[k][0] + ".");
    });
    if (out.errors.length) return out;
    var existing = (o.existing || []).slice();
    for (var r = 1; r < rows.length; r++) {
      var get = function (k) { return col[k] == null ? "" : String(rows[r][col[k]] == null ? "" : rows[r][col[k]]).trim(); };
      var line = "Row " + (r + 1) + ": ";
      var f = parseFrequency(get("freqValue"), get("freqUnit"));
      var inst = blankInstrument();
      ["code", "name", "type", "make", "serial", "range", "leastCount", "location", "custodian"].forEach(function (k) { inst[k] = get(k); });
      var st = get("state").toLowerCase().replace(/[^a-z]+/g, "_");
      inst.state = st === "" ? "active" : st;
      if (f) { inst.freqValue = f.value; inst.freqUnit = f.unit; } else { inst.freqValue = get("freqValue"); inst.freqUnit = get("freqUnit"); }
      var errs = validateInstrument(inst, existing);
      var lastRaw = get("last");
      if (lastRaw) {
        var date = parseDateFmt(lastRaw, o.dateFmt || "YMD");
        var res = (get("result") || "pass").toLowerCase();
        if (/^(ok|passed|accepted|pass)$/.test(res)) res = "pass";
        else if (/^(adjusted|repaired|oot|out_of_tolerance)$/.test(res.replace(/[^a-z]+/g, "_"))) res = "adjusted";
        else if (/^(fail|failed|rejected|reject)$/.test(res)) res = "fail";
        var rec = { id: makeId(), date: date || "", certNo: get("certNo"), agency: get("agency"),
          accreditation: get("accreditation"), result: res, impactNote: get("impactNote"), attachments: [] };
        if (!date) errs.push("last calibrated date \"" + lastRaw + "\" is not a valid " + (o.dateFmt || "YMD") + " date.");
        else errs = errs.concat(validateCalibration(rec, o.today));
        inst.calibrations.push(rec);
      }
      if (errs.length) { out.errors.push(line + errs.join(" ")); continue; }
      existing.push(inst);
      out.instruments.push(inst);
    }
    return out;
  }

  var api = {
    parseISO: parseISO, isDate: isDate, addDays: addDays, addMonths: addMonths, daysBetween: daysBetween,
    todayISO: todayISO, parseDateFmt: parseDateFmt, parseFrequency: parseFrequency, freqLabel: freqLabel,
    RESULTS: RESULTS, ACCREDITATION: ACCREDITATION, STATUS: STATUS,
    latestCalibration: latestCalibration, nextDue: nextDue, impactPending: impactPending,
    statusOf: statusOf, summarize: summarize, sortByUrgency: sortByUrgency,
    validateInstrument: validateInstrument, validateCalibration: validateCalibration, labelFor: labelFor,
    icsEscape: icsEscape, icsFold: icsFold, buildICS: buildICS,
    toCSV: toCSV, parseCSV: parseCSV, registerCSV: registerCSV, importRows: importRows,
    makeId: makeId, blankInstrument: blankInstrument
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GaugeRegister = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
