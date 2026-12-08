"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../assets/register.js");

function gauge(over) {
  return Object.assign(G.blankInstrument(), { code: "MIC-001", name: "Outside micrometer 0-25 mm" }, over);
}
function cal(date, result, extra) {
  return Object.assign({ id: G.makeId(), date, result: result || "pass", certNo: "", agency: "", impactNote: "", attachments: [] }, extra);
}

test("dates: validity, leap years, day arithmetic", () => {
  assert.equal(G.isDate("2024-02-29"), true);
  assert.equal(G.isDate("2025-02-29"), false);
  assert.equal(G.isDate("2025-13-01"), false);
  assert.equal(G.isDate("25-01-01"), false);
  assert.equal(G.addDays("2025-12-31", 1), "2026-01-01");
  assert.equal(G.addDays("2024-02-28", 1), "2024-02-29");
  assert.equal(G.addDays("2025-03-30", 1), "2025-03-31"); // no DST drift
  assert.equal(G.daysBetween("2025-01-01", "2026-01-01"), 365);
  assert.equal(G.daysBetween("2026-01-10", "2026-01-01"), -9);
  assert.equal(G.daysBetween("bad", "2026-01-01"), null);
});

test("addMonths clamps to month end", () => {
  assert.equal(G.addMonths("2025-01-31", 1), "2025-02-28");
  assert.equal(G.addMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(G.addMonths("2025-08-31", 6), "2026-02-28");
  assert.equal(G.addMonths("2025-11-15", 12), "2026-11-15");
  assert.equal(G.addMonths("2025-11-15", 3), "2026-02-15");
});

test("parseDateFmt reads spreadsheet dates in a declared order", () => {
  assert.equal(G.parseDateFmt("05/03/2025", "DMY"), "2025-03-05");
  assert.equal(G.parseDateFmt("05/03/2025", "MDY"), "2025-05-03");
  assert.equal(G.parseDateFmt("2025.3.5", "YMD"), "2025-03-05");
  assert.equal(G.parseDateFmt("31/02/2025", "DMY"), null);
  assert.equal(G.parseDateFmt("05/03/25", "DMY"), null); // 2-digit year refused
  assert.equal(G.parseDateFmt("", "DMY"), null);
});

test("parseFrequency normalises units", () => {
  assert.deepEqual(G.parseFrequency("6", "M"), { value: 6, unit: "M" });
  assert.deepEqual(G.parseFrequency("1", "year"), { value: 12, unit: "M" });
  assert.deepEqual(G.parseFrequency("2", "weeks"), { value: 14, unit: "D" });
  assert.deepEqual(G.parseFrequency("90", "days"), { value: 90, unit: "D" });
  assert.deepEqual(G.parseFrequency("12", ""), { value: 12, unit: "M" });
  assert.equal(G.parseFrequency("0", "M"), null);
  assert.equal(G.parseFrequency("1.5", "M"), null);
  assert.equal(G.parseFrequency("121", "M"), null);
  assert.equal(G.parseFrequency("6", "fortnight"), null);
});

test("next due comes from the latest calibration and the frequency", () => {
  const g = gauge({ freqValue: 12, freqUnit: "M", calibrations: [cal("2025-06-10"), cal("2024-06-01")] });
  assert.equal(G.latestCalibration(g).date, "2025-06-10");
  assert.equal(G.nextDue(g), "2026-06-10");
  const d = gauge({ freqValue: 90, freqUnit: "D", calibrations: [cal("2025-01-01")] });
  assert.equal(G.nextDue(d), "2025-04-01");
  assert.equal(G.nextDue(gauge()), null);
});

test("status ladder: ok, due soon, due today, overdue", () => {
  const g = gauge({ freqValue: 6, freqUnit: "M", calibrations: [cal("2025-06-15")] }); // due 2025-12-15
  assert.equal(G.statusOf(g, "2025-10-01", 30).code, "ok");
  assert.equal(G.statusOf(g, "2025-11-15", 30).code, "due-soon");
  const today = G.statusOf(g, "2025-12-15", 30);
  assert.equal(today.code, "due-soon");
  assert.equal(today.daysLeft, 0);
  assert.equal(today.usable, true);
  const late = G.statusOf(g, "2025-12-16", 30);
  assert.equal(late.code, "overdue");
  assert.equal(late.daysLeft, -1);
  assert.equal(late.usable, false);
});

test("status: rejected, no record, out of service and retired take precedence", () => {
  assert.equal(G.statusOf(gauge(), "2025-01-01", 30).code, "no-record");
  const failed = gauge({ calibrations: [cal("2024-01-01"), cal("2025-01-01", "fail")] });
  assert.equal(G.statusOf(failed, "2025-02-01", 30).code, "rejected");
  // A later pass after a fail clears the rejection.
  failed.calibrations.push(cal("2025-01-20", "pass"));
  assert.equal(G.statusOf(failed, "2025-02-01", 30).code, "ok");
  const oos = gauge({ state: "out_of_service", calibrations: [cal("2020-01-01")] });
  assert.equal(G.statusOf(oos, "2025-02-01", 30).code, "out-of-service");
  const ret = gauge({ state: "retired" });
  assert.equal(G.statusOf(ret, "2025-02-01", 30).code, "retired");
});

test("impact assessment is pending for out-of-tolerance records without a note", () => {
  const g = gauge({ calibrations: [cal("2025-01-01", "adjusted")] });
  assert.equal(G.impactPending(g), true);
  g.calibrations[0].impactNote = "Re-checked lots 41-44 with CMM, all within drawing.";
  assert.equal(G.impactPending(g), false);
  assert.equal(G.statusOf(g, "2025-02-01", 30).code, "ok"); // adjusted gauge is usable again
});

test("summarize and sortByUrgency", () => {
  const list = [
    gauge({ code: "A", calibrations: [cal("2025-06-01")] }), // ok (due 2026-06-01)
    gauge({ code: "B", calibrations: [cal("2024-01-01")] }), // overdue
    gauge({ code: "C" }), // no record
    gauge({ code: "D", calibrations: [cal("2024-12-20", "adjusted")] }), // due soon, impact pending
    gauge({ code: "E", state: "retired" })
  ];
  const s = G.summarize(list, "2025-12-01", 30);
  assert.equal(s.total, 5);
  assert.equal(s.ok, 1);
  assert.equal(s.overdue, 1);
  assert.equal(s["no-record"], 1);
  assert.equal(s["due-soon"], 1);
  assert.equal(s.retired, 1);
  assert.equal(s.impactPending, 1);
  assert.deepEqual(G.sortByUrgency(list, "2025-12-01", 30).map((g) => g.code), ["B", "C", "D", "A", "E"]);
});

test("validation", () => {
  const a = gauge({ code: "VC-01", name: "Vernier caliper" });
  assert.deepEqual(G.validateInstrument(a, [a]), []);
  const dup = gauge({ code: "vc-01", name: "Another" });
  assert.match(G.validateInstrument(dup, [a]).join(), /already in the register/);
  const bad = gauge({ code: "", name: "", freqValue: 0 });
  assert.equal(G.validateInstrument(bad, []).length, 3);
  assert.deepEqual(G.validateCalibration(cal("2025-01-01"), "2025-06-01"), []);
  assert.match(G.validateCalibration(cal("2025-07-01"), "2025-06-01").join(), /future/);
  assert.match(G.validateCalibration(cal("2025-01-01", "maybe"), "2025-06-01").join(), /result/);
});

test("labels say DO NOT USE unless the gauge is in calibration", () => {
  const g = gauge({ serial: "SN9", calibrations: [cal("2025-06-15", "pass", { agency: "ABC Metrology", certNo: "C-77" })] });
  const ok = G.labelFor(g, "2025-07-01", 30);
  assert.equal(ok.ok, true);
  assert.equal(ok.verdict, "CALIBRATED");
  assert.equal(ok.calDate, "2025-06-15");
  assert.equal(ok.due, "2026-06-15");
  assert.equal(ok.by, "ABC Metrology");
  assert.equal(ok.cert, "C-77");
  const late = G.labelFor(g, "2026-06-16", 30);
  assert.equal(late.ok, false);
  assert.match(late.verdict, /OVERDUE/);
  assert.match(G.labelFor(gauge(), "2025-01-01", 30).verdict, /NOT CALIBRATED/);
});

test("ICS escape and folding at 75 octets without splitting characters", () => {
  assert.equal(G.icsEscape("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne");
  const long = "SUMMARY:" + "x".repeat(200);
  const folded = G.icsFold(long).split("\r\n");
  assert.ok(folded.every((l) => Buffer.byteLength(l) <= 75));
  assert.equal(folded.map((l, i) => (i ? l.slice(1) : l)).join(""), long);
  const uni = "DESCRIPTION:" + "₹".repeat(60);
  const f2 = G.icsFold(uni).split("\r\n");
  assert.ok(f2.every((l) => Buffer.byteLength(l) <= 75));
  assert.equal(f2.map((l, i) => (i ? l.slice(1) : l)).join(""), uni);
});

test("buildICS emits one all-day event per in-service gauge with a reminder", () => {
  const list = [
    gauge({ id: "g1", code: "PG-10", name: "Plug gauge Ø10 H7", location: "QC lab, rack 2", calibrations: [cal("2025-03-31", "pass", { certNo: "N-1" })] }),
    gauge({ id: "g2", code: "X", name: "No record" }),
    gauge({ id: "g3", code: "R", name: "Retired", state: "retired", calibrations: [cal("2025-01-01")] })
  ];
  const { text, count } = G.buildICS(list, { today: "2025-06-01", windowDays: 14, now: new Date(Date.UTC(2025, 5, 1, 8, 30, 0)) });
  assert.equal(count, 1);
  assert.ok(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(text.endsWith("END:VCALENDAR\r\n"));
  assert.match(text, /DTSTART;VALUE=DATE:20260331\r\n/);
  assert.match(text, /DTEND;VALUE=DATE:20260401\r\n/);
  assert.match(text, /UID:g1-20260331@openmsme-gauge-register/);
  assert.match(text, /DTSTAMP:20250601T083000Z/);
  assert.match(text, /TRIGGER:-P14D/);
  assert.match(text, /LOCATION:QC lab\\, rack 2/);
  assert.equal((text.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.ok(text.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
  assert.doesNotMatch(G.buildICS(list, { today: "2025-06-01", windowDays: 0 }).text, /VALARM/);
});

test("CSV round-trip with quotes, commas, newlines and BOM", () => {
  const rows = [["code", "name"], ["A,1", 'He said "hi"'], ["B", "two\nlines"]];
  assert.deepEqual(G.parseCSV("﻿" + G.toCSV(rows)), rows);
  assert.deepEqual(G.parseCSV("a,b\n\n1,2"), [["a", "b"], ["1", "2"]]);
  assert.equal(G.toCSV([["=SUM(A1)", -5]]), "'=SUM(A1),-5\r\n");
});

test("registerCSV lists computed status per gauge", () => {
  const list = [gauge({ code: "B", calibrations: [cal("2024-01-01")] }), gauge({ code: "A", calibrations: [cal("2025-06-01")] })];
  const rows = G.parseCSV(G.registerCSV(list, "2025-12-01", 30));
  assert.equal(rows[0][0], "code");
  const h = rows[0];
  assert.equal(rows[1][0], "B");
  assert.equal(rows[1][h.indexOf("status")], "Overdue");
  assert.equal(rows[1][h.indexOf("next_due")], "2025-01-01");
  assert.equal(rows[1][h.indexOf("days_left")], "-334");
  assert.equal(rows[2][h.indexOf("status")], "Calibrated");
});

test("importRows maps a spreadsheet into the register", () => {
  const csv = [
    "Gauge ID,Description,Location,Frequency,Unit,Last Calibrated,Cert No,Lab,Result",
    "MIC-001,Outside micrometer 0-25,QC,1,year,15/04/2025,C-1,ABC Labs,Pass",
    "VC-002,Vernier caliper 150,Line 2,6,months,31/02/2025,,,",
    "PG-003,Plug gauge,QC,90,days,,,,",
    "MIC-001,Duplicate,QC,1,year,,,,",
    "HG-004,Height gauge,QC,6,M,01/03/2025,C-9,In-house,adjusted"
  ].join("\n");
  const res = G.importRows(G.parseCSV(csv), { dateFmt: "DMY", today: "2025-06-01" });
  assert.deepEqual(res.instruments.map((i) => i.code), ["MIC-001", "PG-003", "HG-004"]);
  assert.equal(res.errors.length, 2);
  assert.match(res.errors[0], /^Row 3: .*not a valid DMY date/);
  assert.match(res.errors[1], /^Row 5: .*already in the register/);
  const mic = res.instruments[0];
  assert.equal(mic.freqValue, 12);
  assert.equal(mic.freqUnit, "M");
  assert.equal(mic.calibrations[0].date, "2025-04-15");
  assert.equal(mic.calibrations[0].agency, "ABC Labs");
  assert.equal(G.nextDue(mic), "2026-04-15");
  assert.equal(res.instruments[1].calibrations.length, 0);
  assert.equal(res.instruments[2].calibrations[0].result, "adjusted");
  assert.equal(G.impactPending(res.instruments[2]), true);
});

test("importRows rejects a file without required columns and respects existing codes", () => {
  assert.match(G.importRows(G.parseCSV("code,name\nA,B"), {}).errors.join(), /frequency_value/);
  const existing = [gauge({ code: "A1" })];
  const res = G.importRows(G.parseCSV("code,name,frequency_value\na1,x,12\nA2,y,12"), { existing });
  assert.deepEqual(res.instruments.map((i) => i.code), ["A2"]);
});
