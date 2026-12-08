/* Gauge calibration register — browser UI. Register in localStorage, certificate files
   in IndexedDB. Nothing leaves the browser. All user text is set via textContent. */
(function () {
  "use strict";
  var G = window.GaugeRegister;
  var KEY = "omsme-gauge-register-v1";
  var MAX_FILE = 10 * 1024 * 1024;
  var $ = function (id) { return document.getElementById(id); };

  // ---------- state ----------
  var state = load();
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && Array.isArray(s.instruments)) return { settings: Object.assign({ windowDays: 30, shop: "" }, s.settings), instruments: s.instruments };
    } catch (e) { /* corrupt or blocked storage: start empty */ }
    return { settings: { windowDays: 30, shop: "" }, instruments: [] };
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { window.alert("Could not save to this browser's storage (" + e.name + "). Download a backup now."); }
  }
  function today() { return G.todayISO(); }
  function win() { return state.settings.windowDays; }
  function byId(id) { return state.instruments.find(function (i) { return i.id === id; }); }

  // ---------- certificate files (IndexedDB) ----------
  var dbp = null;
  function db() {
    if (!dbp) dbp = new Promise(function (res, rej) {
      var r = indexedDB.open("omsme-gauge-certificates", 1);
      r.onupgradeneeded = function () { r.result.createObjectStore("files", { keyPath: "id" }); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction("files", mode), st = t.objectStore("files"), out = fn(st);
        t.oncomplete = function () { res(out && "result" in out ? out.result : undefined); };
        t.onerror = function () { rej(t.error); };
        t.onabort = function () { rej(t.error || new Error("aborted")); };
      });
    });
  }
  var files = {
    put: function (rec) { return tx("readwrite", function (s) { s.put(rec); }); },
    get: function (id) { return tx("readonly", function (s) { return s.get(id); }); },
    del: function (ids) { return tx("readwrite", function (s) { ids.forEach(function (id) { s.delete(id); }); }); },
    all: function () { return tx("readonly", function (s) { return s.getAll(); }); },
    clear: function () { return tx("readwrite", function (s) { s.clear(); }); }
  };
  function attIds(inst) {
    return (inst.calibrations || []).reduce(function (a, c) { return a.concat((c.attachments || []).map(function (x) { return x.id; })); }, []);
  }

  // ---------- helpers ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function fmtDate(iso) {
    var p = G.parseISO(iso);
    if (!p) return "—";
    return new Date(Date.UTC(p.y, p.m - 1, p.d)).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  }
  function download(name, text, type) {
    var url = URL.createObjectURL(new Blob([text], { type: type }));
    var a = el("a"); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function badge(s) {
    var b = el("span", "badge st-" + s.code, s.label);
    return b;
  }

  // ---------- render ----------
  var TILES = [["overdue", "Overdue"], ["due-soon", "Due soon"], ["no-record", "No record"], ["rejected", "Rejected"], ["ok", "Calibrated"], ["out-of-service", "Out of service"]];
  var selected = {};

  function matches(inst, s, f, q) {
    if (f === "all") { /* everything */ }
    else if (f === "") { if (s.code === "retired") return false; }
    else if (f === "attention") { if (!(s.code === "overdue" || s.code === "due-soon" || s.code === "no-record" || s.code === "rejected" || s.impactPending)) return false; }
    else if (f === "impact") { if (!s.impactPending) return false; }
    else if (s.code !== f) return false;
    if (!q) return true;
    return [inst.code, inst.name, inst.serial, inst.location, inst.custodian, inst.type, inst.make].join(" ").toLowerCase().indexOf(q) >= 0;
  }

  function visible() {
    var t = today(), f = $("filter").value, q = $("q").value.trim().toLowerCase();
    return G.sortByUrgency(state.instruments, t, win()).filter(function (inst) { return matches(inst, G.statusOf(inst, t, win()), f, q); });
  }

  function render() {
    var t = today(), sum = G.summarize(state.instruments, t, win());
    var tiles = $("tiles"); tiles.textContent = "";
    TILES.forEach(function (x) {
      var b = el("button", "tile st-" + x[0]); b.type = "button";
      b.appendChild(el("span", "n", String(sum[x[0]])));
      b.appendChild(el("span", "k", x[1]));
      b.addEventListener("click", function () { $("filter").value = x[0]; render(); });
      tiles.appendChild(b);
    });
    var bad = sum.overdue + sum["no-record"] + sum.rejected;
    var al = $("alert"), msgs = [];
    if (bad) msgs.push(bad + " instrument" + (bad === 1 ? " is" : "s are") + " not fit for use (overdue, rejected or never calibrated) — quarantine or recalibrate.");
    if (sum.impactPending) msgs.push(sum.impactPending + " out-of-tolerance finding" + (sum.impactPending === 1 ? " has" : "s have") + " no impact assessment recorded.");
    al.hidden = !msgs.length; al.textContent = msgs.join(" ");

    var rows = $("rows"); rows.textContent = "";
    var list = visible();
    list.forEach(function (inst) {
      var s = G.statusOf(inst, t, win());
      var tr = el("tr", "st-row-" + s.code);
      var cb = el("input"); cb.type = "checkbox"; cb.checked = !!selected[inst.id];
      cb.setAttribute("aria-label", "Select " + inst.code + " for labels");
      cb.addEventListener("change", function () { if (cb.checked) selected[inst.id] = true; else delete selected[inst.id]; });
      var td0 = el("td", "sel"); td0.appendChild(cb); tr.appendChild(td0);
      tr.appendChild(el("td", "code", inst.code));
      var nm = el("td"); nm.appendChild(el("div", null, inst.name));
      var meta = [inst.serial && "S/N " + inst.serial, inst.range, inst.custodian].filter(Boolean).join(" · ");
      if (meta) nm.appendChild(el("div", "fine", meta));
      tr.appendChild(nm);
      tr.appendChild(el("td", null, inst.location || "—"));
      tr.appendChild(el("td", "nowrap", G.freqLabel(inst)));
      tr.appendChild(el("td", "nowrap", fmtDate(s.last)));
      tr.appendChild(el("td", "nowrap", fmtDate(s.due)));
      tr.appendChild(el("td", "num", s.daysLeft == null ? "—" : String(s.daysLeft)));
      var st = el("td"); st.appendChild(badge(s));
      if (s.impactPending) st.appendChild(el("div", "flag", "Impact assessment pending"));
      tr.appendChild(st);
      var act = el("td", "acts noprint");
      var e1 = el("button", "btn ghost small", "Open"); e1.type = "button";
      e1.setAttribute("aria-label", "Open " + inst.code);
      e1.addEventListener("click", function () { openInst(inst.id); });
      var e2 = el("button", "btn ghost small", "Calibrate"); e2.type = "button";
      e2.setAttribute("aria-label", "Record calibration for " + inst.code);
      e2.addEventListener("click", function () { openCal(inst.id); });
      act.appendChild(e1); act.appendChild(e2); tr.appendChild(act);
      rows.appendChild(tr);
    });
    $("sel-all").checked = list.length > 0 && list.every(function (i) { return selected[i.id]; });
    $("empty").hidden = state.instruments.length > 0;
    $("window").value = win();
    $("shop").value = state.settings.shop;
  }

  // ---------- instrument dialog ----------
  var FIELDS = ["code", "name", "type", "make", "serial", "range", "leastCount", "location", "custodian", "freqValue", "freqUnit", "state", "notes"];
  var editing = null;

  function openInst(id) {
    var inst = id ? byId(id) : G.blankInstrument();
    editing = { id: inst.id, isNew: !id };
    FIELDS.forEach(function (k) { $("i-" + k).value = inst[k] == null ? "" : inst[k]; });
    $("dlg-inst-title").textContent = id ? inst.code + " — " + inst.name : "Add instrument";
    $("i-errors").textContent = "";
    $("i-delete").hidden = !id;
    $("history-wrap").hidden = !id;
    if (id) renderHistory(inst);
    $("dlg-inst").showModal();
  }

  function renderHistory(inst) {
    var body = $("hist-rows"); body.textContent = "";
    var recs = (inst.calibrations || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    if (!recs.length) {
      var tr0 = el("tr"), td = el("td", "fine", "No calibrations recorded yet."); td.colSpan = 7; tr0.appendChild(td); body.appendChild(tr0);
    }
    recs.forEach(function (c) {
      var tr = el("tr");
      tr.appendChild(el("td", "nowrap", fmtDate(c.date)));
      tr.appendChild(el("td", "res-" + c.result, (G.RESULTS[c.result] || c.result).split(" — ")[0]));
      tr.appendChild(el("td", null, c.certNo || "—"));
      tr.appendChild(el("td", null, [c.agency, c.accreditation].filter(Boolean).join(" · ") || "—"));
      var ft = el("td");
      (c.attachments || []).forEach(function (a) {
        var b = el("button", "linkbtn", a.name); b.type = "button";
        b.addEventListener("click", function () { openFile(a); });
        ft.appendChild(b); ft.appendChild(el("br"));
      });
      if (!(c.attachments || []).length) ft.textContent = "—";
      tr.appendChild(ft);
      var it = el("td");
      if (c.result === "pass") it.textContent = "—";
      else if (String(c.impactNote || "").trim()) it.textContent = c.impactNote;
      else {
        it.appendChild(el("span", "flag", "Pending "));
        var w = el("button", "linkbtn", "Record"); w.type = "button";
        w.addEventListener("click", function () { recordImpact(inst.id, c.id); });
        it.appendChild(w);
      }
      tr.appendChild(it);
      var dt = el("td");
      var del = el("button", "btn ghost small", "Delete"); del.type = "button";
      del.setAttribute("aria-label", "Delete calibration of " + c.date);
      del.addEventListener("click", function () { deleteCal(inst.id, c.id); });
      dt.appendChild(del); tr.appendChild(dt);
      body.appendChild(tr);
    });
  }

  function saveInst(ev) {
    ev.preventDefault();
    var cur = editing.isNew ? G.blankInstrument() : byId(editing.id);
    var draft = Object.assign({}, cur, { id: editing.id });
    FIELDS.forEach(function (k) { draft[k] = $("i-" + k).value.trim(); });
    var f = G.parseFrequency(draft.freqValue, draft.freqUnit);
    if (f) { draft.freqValue = f.value; draft.freqUnit = f.unit; }
    var errs = G.validateInstrument(draft, state.instruments);
    if (errs.length) { $("i-errors").textContent = errs.join(" "); return; }
    if (editing.isNew) state.instruments.push(draft);
    else state.instruments[state.instruments.indexOf(cur)] = draft;
    save(); render();
    var wasNew = editing.isNew;
    $("dlg-inst").close();
    if (wasNew && window.confirm("Saved. Record its latest calibration now?")) openCal(draft.id);
  }

  function deleteInst() {
    var inst = byId(editing.id);
    if (!window.confirm("Delete " + inst.code + " and all its calibration records and certificate files? Consider marking it Retired instead to keep the history.")) return;
    var ids = attIds(inst);
    state.instruments = state.instruments.filter(function (i) { return i !== inst; });
    delete selected[inst.id];
    save(); render(); $("dlg-inst").close();
    if (ids.length) files.del(ids).catch(function () { /* orphan files are harmless */ });
  }

  // ---------- calibration dialog ----------
  var calFor = null;
  function openCal(id) {
    var inst = byId(id);
    calFor = id;
    $("c-for").textContent = inst.code + " — " + inst.name;
    ["c-certNo", "c-agency", "c-impactNote"].forEach(function (k) { $(k).value = ""; });
    var last = G.latestCalibration(inst);
    $("c-agency").value = last ? last.agency || "" : "";
    $("c-accreditation").value = last ? last.accreditation || "" : "";
    $("c-date").value = today(); $("c-date").max = today();
    $("c-result").value = "pass"; $("c-files").value = "";
    $("c-errors").textContent = "";
    toggleImpact();
    $("dlg-cal").showModal();
  }
  function toggleImpact() { $("c-impact-wrap").hidden = $("c-result").value === "pass"; }

  function saveCal(ev) {
    ev.preventDefault();
    var inst = byId(calFor);
    var rec = { id: G.makeId(), date: $("c-date").value, certNo: $("c-certNo").value.trim(), agency: $("c-agency").value.trim(),
      accreditation: $("c-accreditation").value, result: $("c-result").value,
      impactNote: $("c-result").value === "pass" ? "" : $("c-impactNote").value.trim(), attachments: [] };
    var errs = G.validateCalibration(rec, today());
    var picked = Array.prototype.slice.call($("c-files").files || []);
    picked.forEach(function (f) { if (f.size > MAX_FILE) errs.push(f.name + " is over 10 MB."); });
    if (errs.length) { $("c-errors").textContent = errs.join(" "); return; }
    var stored = picked.map(function (f) {
      var meta = { id: G.makeId(), name: f.name, type: f.type || "application/octet-stream", size: f.size };
      return files.put({ id: meta.id, name: meta.name, type: meta.type, blob: f }).then(function () { return meta; });
    });
    Promise.all(stored).then(function (metas) {
      rec.attachments = metas;
      inst.calibrations = (inst.calibrations || []).concat([rec]);
      save(); render();
      $("dlg-cal").close();
      if ($("dlg-inst").open && editing && editing.id === inst.id) renderHistory(inst);
    }).catch(function (e) {
      $("c-errors").textContent = "Could not store the certificate file in this browser (" + (e && e.name || "error") + "). The calibration was not saved.";
    });
  }

  function deleteCal(instId, calId) {
    var inst = byId(instId), c = inst.calibrations.find(function (x) { return x.id === calId; });
    if (!window.confirm("Delete the calibration of " + c.date + " and its certificate files?")) return;
    inst.calibrations = inst.calibrations.filter(function (x) { return x !== c; });
    save(); render(); renderHistory(inst);
    var ids = (c.attachments || []).map(function (a) { return a.id; });
    if (ids.length) files.del(ids).catch(function () {});
  }

  function recordImpact(instId, calId) {
    var inst = byId(instId), c = inst.calibrations.find(function (x) { return x.id === calId; });
    var note = window.prompt("Impact on earlier measurements for the " + c.date + " finding (what was checked, and the outcome):", "");
    if (note == null || !note.trim()) return;
    c.impactNote = note.trim().slice(0, 1000);
    save(); render(); renderHistory(inst);
  }

  function openFile(a) {
    files.get(a.id).then(function (rec) {
      if (!rec) { window.alert("This certificate file is not in this browser. Restore the backup that contains it."); return; }
      var url = URL.createObjectURL(rec.blob);
      var link = el("a"); link.href = url; link.download = rec.name;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
    }).catch(function () { window.alert("Could not read the certificate file from browser storage."); });
  }

  // ---------- labels ----------
  function printLabels() {
    var list = visible().filter(function (i) { return selected[i.id]; });
    if (!list.length) list = visible();
    if (!list.length) { window.alert("No instruments to label."); return; }
    var sheet = $("label-sheet"); sheet.textContent = "";
    list.forEach(function (inst) {
      var L = G.labelFor(inst, today(), win());
      var d = el("div", "label " + (L.ok ? "ok" : "bad"));
      if (state.settings.shop) d.appendChild(el("div", "l-shop", state.settings.shop));
      d.appendChild(el("div", "l-verdict", L.verdict));
      d.appendChild(el("div", "l-id", L.code + (L.serial ? "  ·  S/N " + L.serial : "")));
      d.appendChild(el("div", "l-name", L.name));
      var g = el("dl");
      [["Cal. date", L.calDate ? fmtDate(L.calDate) : "—"], ["Next due", L.due ? fmtDate(L.due) : "—"], ["Cal. by", L.by || "—"], ["Cert.", L.cert || "—"]]
        .forEach(function (p) { g.appendChild(el("dt", null, p[0])); g.appendChild(el("dd", null, p[1])); });
      d.appendChild(g);
      sheet.appendChild(d);
    });
    document.body.classList.add("printing-labels");
    window.print();
  }
  window.addEventListener("afterprint", function () { document.body.classList.remove("printing-labels"); });

  // ---------- exports / imports ----------
  function exportICS() {
    var r = G.buildICS(state.instruments, { today: today(), windowDays: win(), calName: (state.settings.shop ? state.settings.shop + " — " : "") + "Gauge calibration due dates" });
    if (!r.count) { window.alert("No in-service instrument has a due date yet. Record a calibration first."); return; }
    download("gauge-calibration-due-" + today() + ".ics", r.text, "text/calendar");
  }
  function exportCSV() {
    download("gauge-calibration-register-" + today() + ".csv", "﻿" + G.registerCSV(state.instruments, today(), win()), "text/csv");
  }

  function importCSV() {
    var f = $("csv-in").files[0];
    if (!f) return;
    f.text().then(function (text) {
      var res = G.importRows(G.parseCSV(text), { dateFmt: $("datefmt").value, today: today(), existing: state.instruments });
      var msg = res.instruments.length + " instrument" + (res.instruments.length === 1 ? "" : "s") + " ready to import.";
      if (res.errors.length) msg += "\n\n" + res.errors.length + " row(s) skipped:\n" + res.errors.slice(0, 15).join("\n") + (res.errors.length > 15 ? "\n…" : "");
      if (!res.instruments.length) { window.alert(msg); return; }
      if (!window.confirm(msg + "\n\nAdd them to the register?")) return;
      state.instruments = state.instruments.concat(res.instruments);
      save(); render();
    }).catch(function () { window.alert("Could not read that file."); })
      .then(function () { $("csv-in").value = ""; });
  }

  function blobToDataURL(b) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; r.readAsDataURL(b); });
  }
  function dataURLToBlob(u) {
    var m = /^data:([^;,]*)(;base64)?,(.*)$/.exec(u || "");
    if (!m || !m[2]) throw new Error("bad data URL");
    var bin = atob(m[3]), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m[1] || "application/octet-stream" });
  }

  function backup() {
    files.all().catch(function () { return []; }).then(function (all) {
      return Promise.all(all.map(function (r) {
        return blobToDataURL(r.blob).then(function (u) { return { id: r.id, name: r.name, type: r.type, data: u }; });
      }));
    }).then(function (atts) {
      var out = { format: "openmsme-gauge-calibration-register", version: 1, exported: new Date().toISOString(),
        settings: state.settings, instruments: state.instruments, attachments: atts };
      download("gauge-calibration-backup-" + today() + ".json", JSON.stringify(out), "application/json");
    });
  }

  function restore() {
    var f = $("restore").files[0];
    if (!f) return;
    f.text().then(function (text) {
      var b = JSON.parse(text);
      if (!b || b.format !== "openmsme-gauge-calibration-register" || !Array.isArray(b.instruments)) throw new Error("format");
      var bad = b.instruments.filter(function (i, n) { return G.validateInstrument(i, b.instruments.slice(0, n)).length; });
      if (bad.length) throw new Error("format");
      if (!window.confirm("Replace the current register (" + state.instruments.length + " instruments) with the backup (" + b.instruments.length + " instruments, " + (b.attachments || []).length + " certificate files)?")) return;
      var recs = (b.attachments || []).map(function (a) { return { id: a.id, name: a.name, type: a.type, blob: dataURLToBlob(a.data) }; });
      return files.clear().then(function () { return Promise.all(recs.map(files.put)); }).then(function () {
        state = { settings: Object.assign({ windowDays: 30, shop: "" }, b.settings), instruments: b.instruments };
        selected = {};
        save(); render();
      });
    }).catch(function () { window.alert("That file is not a valid backup of this register. Nothing was changed."); })
      .then(function () { $("restore").value = ""; });
  }

  // ---------- sample data ----------
  function demo() {
    var t = today(), mk = function (code, name, extra, cals) {
      var i = Object.assign(G.blankInstrument(), { code: code, name: name }, extra);
      i.calibrations = cals.map(function (c) {
        return { id: G.makeId(), date: G.addDays(t, c[0]), result: c[1] || "pass", certNo: c[2] || "", agency: c[3] || "",
          accreditation: c[4] || "", impactNote: c[5] || "", attachments: [] };
      });
      return i;
    };
    state.instruments = state.instruments.concat([
      mk("MIC-001", "Outside micrometer 0–25 mm", { type: "Micrometer", leastCount: "0.001 mm", range: "0–25 mm", location: "QC lab", custodian: "QC", freqValue: 12 }, [[-340, "pass", "SAMPLE-101", "Sample Metrology Lab", "NABL (ISO/IEC 17025)"]]),
      mk("VC-002", "Digital vernier caliper 150 mm", { type: "Vernier caliper", leastCount: "0.01 mm", range: "0–150 mm", location: "Line 2", custodian: "Line 2 supervisor", freqValue: 6 }, [[-200, "pass", "SAMPLE-087", "Sample Metrology Lab"]]),
      mk("PG-003", "Plug gauge Ø10 H7 GO/NO-GO", { type: "Plug gauge", location: "Line 1", freqValue: 6 }, [[-120, "adjusted", "SAMPLE-120", "In-house", "In-house"]]),
      mk("HG-004", "Height gauge 300 mm", { type: "Height gauge", location: "QC lab", freqValue: 12 }, [[-60, "pass", "SAMPLE-133", "Sample Metrology Lab", "PAB (ISO/IEC 17025)"]]),
      mk("CMM-01", "Coordinate measuring machine", { type: "CMM", location: "Metrology room", freqValue: 12 }, [[-400, "pass", "SAMPLE-012", "Sample OEM service"]]),
      mk("DG-006", "Dial gauge 0–10 mm", { type: "Dial gauge", location: "Stores", freqValue: 12 }, [])
    ]);
    save(); render();
  }

  // ---------- wiring ----------
  var sel = $("c-result");
  Object.keys(G.RESULTS).forEach(function (k) { var o = el("option", null, G.RESULTS[k]); o.value = k; sel.appendChild(o); });
  G.ACCREDITATION.forEach(function (k) { var o = el("option", null, k || "—"); o.value = k; $("c-accreditation").appendChild(o); });
  sel.addEventListener("change", toggleImpact);
  $("f-inst").addEventListener("submit", saveInst);
  $("f-cal").addEventListener("submit", saveCal);
  $("i-delete").addEventListener("click", deleteInst);
  $("i-cal").addEventListener("click", function () { openCal(editing.id); });
  document.querySelectorAll("[data-close]").forEach(function (b) { b.addEventListener("click", function () { b.closest("dialog").close(); }); });
  $("add").addEventListener("click", function () { openInst(null); });
  $("labels").addEventListener("click", printLabels);
  $("ics").addEventListener("click", exportICS);
  $("csv-out").addEventListener("click", exportCSV);
  $("print-reg").addEventListener("click", function () { window.print(); });
  $("csv-in").addEventListener("change", importCSV);
  $("backup").addEventListener("click", backup);
  $("restore").addEventListener("change", restore);
  $("demo").addEventListener("click", demo);
  $("q").addEventListener("input", render);
  $("filter").addEventListener("change", render);
  $("sel-all").addEventListener("change", function () {
    var on = $("sel-all").checked;
    visible().forEach(function (i) { if (on) selected[i.id] = true; else delete selected[i.id]; });
    render();
  });
  $("window").addEventListener("change", function () {
    var v = parseInt($("window").value, 10);
    state.settings.windowDays = isFinite(v) ? Math.min(365, Math.max(0, v)) : 30;
    save(); render();
  });
  $("shop").addEventListener("change", function () { state.settings.shop = $("shop").value.trim(); save(); });
  window.addEventListener("storage", function (e) { if (e.key === KEY) { state = load(); render(); } });
  render();
})();
