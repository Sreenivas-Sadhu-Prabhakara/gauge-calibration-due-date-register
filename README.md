# Gauge calibration due-date register

A free, browser-only **register of measuring instruments** — micrometers, verniers, plug
and ring gauges, height gauges, CMMs — with calibration frequency, **due alerts**,
**certificate attachments**, printable **calibration-status labels** and an **ICS calendar
export**. Part of the **Open MSME** family of free tools for micro and small businesses in
**India and the Philippines**.

Live: <https://sreenivas-sadhu-prabhakara.github.io/gauge-calibration-due-date-register/>

## What it does

- **Register** each instrument: gauge ID, description, type, make, serial, range, least
  count, location, custodian, calibration frequency (months or days) and state (in service,
  out of service, retired).
- **Record calibrations**: date, certificate number, who calibrated it, lab accreditation
  (NABL / PAB / other ISO/IEC 17025 / in-house), result, and the certificate files (PDF or
  image) themselves.
- **Computes the next due date** = latest calibration date + frequency, and a status for
  every gauge: *Overdue*, *Due soon* (within a window you set, default 30 days), *Calibrated*,
  *Rejected* (latest calibration failed), *No calibration record*, *Out of service*, *Retired*.
  Most urgent first; status tiles and a red banner show what is not fit for use.
- **Impact assessment flag**: a calibration recorded as *out of tolerance as found* or
  *failed* stays flagged "impact assessment pending" until you write down what you checked
  about earlier measurements.
- **Printable status labels** (~63.5 × 38 mm, A4): gauge ID, serial, calibration date, next
  due, calibrated by, certificate number, and a verdict — *CALIBRATED* or a black
  *… — DO NOT USE* band for overdue, rejected, uncalibrated and out-of-service gauges.
- **Calendar export (.ics, RFC 5545)**: one all-day event per in-service gauge on its due
  date with a reminder the due-soon window before. Event UIDs are stable, so re-importing
  updates instead of duplicating in most calendar apps.
- **CSV import** from your existing spreadsheet (you declare the date order: DD/MM/YYYY,
  MM/DD/YYYY or YYYY-MM-DD; bad rows are reported by row number and skipped), **CSV export**
  of the register with computed status, a printable register, and a full **JSON backup /
  restore** including certificate files.

## Who it's for

Any ISO 9001 or IATF 16949 shop — machine shops, auto-component suppliers, fabricators,
food and pharma plants — that keeps gauge due dates in a spreadsheet that never warns anyone,
and wants overdue gauges caught on the shop floor rather than by the auditor.

## Named rules it implements

| Rule | What the tool does about it |
|---|---|
| ISO 9001:2015 clause 7.1.5.2 *Measurement traceability* — equipment calibrated or verified at specified intervals, identified to show its status, and when found unfit, the organisation determines whether previous results were adversely affected | Per-instrument interval and next due date; printable status labels; out-of-tolerance / failed results flagged until an impact assessment is recorded |
| IATF 16949:2016 — calibration / verification records (clause 7.1.5.2.1) | Keeps a dated record per calibration with certificate number, calibrating body, result, as-found out-of-tolerance flag, impact note and the certificate file |
| ISO/IEC 17025 laboratory accreditation (NABL in India, PAB in the Philippines) | Records which accreditation the calibrating lab holds; it does not verify it |
| RFC 5545 (iCalendar) | Calendar export: all-day `VALUE=DATE` events, `VALARM` reminders, escaped text, lines folded at 75 octets |
| RFC 4180 (CSV) | Import/export with quoted fields; exported cells that start with `= + - @` are prefixed to stop spreadsheet formula injection |

Intervals, tolerances and acceptance criteria are **yours** — the tool has no built-in
calibration intervals. Check the current text of ISO 9001, IATF 16949 and your customers'
specific requirements.

## Install and run

Static page, no build step, no dependencies, no network calls:

```sh
python3 -m http.server 8137   # then open http://localhost:8137/
```

Tests (Node 18+) exercise the core logic in `assets/register.js` — date arithmetic, due
dates, status ladder, labels, ICS output, CSV parse/import:

```sh
node --test
```

Data lives only in your browser: the register in `localStorage`, certificate files in
`IndexedDB`. Use **Download backup** regularly and before clearing browser data; a backup
is the only way to move the register to another computer.

## Scope and accuracy

- It is a **register and reminder** tool, not a calibration procedure or a measurement
  system analysis (MSA) tool. It does not compute uncertainty, gauge R&R, or decide pass/fail
  from readings — you enter the result your lab or in-house procedure gave.
- Due dates are calendar arithmetic: monthly intervals landing on a shorter month move to
  its last day (31 Jan + 1 month = 28/29 Feb). A gauge is *due soon* on its due date and
  *overdue* from the next day. "Calibrate before use" instruments are not modelled
  separately — give them a short interval or keep them out of service between uses.
- Alerts appear when you open the page and in your calendar via the .ics export; the page
  itself cannot send email or push notifications (it makes no network calls).
- Single user, single browser. No multi-user sync, audit trail of edits, or electronic
  signatures. Certificate files are limited to 10 MB each and to your browser's storage quota.
- It records a lab's accreditation as you state it; it does not check accreditation scope.

MIT licensed. Part of [Open MSME](https://sreenivas-sadhu-prabhakara.github.io/openmsme/).
