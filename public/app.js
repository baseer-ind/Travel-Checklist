(function () {
  "use strict";

  /* ================= templates ================= */
  var ITEM_EMOJI = [
    [/passport|visa|\bid\b/i, "🛂"], [/ticket|booking|boarding/i, "🎟️"], [/card|wallet/i, "💳"], [/cash|money|currency/i, "💵"],
    [/phone|mobile/i, "📱"], [/charger|cable|power/i, "🔌"], [/headphone|earbud|airpod/i, "🎧"], [/shirt|cloth|jacket|dress|pant|jean|sweater|coat/i, "👕"],
    [/shoe|sandal|sneaker|boot|slipper/i, "👟"], [/tooth/i, "🪥"], [/soap|shampoo|toiletr|towel/i, "🧴"], [/medic|pill|tablet/i, "💊"],
    [/sun ?screen|lotion/i, "🧴"], [/glass|shade/i, "🕶️"], [/bag|backpack|luggage|suitcase/i, "🎒"], [/water|bottle/i, "💧"],
    [/camera|gopro/i, "📸"], [/book|kindle|novel/i, "📚"], [/hat|cap/i, "🧢"], [/umbrella|rain/i, "☂️"], [/swim|beach/i, "🩱"],
    [/snack|food|chocolate/i, "🍫"], [/laptop|ipad/i, "💻"], [/map|guide/i, "🗺️"], [/key/i, "🔑"], [/watch/i, "⌚"], [/pillow/i, "😴"]
  ];
  var LIST_EMOJI = [
    [/cloth|wear|outfit|shoe/i, "👕"], [/gadget|tech|electronic|device/i, "📱"], [/doc|paper|passport|id/i, "🛂"],
    [/toilet|hygiene|beauty|care/i, "🧴"], [/med|health|first/i, "💊"], [/food|snack/i, "🍫"], [/beach|swim/i, "🏖️"],
    [/work|office/i, "💼"], [/kid|baby/i, "🧸"], [/money|cash|finance/i, "💵"]
  ];
  var LEAVE_TASKS = [["🔑", "Lock doors & windows"], ["🔌", "Unplug appliances"], ["🔥", "Turn off the gas / stove"], ["🚰", "Turn off taps & water heater"], ["🗑️", "Take out the trash"], ["🔋", "Charge phone & power bank"], ["🪪", "Check passport / ID & tickets"], ["💵", "Carry cash & cards"], ["🏠", "Tell a neighbour or family you're away"], ["🪴", "Water plants / arrange pets"]];
  var ESSENTIALS = [
    { id: "id", emoji: "🪪", label: "ID / passport", re: /passport|visa|\bid\b|identity|licen[sc]e/i, add: ["🪪", "Passport / ID"] },
    { id: "tickets", emoji: "🎟️", label: "Tickets & bookings", re: /ticket|boarding|booking|reservation/i, add: ["🎟️", "Tickets & bookings"] },
    { id: "money", emoji: "💳", label: "Money & cards", re: /wallet|cash|money|credit|debit|\bcards\b|purse|currency/i, add: ["💳", "Wallet & cards"] },
    { id: "phone", emoji: "📱", label: "Phone", re: /\bphone\b|\bmobile\b|\btab\b|iphone|smartphone/i, add: ["📱", "Phone"] },
    { id: "charger", emoji: "🔌", label: "Charger / power bank", re: /charger|power ?bank|adapter/i, add: ["🔌", "Charger & power bank"] },
    { id: "meds", emoji: "💊", label: "Medicines", re: /medic|tablet|pill|first ?aid|bandage|prescription/i, add: ["💊", "Medicines"] }
  ];
  function guess(map, name, fallback) { for (var i = 0; i < map.length; i++) { if (map[i][0].test(name)) return map[i][1]; } return fallback; }

  /* ================= state ================= */
  var S = null;               // the checklist data (saved to the server)
  var user = null;            // {username,key,role,mustChange}
  var cfg = { signupEnabled: false, googleEnabled: false, emailEnabled: false };
  var GOOGLE_G_SVG = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  var rev = 0, dirty = false, saving = false, saveTimer = null, retryMs = 0, saveState = "saved";
  var view = "app";           // app | account | admin | adminuser | mustchange
  var appView = "home";       // within view==="app" (signed-in v2): home | trip | new
  var celebrated = {};        // trip id -> already showed the 100% confetti (fires once per crossing)
  var ntForm = null;          // signed-in New-trip form state
  var offlineBoot = false;    // true when the app was booted from local cache with no network
  var adminGroups = null, adminUsers = null, adminDetail = null, flash = null, lastKey = null, expiredMsg = null;
  var authMode = "login";
  var family = null, unread = 0, adminTab = "people", adminFeed = null, adminTrips = null, member = null;

  var $ = function (i) { return document.getElementById(i); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, fn) { var b = el("button", cls, text); b.type = "button"; if (fn) b.addEventListener("click", fn); return b; }

  /* ================= api ================= */
  function api(method, path, body, keepalive) {
    return fetch(path, {
      method: method, credentials: "same-origin", keepalive: !!keepalive,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (j) {
        if (!r.ok) { var e = new Error((j && j.error) || "Something went wrong."); e.status = r.status; e.body = j; throw e; }
        return j;
      });
    });
  }
  function errText(e) { return e && e.status ? e.message : "Can't reach the server. Check your internet and try again."; }

  /* ================= data model ================= */
  var uid = 1, migrated = false;
  // Random string IDs: a per-user counter (S.next) collides as soon as two devices add items
  // offline. These are unique per device and joined (never merged) on sync.
  function nid() { return "x" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function numId(v) { return typeof v === "number" && isFinite(v) ? v : 0; }
  function persistLocal() { if (user && S && window.BaggoDB) BaggoDB.saveState(user.key, S); }
  function mkItem(e, n) { return { id: nid(), emoji: e, name: n, state: "todo" }; }
  function mkList(name, emoji, items, kind) { var l = { id: nid(), name: name, emoji: emoji, items: (items || []).map(function (i) { return mkItem(i[0], i[1]); }) }; if (kind) l.kind = kind; return l; }
  function mkLeaveList() { return mkList("Before you leave", "🔑", LEAVE_TASKS, "leave"); }
  function emptyState() { return { next: 1, trips: [], curTrip: null, curList: null }; }
  function normalize(d) {
    d = d && d.trips ? d : emptyState();
    if (!Array.isArray(d.contacts)) d.contacts = [];   // emergency contacts (private to the user)
    var max = 0;
    d.trips.forEach(function (t) { max = Math.max(max, numId(t.id)); t.lists.forEach(function (l) { max = Math.max(max, numId(l.id)); l.items.forEach(function (i) { max = Math.max(max, numId(i.id)); }); }); });
    d.next = Math.max(d.next || 1, max + 1);
    var keep = S; S = d;      // trips made before "Before you leave" existed get that checklist added
    d.trips.forEach(function (t) { if (!t.lists.some(function (l) { return l.kind === "leave"; })) { t.lists.push(mkLeaveList()); migrated = true; } });
    S = keep;
    if (!d.trips.some(function (t) { return t.id === d.curTrip; })) { var last = d.trips[d.trips.length - 1]; d.curTrip = last ? last.id : null; }
    var ct = d.trips.filter(function (t) { return t.id === d.curTrip; })[0];
    if (ct && !ct.lists.some(function (l) { return l.id === d.curList; })) d.curList = ct.lists[0] ? ct.lists[0].id : null;
    return d;
  }
  function trip() { return S && S.trips.filter(function (t) { return t.id === S.curTrip; })[0] || null; }
  function list() { var t = trip(); if (!t) return null; return t.lists.filter(function (l) { return l.id === S.curList; })[0] || t.lists[0] || null; }
  function counts(items) { var p = 0, t = 0, s = 0; items.forEach(function (i) { if (i.state === "packed") p++; else if (i.state === "skip") s++; else t++; }); return { p: p, t: t, s: s, need: p + t }; }
  function tripCounts(t) { var c = { p: 0, t: 0, s: 0, need: 0 }; t.lists.forEach(function (l) { if (l.kind === "leave") return; var x = counts(l.items); c.p += x.p; c.t += x.t; c.s += x.s; c.need += x.need; }); return c; }
  function fmtDate(ts) { try { return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); } catch (e) { return ""; } }
  function fmtDateTime(ts) { if (!ts) return "never"; try { return new Date(ts).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); } catch (e) { return ""; } }

  function ago(ts) {
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return "just now"; if (m < 60) return m + " min ago";
    var h = Math.round(m / 60); if (h < 24) return h + " hr ago";
    var d = Math.round(h / 24); return d + (d === 1 ? " day ago" : " days ago");
  }
  function feedLine(e) {
    var who = e.n;
    switch (e.k) {
      case "trip": return "✈️ " + who + " started the trip “" + e.trip + "”";
      case "list": return "📋 " + who + " added the checklist “" + e.list + "” to " + e.trip;
      case "date": return "📅 " + who + " set the travel date for “" + e.trip + "” to " + e.date;
      case "done": return "🎉 " + who + " finished packing for “" + e.trip + "”!";
      default:
        var icon = { pack: "✅", skip: "🚫", add: "➕", remove: "➖", unpack: "↩️" }[e.k] || "•";
        var verb = { pack: "packed", skip: "skipped", add: "added", remove: "removed", unpack: "un-packed" }[e.k] || e.k;
        return icon + " " + who + " " + verb + " " + e.emoji + " " + e.item + " · " + e.list + " · " + e.trip;
    }
  }
  function dayWords(date) {
    var d = parseDay(date); if (!d) return "no date yet";
    var n = new Date(); n = new Date(n.getFullYear(), n.getMonth(), n.getDate()); var k = Math.round((d - n) / 86400000);
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) + (k > 0 ? " (in " + k + (k === 1 ? " day)" : " days)") : k === 0 ? " (today!)" : " (passed)");
  }

  /* ================= saving / sync ================= */
  var STATUS_TEXT = { saved: "✓ Saved", pending: "● Unsaved…", saving: "● Saving…", error: "⚠ Not saved — retrying" };
  function setStatus(s) { saveState = s; var e = $("saveStatus"); if (e) { e.textContent = STATUS_TEXT[s]; e.className = "status " + s; } }
  // Every edit is written to the device first, then the per-trip sync engine reconciles with the server.
  function touch() { persistLocal(); if (window.BaggoSync) BaggoSync.markDirty(); else setStatus("pending"); }
  function flush() { return window.BaggoSync ? BaggoSync.pass() : Promise.resolve(); }
  function configureSync() {
    if (!window.BaggoSync) return;
    BaggoSync.configure({
      owner: user.key, api: api, db: window.BaggoDB,
      getState: function () { return S; },
      onApply: function () { if (S) normalize(S); persistLocal(); applyRemote(); },
      onNote: function (m) { toast(m); },
      onStatus: function (st) { saving = (st === "saving"); setStatus(st); },
      onDirty: function (d) { dirty = d; },
      onAuthExpired: function () { sessionExpired(); },
    });
  }
  // Re-render after sync changed S — unless the user is mid-action (typing, or a modal/sheet open).
  function applyRemote() {
    if (!user || !S) return;
    if ($("modal") && $("modal").classList.contains("show")) return;
    var a = document.activeElement;
    if (a && (a.id === "newItem" || a.id === "gNewItem") && a.value) return;
    render();
  }
  function sessionExpired() {
    lastKey = user ? user.key : null; user = null; view = "app";
    expiredMsg = "Your session ended. Please log in again" + (dirty ? " — your latest changes will be saved when you do." : ".");
    render();
  }
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { if (user) flush(); } else { if (user) flush(); pollUnread(); }
  });
  window.addEventListener("pagehide", function () { if (user) flush(); });
  window.addEventListener("online", function () { if (user) flush(); });

  /* periodic reconcile with the server while the tab is open */
  setInterval(function () { if (user && !document.hidden) flush(); }, 20000);

  /* ================= modal ================= */
  var modalCb = null, modalOptional = false;
  function openModal(o, cb) {
    $("mTitle").textContent = o.title; $("mText").textContent = o.text || ""; $("mText").style.display = o.text ? "block" : "none";
    var inp = $("mInput"); inp.style.display = o.input === false ? "none" : "block";
    inp.type = o.inputType || "text"; inp.value = o.value || ""; inp.placeholder = o.placeholder || "";
    var sel = $("mSel"); sel.innerHTML = "";
    if (o.select) { o.select.forEach(function (x) { var op = document.createElement("option"); op.value = x[0]; op.textContent = x[1]; sel.appendChild(op); }); sel.style.display = "block"; } else sel.style.display = "none";
    $("mOk").textContent = o.ok || "OK";
    modalCb = cb; modalOptional = !!o.optional; $("modal").classList.add("show");
    setTimeout(function () { if (o.input === false) $("mOk").focus(); else { inp.focus(); if (inp.type === "text") inp.select(); } }, 30);
  }
  function closeModal() { $("modal").classList.remove("show"); modalCb = null; }
  function submitModal() {
    var cb = modalCb, v = $("mInput").value.trim(), needs = $("mInput").style.display !== "none";
    if (needs && !v && !modalOptional) { $("mInput").focus(); return; }
    var s = $("mSel").style.display !== "none" ? $("mSel").value : null;
    closeModal(); if (cb) cb(v, s);
  }
  $("mOk").addEventListener("click", submitModal);
  $("mCancel").addEventListener("click", closeModal);
  $("modal").addEventListener("click", function (e) { if (e.target === $("modal")) closeModal(); });
  document.addEventListener("keydown", function (e) {
    if (!$("modal").classList.contains("show")) return;
    if (e.key === "Escape") closeModal();
    if (e.key === "Enter" && e.target.tagName !== "SELECT") { e.preventDefault(); submitModal(); }
  });
  function confirmBox(title, text, ok, cb) { openModal({ title: title, text: text, input: false, ok: ok }, cb); }

  function openSide() { $("side").classList.add("open"); $("scrim").classList.add("show"); }
  function closeSide() { $("side").classList.remove("open"); $("scrim").classList.remove("show"); }
  $("scrim").addEventListener("click", closeSide);

  /* ================= trip / list actions ================= */
  function msgClear() { var m = $("msg"); if (m) { m.className = "msg"; m.innerHTML = ""; } }
  function go(v) { view = v; flash = null; closeSide(); render(); }
  function appGo(sub) { view = "app"; appView = sub; flash = null; closeSide(); closeAppMenu(); render(); }
  function newList() {
    var t = trip(); if (!t) return;
    openModal({ title: "New checklist 📋", text: "For example: Clothing, Gadgets, Documents", placeholder: "Checklist name", ok: "Add checklist" }, function (name) {
      var l = mkList(name, guess(LIST_EMOJI, name, "📋"), []); t.lists.push(l); S.curList = l.id; t.packedAt = null; view = "app"; msgClear(); touch(); render(); closeSide();
    });
  }
  function renameTrip() { var t = trip(); if (!t) return; openModal({ title: "Rename trip", value: t.name, ok: "Save" }, function (n) { t.name = n; touch(); render(); }); }
  function deleteTrip() {
    var t = trip(); if (!t) return;
    confirmBox("Delete this trip?", "“" + t.name + "” and all its checklists will be removed.", "Delete trip", function () {
      S.trips = S.trips.filter(function (x) { return x.id !== t.id; });
      var n = S.trips[S.trips.length - 1]; S.curTrip = n ? n.id : null; S.curList = n && n.lists[0] ? n.lists[0].id : null; msgClear(); touch(); render();
    });
  }
  function renameList() { var l = list(); if (!l) return; openModal({ title: "Rename checklist", value: l.name, ok: "Save" }, function (n) { l.name = n; l.emoji = guess(LIST_EMOJI, n, l.emoji); touch(); render(); }); }
  function deleteList() {
    var t = trip(), l = list(); if (!t || !l) return;
    confirmBox("Delete this checklist?", "“" + l.name + "” and its items will be removed.", "Delete checklist", function () {
      t.lists = t.lists.filter(function (x) { return x.id !== l.id; }); S.curList = t.lists[0] ? t.lists[0].id : null; msgClear(); touch(); render();
    });
  }
  function selectTrip(tid, lid) { S.curTrip = tid; var t = trip(); S.curList = lid || (t && t.lists[0] ? t.lists[0].id : null); view = "app"; appView = "trip"; msgClear(); touch(); render(); }
  function setState(item, s) {
    var was = item.state; item.state = item.state === s ? "todo" : s;
    var t = trip(); if (item.state === "todo" && t) t.packedAt = null;
    if (item.state === "packed" && was !== "packed") buzz(10);
    if (t) { var x = tripCounts(t), c = { packed: x.p, need: x.need }; if (c.packed < c.need) celebrated[t.id] = false; celebrateIfComplete(t, c); }
    msgClear(); touch(); render();
  }
  function toggleHidden(o) { if (o.hidden) delete o.hidden; else o.hidden = true; msgClear(); touch(); render(); }
  function removeItem(l, item) { l.items = l.items.filter(function (i) { return i.id !== item.id; }); msgClear(); touch(); render(); }
  function addItem() {
    var inp = $("newItem"), l = list(), name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    l.items.push(mkItem(guess(ITEM_EMOJI, name, "🧳"), name));
    var t = trip(); if (t) t.packedAt = null;
    inp.value = ""; msgClear(); touch(); render(); $("newItem").focus();
  }
  function finish() {
    var t = trip(), m = $("msg"); m.innerHTML = "";
    var total = tripCounts(t);
    if (!total.need && !total.s) { m.className = "msg show bad"; m.textContent = "Nothing on this trip yet. Add items to a checklist first. 📝"; return; }
    var groups = [];
    t.lists.forEach(function (l) { var left = l.items.filter(function (i) { return i.state === "todo"; }); if (left.length) groups.push({ l: l, left: left }); });
    if (groups.length) {
      m.className = "msg show bad";
      var leftN = groups.reduce(function (a, g) { return a + g.left.length; }, 0);
      m.appendChild(el("div", null, "😬 You didn't tick everything! " + leftN + (leftN === 1 ? " item is" : " items are") + " still waiting:"));
      groups.forEach(function (g) {
        var box = el("div", "grp"); box.appendChild(el("div", null, g.l.emoji + " " + g.l.name));
        var ul = el("ul"); g.left.forEach(function (i) { ul.appendChild(el("li", null, i.emoji + " " + i.name)); });
        box.appendChild(ul); m.appendChild(box);
      });
    } else {
      m.className = "msg show good"; m.textContent = "🎉 All packed for " + t.name + "! Have an amazing trip! ✈️🌴";
      t.packedAt = Date.now(); touch(); renderSide();
    }
    var miss = essentialsStatus(t).filter(function (x) { return x.st === "missing"; });
    if (miss.length) m.appendChild(el("div", "grp", "⚠️ Missing essentials (not on your list): " + miss.map(function (x) { return x.e.emoji + " " + x.e.label; }).join(", ")));
    m.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* ================= missing essentials ================= */
  function essentialsStatus(t) {
    var items = []; t.lists.forEach(function (l) { if (l.kind !== "leave") items = items.concat(l.items); });
    return ESSENTIALS.map(function (e) {
      var m = items.filter(function (i) { return e.re.test(i.name); });
      var st = !m.length ? "missing" : m.some(function (i) { return i.state !== "todo"; }) ? "ok" : "todo";
      return { e: e, st: st };
    });
  }
  function addEssential(e) {
    var t = trip(); if (!t) return;
    var l = list(); if (!l || l.kind === "leave") l = t.lists.filter(function (x) { return x.kind !== "leave"; })[0];
    if (!l) return;
    l.items.push(mkItem(e.add[0], e.add[1])); t.packedAt = null; msgClear(); touch(); render();
  }
  function buildEssentials(t) {
    var st = essentialsStatus(t), miss = st.filter(function (x) { return x.st === "missing"; }), todo = st.filter(function (x) { return x.st === "todo"; });
    var box = document.createElement("details"); box.className = "ess" + (miss.length ? " warn" : todo.length ? " soon" : ""); box.open = miss.length > 0;
    var sum = document.createElement("summary");
    sum.textContent = miss.length ? "⚠️ Missing essentials: " + miss.map(function (x) { return x.e.emoji + " " + x.e.label; }).join(", ")
      : todo.length ? "🕐 Essentials still to pack: " + todo.map(function (x) { return x.e.emoji + " " + x.e.label; }).join(", ") : "✅ All essentials are packed";
    box.appendChild(sum);
    st.forEach(function (x) {
      var r = el("div", "essrow"); r.appendChild(el("span", null, x.e.emoji + " " + x.e.label));
      if (x.st === "missing") { var b = btn("essadd", "➕ Add to list", function () { addEssential(x.e); }); b.setAttribute("aria-label", "Add " + x.e.label + " to your list"); r.appendChild(b); }
      else r.appendChild(el("span", "essst " + x.st, x.st === "ok" ? "✅ packed" : "🕐 not packed yet"));
      box.appendChild(r);
    });
    return box;
  }

  /* ================= countdown ================= */
  function parseDay(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); if (!m) return null; var d = new Date(+m[1], +m[2] - 1, +m[3]); return isNaN(d.getTime()) ? null : d; }
  function daysUntil(t) { var d = parseDay(t.travelDate); if (!d) return null; var n = new Date(); n = new Date(n.getFullYear(), n.getMonth(), n.getDate()); return Math.round((d - n) / 86400000); }
  function pad2(n) { return n < 10 ? "0" + n : "" + n; }
  function setTravelDate() {
    var t = trip(); if (!t) return;
    openModal({ title: "When are you travelling? 📅", text: "We'll count down the days for you.", inputType: "date", value: t.travelDate || "", ok: "Save date" }, function (v) {
      if (!parseDay(v)) return; t.travelDate = v; touch(); render();
    });
  }
  function clearTravelDate() { var t = trip(); if (!t) return; t.travelDate = null; t.departAt = null; touch(); render(); }
  // Design_1 live countdown for the v2 Trip (interactive: onSet/onClear) and Home card (opts.mini).
  // The 1-second tick stops itself once its grid leaves the DOM (screen change), so it never leaks.
  function v2Countdown(t, opts) {
    opts = opts || {};
    var d = parseDay(t.travelDate);
    var box = el("div", "v2-cd" + (opts.mini ? " mini" : ""));
    if (!d) {
      if (opts.mini) return null;   // Home card shows nothing until a date is set
      var row = el("div", "v2-cd-top");
      row.appendChild(el("span", "v2-cd-date", "No travel date yet"));
      if (opts.onSet) row.appendChild(btn("v2-btn sec", "Set travel date", opts.onSet));
      box.appendChild(row); return box;
    }
    if (!opts.mini) {
      var top = el("div", "v2-cd-top");
      top.appendChild(el("span", "v2-cd-date", "📅 " + d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long", year: "numeric" })));
      if (opts.onSet || opts.onClear) {
        var acts = el("div", "acts");
        if (opts.onSet) { var ch = el("button", "v2-iconbtn"); ch.type = "button"; ch.setAttribute("aria-label", "Change travel date"); ch.title = "Change date"; ch.appendChild(gsvg(G.pencil)); ch.addEventListener("click", opts.onSet); acts.appendChild(ch); }
        if (opts.onClear) { var rm = el("button", "v2-iconbtn"); rm.type = "button"; rm.setAttribute("aria-label", "Remove travel date"); rm.title = "Remove date"; rm.appendChild(gsvg(G.skip)); rm.addEventListener("click", opts.onClear); acts.appendChild(rm); }
        top.appendChild(acts);
      }
      box.appendChild(top);
    }
    var grid = el("div", "v2-cd-boxes"); grid.setAttribute("role", "timer"); grid.setAttribute("aria-label", "Time until the trip");
    var vals = {};
    [["d", "Days"], ["h", "Hours"], ["m", "Mins"], ["s", "Secs"]].forEach(function (x) { var c = el("div", "v2-cd-box"); var n = el("b", null, "0"); vals[x[0]] = n; c.appendChild(n); c.appendChild(el("span", null, x[1])); grid.appendChild(c); });
    box.appendChild(grid);
    var note = opts.mini ? null : el("div", "v2-cd-note"); if (note) box.appendChild(note);
    var toGo = opts.counts ? opts.counts.t : 0;
    function stop() { if (box._timer) { clearInterval(box._timer); box._timer = null; } }
    function tick() {
      var ms = d - new Date();
      if (ms > 0) {
        var s = Math.floor(ms / 1000), days = Math.floor(s / 86400);
        vals.d.textContent = days; vals.h.textContent = pad2(Math.floor(s % 86400 / 3600)); vals.m.textContent = pad2(Math.floor(s % 3600 / 60)); vals.s.textContent = pad2(s % 60);
        grid.style.display = "grid";
        if (note) note.textContent = (days <= 3 && toGo > 0) ? "🧳 " + toGo + (toGo === 1 ? " item" : " items") + " still to pack" : (days === 0 ? "Tomorrow's the day! 🌟" : "");
      } else if (ms > -86400000) { grid.style.display = "none"; if (note) note.textContent = "🎉 Today's the day — safe travels! ✈️"; stop(); }
      else { grid.style.display = "none"; if (note) note.textContent = "This trip's date has passed."; stop(); }
    }
    tick();
    box._timer = setInterval(function () { if (!document.body.contains(grid)) { clearInterval(box._timer); box._timer = null; return; } tick(); }, 1000);
    return box;
  }

  /* ================= auth screens ================= */
  // v2 helpers for signed-out / form screens (brand bar, legal footer, password field, label field).
  function baggoMarkImg(size) {
    var img = el("img", "baggo-mark"); img.src = "/baggo-mark.svg?v=1"; img.width = size; img.height = size;
    img.alt = ""; img.setAttribute("aria-hidden", "true"); img.setAttribute("draggable", "false"); return img;
  }
  function brandEl(tagline) {
    var brand = el("div", "v2-brand"); brand.appendChild(baggoMarkImg(26));
    var txt = el("span", "v2-brandtext"); txt.appendChild(el("b", null, "Baggo"));
    if (tagline) txt.appendChild(el("em", "tag", "Forget Forgetting"));
    brand.appendChild(txt); return brand;
  }
  // Stacked brand lockup (mark + "Baggo" + "Forget Forgetting" tagline), centred, for the
  // Welcome and sign-in heroes. The every-screen header uses brandEl (mark + wordmark, no tagline).
  function brandLockup() {
    var brand = el("div", "v2-brand lockup"); brand.appendChild(baggoMarkImg(56));
    var txt = el("span", "v2-brandtext"); txt.appendChild(el("b", null, "Baggo"));
    txt.appendChild(el("em", "tag", "Forget Forgetting"));
    brand.appendChild(txt); return brand;
  }
  function v2Brandbar(wrap) {
    var top = el("div", "v2-top");
    top.appendChild(brandEl(false)); wrap.appendChild(top); return top;
  }
  function v2Footer(parent) {
    var f = el("div", "v2-footer");
    var p = el("a", null, "Privacy"); p.href = "/privacy"; p.target = "_blank"; p.rel = "noopener";
    var t = el("a", null, "Terms"); t.href = "/terms"; t.target = "_blank"; t.rel = "noopener";
    f.appendChild(p); f.appendChild(t); parent.appendChild(f);
  }
  function v2Field(id, label, type, autocomplete, placeholder) {
    var f = el("label", "v2-field"); f.appendChild(el("span", null, label));
    var input = el("input", "v2-input"); input.id = id; input.type = type || "text"; if (autocomplete) input.autocomplete = autocomplete; if (placeholder) input.placeholder = placeholder; input.setAttribute("aria-label", label);
    f.appendChild(input); return { wrap: f, input: input };
  }
  function v2PwField(id, label, autocomplete) {
    var f = el("label", "v2-field"); f.appendChild(el("span", null, label));
    var row = el("div", "v2-pw");
    var input = el("input", "v2-input"); input.id = id; input.type = "password"; input.autocomplete = autocomplete; input.setAttribute("aria-label", label);
    var peek = el("button", "peek", "Show"); peek.type = "button"; peek.setAttribute("aria-label", "Show " + label.toLowerCase());
    peek.addEventListener("click", function () { var hid = input.type === "password"; input.type = hid ? "text" : "password"; peek.textContent = hid ? "Hide" : "Show"; peek.setAttribute("aria-label", (hid ? "Hide " : "Show ") + label.toLowerCase()); });
    row.appendChild(input); row.appendChild(peek); f.appendChild(row); return { wrap: f, input: input };
  }
  function renderAuth() {
    var wrap = gShell(false); v2Brandbar(wrap);
    var narrow = el("div", "v2-narrow"); wrap.appendChild(narrow);
    var signup = cfg.signupEnabled && authMode === "signup";
    var head = el("div", "v2-authhead");
    head.appendChild(brandLockup());
    head.appendChild(el("h1", "v2-h1", signup ? "Create your account" : "Welcome back"));
    head.appendChild(el("p", "v2-sub", "Pack together, across your phones and laptops."));
    narrow.appendChild(head);
    var card = el("div", "v2-card"); card.style.cssText = "display:flex;flex-direction:column;gap:14px"; narrow.appendChild(card);
    if (cfg.signupEnabled) {
      var seg = el("div", "v2-seg"); seg.setAttribute("role", "tablist"); seg.setAttribute("aria-label", "Log in or create account");
      [["login", "Log in"], ["signup", "Create account"]].forEach(function (x) {
        var b = el("button", null, x[1]); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", authMode === x[0] ? "true" : "false");
        b.addEventListener("click", function () { authMode = x[0]; expiredMsg = null; renderAuth(); }); seg.appendChild(b);
      });
      card.appendChild(seg);
    } else authMode = "login";
    if (expiredMsg) { var exm = el("p", "v2-alert bad", expiredMsg); exm.setAttribute("role", "alert"); card.appendChild(exm); }
    var err = el("p", "v2-alert bad"); err.id = "aErr"; err.setAttribute("role", "alert"); err.style.display = "none"; card.appendChild(err);
    if (cfg.googleEnabled) {
      var gbtn = el("button", "v2-btn full"); gbtn.type = "button"; gbtn.id = "aGoogle";
      gbtn.style.cssText = "background:#fff;color:#1f1f1f;border:1px solid #dadce0;display:flex;align-items:center;justify-content:center;gap:10px;font-weight:600";
      var gi = document.createElement("span"); gi.style.cssText = "display:inline-flex;width:18px;height:18px"; gi.innerHTML = GOOGLE_G_SVG;
      gbtn.appendChild(gi); gbtn.appendChild(document.createTextNode(signup ? "Sign up with Google" : "Continue with Google"));
      gbtn.addEventListener("click", function () { gbtn.disabled = true; gbtn.style.opacity = "0.6"; window.location.href = "/api/auth/google"; });
      card.appendChild(gbtn);
      var orl = el("div"); orl.style.cssText = "display:flex;align-items:center;gap:10px;color:var(--slate);font-size:14px;margin:2px 0";
      var ln1 = el("span"); ln1.style.cssText = "flex:1;height:1px;background:var(--line,#e5e7eb)";
      var ln2 = el("span"); ln2.style.cssText = "flex:1;height:1px;background:var(--line,#e5e7eb)";
      orl.appendChild(ln1); orl.appendChild(el("span", null, "or")); orl.appendChild(ln2); card.appendChild(orl);
    }
    var form = document.createElement("form"); form.noValidate = true; form.style.cssText = "display:flex;flex-direction:column;gap:12px"; card.appendChild(form);
    var name = v2Field("aName", "Your name", "text", "username"), pw = v2PwField("aPass", "Password", signup ? "new-password" : "current-password");
    form.appendChild(name.wrap); form.appendChild(pw.wrap);
    var em = null; if (signup) { em = v2Field("aEmail", "Email — optional, so you can reset your password", "email", "email"); form.appendChild(em.wrap); }
    var code = null; if (signup) { code = v2Field("aCode", "Family code — optional (you can also join a family later)", "text", "off"); form.appendChild(code.wrap); }
    var go = el("button", "v2-btn full", signup ? "Create my account" : "Log in"); go.type = "submit"; go.id = "aSubmit"; form.appendChild(go);
    if (signup) {
      var agree = el("p", "v2-fine"); agree.appendChild(document.createTextNode("By creating an account you agree to the "));
      var tl = el("a", null, "Terms"); tl.href = "/terms"; tl.target = "_blank"; tl.rel = "noopener"; agree.appendChild(tl);
      agree.appendChild(document.createTextNode(" and "));
      var pl = el("a", null, "Privacy Policy"); pl.href = "/privacy"; pl.target = "_blank"; pl.rel = "noopener"; agree.appendChild(pl);
      agree.appendChild(document.createTextNode(". Baggo is for ages 18 and over."));
      form.appendChild(agree);
    }
    form.addEventListener("submit", function (ev) {
      ev.preventDefault(); err.style.display = "none"; expiredMsg = null;
      var nm = name.input.value.trim(), pass = pw.input.value;
      if (!nm || !pass) { err.textContent = "Please enter your name and password."; err.style.display = "block"; return; }
      go.disabled = true; go.textContent = "Please wait…";
      var body = { username: nm, password: pass }; if (code) body.code = code.input.value.trim();
      if (signup && em && em.input.value.trim()) body.email = em.input.value.trim();
      api("POST", signup ? "/api/signup" : "/api/login", body).then(function (r) { user = r.user; return afterLogin(); }).catch(function (e) {
        err.textContent = errText(e); err.style.display = "block"; go.disabled = false; go.textContent = signup ? "Create my account" : "Log in";
      });
    });
    if (signup) {
      card.appendChild(el("p", "v2-fine", "Create a free account to save your trips and sync across devices. Join a family or group anytime to pack together."));
    } else {
      var fp = el("p", "v2-fine");
      if (cfg.emailEnabled) {
        fp.appendChild(document.createTextNode("Forgot your password? "));
        var fl = el("a", null, "Reset it by email"); fl.href = "#";
        fl.addEventListener("click", function (e) { e.preventDefault(); forgotPassword(); });
        fp.appendChild(fl); fp.appendChild(document.createTextNode("."));
        if (cfg.googleEnabled) fp.appendChild(document.createTextNode(" Signed up with Google? Use Continue with Google above."));
      } else if (cfg.googleEnabled) {
        fp.appendChild(document.createTextNode("Forgot your password? If you signed up with Google, use Continue with Google above."));
      } else {
        fp.appendChild(document.createTextNode("Forgot your password? You can create a new account to continue."));
      }
      card.appendChild(fp);
    }
    var links = el("div", "v2-linkrow");
    links.appendChild(btn("v2-link", "Have a sharing code? View a list", askSharedCode));
    links.appendChild(btn("v2-link", "Continue without an account", function () { enterGuest(); }));
    narrow.appendChild(links);
    v2Footer(narrow);
    setTimeout(function () { var f = document.activeElement; if (!f || f === document.body) name.input.focus(); }, 30);
  }
  function forgotPassword() {
    openModal({ title: "Reset your password", text: "Enter your username or your recovery email. If it matches an account that has a recovery email, we'll send a reset link.", placeholder: "username or email", ok: "Send reset link" }, function (v) {
      var who = (v || "").trim(); if (!who) return;
      var done = function () { toast("If an account with a recovery email exists, a reset link is on its way — check your inbox (and spam)."); };
      api("POST", "/api/password/forgot", { account: who }).then(done).catch(done);
    });
  }
  // Shown when the person opens the emailed /reset?token=… link. Sets a new password, then signs them in.
  function renderReset(token) {
    var wrap = gShell(false); v2Brandbar(wrap);
    var narrow = el("div", "v2-narrow"); wrap.appendChild(narrow);
    var head = el("div", "v2-authhead"); head.appendChild(brandLockup());
    head.appendChild(el("h1", "v2-h1", "Set a new password"));
    head.appendChild(el("p", "v2-sub", "Choose a new password for your Baggo account."));
    narrow.appendChild(head);
    var card = el("div", "v2-card"); card.style.cssText = "display:flex;flex-direction:column;gap:14px"; narrow.appendChild(card);
    var err = el("p", "v2-alert bad"); err.setAttribute("role", "alert"); err.style.display = "none"; card.appendChild(err);
    var form = document.createElement("form"); form.noValidate = true; form.style.cssText = "display:flex;flex-direction:column;gap:12px"; card.appendChild(form);
    var pw = v2PwField("rPass", "New password", "new-password"); form.appendChild(pw.wrap);
    var go = el("button", "v2-btn full", "Set new password"); go.type = "submit"; form.appendChild(go);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault(); err.style.display = "none";
      var p = pw.input.value; if (!p || p.length < 8) { err.textContent = "Password must be at least 8 characters."; err.style.display = "block"; return; }
      go.disabled = true; go.textContent = "Please wait…";
      api("POST", "/api/password/reset", { token: token, password: p }).then(function (r) {
        user = r.user; try { history.replaceState(null, "", "/"); } catch (e) {} return afterLogin();
      }).catch(function (e) {
        err.textContent = errText(e); err.style.display = "block"; go.disabled = false; go.textContent = "Set new password";
      });
    });
    var back = el("div", "v2-linkrow"); back.appendChild(btn("v2-link", "Back to sign in", function () { try { history.replaceState(null, "", "/"); } catch (e) {} authMode = "login"; enterGuest(); }));
    narrow.appendChild(back);
    v2Footer(narrow);
  }
  function renderMustChange() {
    var wrap = gShell(false); v2Brandbar(wrap);
    var narrow = el("div", "v2-narrow"); wrap.appendChild(narrow);
    var head = el("div", "v2-authhead");
    var mark = el("div", "mark"); mark.style.background = "var(--private-bg)"; mark.style.color = "var(--private-fg)"; var sv = gsvg(G.eyeoff, 2); sv.setAttribute("width", 26); sv.setAttribute("height", 26); mark.appendChild(sv); head.appendChild(mark);
    head.appendChild(el("h1", "v2-h1", "Choose a new password"));
    head.appendChild(el("p", "v2-sub", "The admin gave you a temporary password. Pick your own to continue."));
    narrow.appendChild(head);
    var card = el("div", "v2-card"); card.appendChild(passwordForm(true)); narrow.appendChild(card);
  }
  function passwordForm(forced) {
    var form = document.createElement("form"); form.noValidate = true; form.style.cssText = "display:flex;flex-direction:column;gap:12px";
    var msg = el("p", "v2-alert bad"); msg.setAttribute("role", "alert"); msg.style.display = "none";
    var cur = v2PwField("pCur", forced ? "Temporary password" : "Current password", "current-password"), n1 = v2PwField("pNew", "New password (8+ characters)", "new-password"), n2 = v2PwField("pNew2", "New password again", "new-password");
    form.appendChild(msg); form.appendChild(cur.wrap); form.appendChild(n1.wrap); form.appendChild(n2.wrap);
    var go = el("button", "v2-btn full", "Save new password"); go.type = "submit"; form.appendChild(go);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault(); msg.style.display = "none"; msg.className = "v2-alert bad";
      if (n1.input.value !== n2.input.value) { msg.textContent = "The two new passwords don't match."; msg.style.display = "block"; return; }
      go.disabled = true;
      api("POST", "/api/password", { current: cur.input.value, newPassword: n1.input.value }).then(function (r) {
        user = r.user; if (forced) return afterLogin();
        msg.className = "v2-alert good"; msg.textContent = "✓ Password changed. Other devices have been signed out."; msg.style.display = "block"; form.reset(); go.disabled = false;
      }).catch(function (e) { msg.className = "v2-alert bad"; msg.textContent = errText(e); msg.style.display = "block"; go.disabled = false; });
    });
    return form;
  }

  function afterLogin() {
    if (user.mustChange) { view = "mustchange"; render(); return Promise.resolve(); }
    view = "app"; offlineBoot = false; guestMode = false;
    if (window.BaggoDB) BaggoDB.setSession({ key: user.key, username: user.username, role: user.role });
    family = null; unread = 0; groups = null; toasted = {}; setTimeout(pollUnread, 800); setTimeout(loadGroups, 600);
    configureSync();
    // Local-first: show trips cached on this device immediately, then the sync engine reconciles.
    var loadLocal = (window.BaggoDB ? BaggoDB.loadState(user.key) : Promise.resolve(null)).catch(function () { return null; });
    var loadGuest = (window.BaggoDB ? BaggoDB.loadState(GUEST) : Promise.resolve(null)).catch(function () { return null; });
    var loadMeta = (window.BaggoSync ? BaggoSync.loadMeta() : Promise.resolve());
    return Promise.all([loadLocal, loadMeta, loadGuest]).then(function (res) {
      var local = res[0], guest = res[2];
      lastKey = user.key;
      // Build from the account's own stored data (not any carried-over guest state in memory).
      S = (local && local.trips && local.trips.length) ? normalize(local) : emptyState();
      // Move any trips made as a guest into this account, so "sign in" / "connect a family" never
      // loses them. Fields (including private flags, notes, quantities) are carried as-is; the trips
      // are new to the account's sync meta, so the engine pushes them on the flush below.
      var migrated = 0;
      if (guest && guest.trips && guest.trips.length) {
        var have = {}; S.trips.forEach(function (t) { have[t.id] = true; });
        guest.trips.forEach(function (t) { if (!have[t.id]) { S.trips.push(t); migrated++; } });
        if (migrated) { normalize(S); persistLocal(); if (window.BaggoDB) BaggoDB.wipeOwner(GUEST); }
      }
      render();
      return flush().then(function () {
        if (migrated) toast(migrated === 1 ? "Your trip was added to your account." : "Your " + migrated + " trips were added to your account.");
        // A brand-new account with nothing to migrate lands on the empty Home and creates its first
        // trip through the normal New-trip flow — nothing is created silently (generation rule 1).
        joinPending();
      });
    });
  }
  function joinPending() {
    if (!pendingGroup && !pendingFamily) return;
    try { history.replaceState(null, "", location.pathname); } catch (e) { }
    if (pendingGroup) { var c = pendingGroup; pendingGroup = null; api("POST", "/api/groups/join", { code: c }).then(showGroup).catch(function (e) { toast(errText(e)); }); return; }
    var fc = pendingFamily; pendingFamily = null; view = "family"; render(); famConnect(fc);   // a shared "?family=CODE" link joins the family after sign-in/sign-up
  }
  function logout() {
    var key = user ? user.key : null;
    function finish() {
      closeSide();
      api("POST", "/api/logout", {}).catch(function () { }).then(function () {
        // Sign-out wipes this person's trips from the device (shared-phone privacy; see DECISIONS.md).
        if (window.BaggoSync) BaggoSync.reset();
        if (key && window.BaggoDB) BaggoDB.wipeOwner(key);
        user = null; S = null; dirty = false; rev = 0; view = "app"; appView = "home"; closeAppMenu(); authMode = "login"; adminUsers = null; family = null; unread = 0; groups = null; curGroup = null; shared = null; sharePanel = null; toasted = {}; render();
      });
    }
    // If there are unsynced changes and we can't sync now, warn once before wiping them.
    if (dirty && !navigator.onLine) {
      confirmBox("Sign out anyway?", "You have changes that haven't synced yet. They're saved on this phone, but signing out removes them from this device.", "Sign out anyway", finish);
      return;
    }
    if (dirty) flush();
    finish();
  }

  // Sign out everywhere else: revokes every other session (and any outstanding reset link) but keeps this
  // device signed in — the server re-issues this device's cookie. For a lost phone or a shared password.
  function signOutAllDevices() {
    confirmBox("Sign out other devices?", "You'll stay signed in here, but Baggo will be signed out on every other phone or computer. Use this if you've lost a device or shared your password.", "Sign out other devices", function () {
      api("POST", "/api/account/signout-all", {}).then(function () { toast("Signed out of all other devices."); }).catch(function (e) { toast(errText(e)); });
    });
  }

  /* ================= account + admin ================= */
  function renderAccount() {
    var wrap = gShell(false); appHeader(wrap, function () { appGo("home"); });
    wrap.appendChild(el("h1", "v2-h1", "Account"));
    wrap.appendChild(el("p", "v2-sub", "Signed in as " + user.username + (user.role === "admin" ? " · admin" : "")));
    var pwCard = el("div", "v2-card"); pwCard.style.cssText = "display:flex;flex-direction:column;gap:12px";
    pwCard.appendChild(el("h2", "v2-h2", "Change password")); pwCard.appendChild(passwordForm(false)); wrap.appendChild(pwCard);
    if (cfg.emailEnabled) {
      var reCard = el("div", "v2-card"); reCard.style.cssText = "display:flex;flex-direction:column;gap:10px";
      reCard.appendChild(el("h2", "v2-h2", "Recovery email"));
      reCard.appendChild(el("p", "v2-sub", user.hasEmail
        ? "A recovery email is set — if you forget your password, we'll email you a reset link. Enter a new address to change it, or remove it below. It's never shown to anyone."
        : "Add an email so you can reset your password if you forget it. It's used only for reset — never shown to family, groups or admins."));
      var ref = v2Field("acEmail", "Email address", "email", "email");
      reCard.appendChild(ref.wrap);
      var reErr = el("p", "v2-alert bad"); reErr.setAttribute("role", "alert"); reErr.style.display = "none"; reCard.appendChild(reErr);
      reCard.appendChild(btn("v2-btn full", "Save recovery email", function () {
        var v = ref.input.value.trim(); reErr.style.display = "none";
        if (!v) { reErr.textContent = "Enter an email address, or use Remove below."; reErr.style.display = "block"; return; }
        api("POST", "/api/account/email", { email: v }).then(function (r) { user = r.user; toast("Recovery email saved."); render(); }).catch(function (e) { reErr.textContent = errText(e); reErr.style.display = "block"; });
      }));
      if (user.hasEmail) reCard.appendChild(btn("v2-btn sec full", "Remove recovery email", function () {
        api("POST", "/api/account/email", { email: "" }).then(function (r) { user = r.user; toast("Recovery email removed."); render(); }).catch(function () {});
      }));
      wrap.appendChild(reCard);
    }
    var dataCard = el("div", "v2-card"); dataCard.style.cssText = "display:flex;flex-direction:column;gap:12px";
    dataCard.appendChild(el("h2", "v2-h2", "Your data"));
    dataCard.appendChild(el("p", "v2-sub", "Download everything you've created, or permanently delete your account and all of its data."));
    dataCard.appendChild(btn("v2-btn sec full", "Export all my data (JSON)", exportData));
    dataCard.appendChild(btn("v2-btn sec full v2-danger-btn", "Delete my account", deleteAccount));
    wrap.appendChild(dataCard);
    var secCard = el("div", "v2-card"); secCard.style.cssText = "display:flex;flex-direction:column;gap:10px";
    secCard.appendChild(el("h2", "v2-h2", "Security"));
    secCard.appendChild(el("p", "v2-sub", "Lost a device, or shared your password? Sign Baggo out everywhere except here."));
    secCard.appendChild(btn("v2-btn sec full", "Sign out all other devices", signOutAllDevices));
    wrap.appendChild(secCard);
    var ecCard = el("div", "v2-card"); ecCard.style.cssText = "display:flex;flex-direction:column;gap:10px";
    ecCard.appendChild(el("h2", "v2-h2", "Emergency contacts"));
    ecCard.appendChild(el("p", "v2-sub", "Private to you — carry key phone numbers for emergencies. Never shown to family, groups or admins."));
    ecCard.appendChild(btn("v2-btn sec full", "Manage emergency contacts", goContacts));
    wrap.appendChild(ecCard);
    wrap.appendChild(btn("v2-btn sec full", "Log out", logout));
  }
  // Export all of the signed-in person's content as a JSON file (client-side; works offline).
  function exportData() {
    var payload = { app: "Baggo", exportedAt: new Date().toISOString(), account: { username: user.username }, trips: (S && S.trips) || [], contacts: (S && S.contacts) || [], myTemplates: (S && S.myTemplates) || [] };
    try {
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a"); a.href = url;
      a.download = "baggo-" + String(user.username || "me").toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      toast("Your data was downloaded as JSON.");
    } catch (e) { toast("Couldn't export on this device."); }
  }
  function deleteAccount() {
    confirmBox("Delete your account?", "This permanently deletes your account and all your trips, lists and items. It can't be undone.", "Delete everything", function () {
      api("DELETE", "/api/account").then(function () {
        var key = user ? user.key : null;
        if (window.BaggoSync) BaggoSync.reset();
        if (window.BaggoDB) { if (key) BaggoDB.wipeOwner(key); BaggoDB.clearSession(); }
        user = null; S = null; dirty = false; rev = 0; view = "app"; appView = "home"; closeAppMenu();
        authMode = "login"; family = null; unread = 0; groups = null; curGroup = null; shared = null; sharePanel = null; toasted = {};
        toast("Your account and all its data were deleted.");
        render();
      }).catch(function (e) { toast(errText(e)); });
    });
  }
  // ---- Emergency contacts: the user's own private data (names + phone numbers). Stored in the user
  // document like their lists, but NEVER emitted by the server's visible() filter, so they never appear
  // in any family / group / admin / share / feed response. ----
  var cEdit = null;   // null = none; {} = adding; {id,...} = editing
  function contacts() { if (S && !Array.isArray(S.contacts)) S.contacts = []; return (S && S.contacts) || []; }
  function cPersist() { if (user) touch(); else guestPersist(); }
  function goContacts() { cEdit = null; if (user) { view = "app"; appView = "contacts"; closeAppMenu(); render(); } else { gGo("contacts"); } }
  function contactsPrompt() { return btn("v2-btn sec full", "🆘 Set up emergency contacts", goContacts); }
  function saveContact(c) {
    var name = String(c.name || "").trim(), phone = String(c.phone || "").trim(), relation = String(c.relation || "").trim();
    if (!name && !phone) { cEdit.err = "Add at least a name or a phone number."; return renderContacts(); }
    if (c.id) { var ex = contacts().filter(function (x) { return x.id === c.id; })[0]; if (ex) { ex.name = name; ex.phone = phone; ex.relation = relation; } }
    else contacts().push({ id: nid(), name: name, phone: phone, relation: relation });
    cEdit = null; cPersist(); renderContacts();
  }
  function deleteContact(id) { S.contacts = contacts().filter(function (c) { return c.id !== id; }); cPersist(); renderContacts(); }
  function fmtContacts() {
    var list = contacts(); if (!list.length) return "No emergency contacts saved.";
    return "My emergency contacts:\n" + list.map(function (c) { return "• " + (c.name || "—") + (c.relation ? " (" + c.relation + ")" : "") + (c.phone ? ": " + c.phone : ""); }).join("\n");
  }
  function shareContacts() {
    var text = fmtContacts();
    if (navigator.share) { navigator.share({ title: "My emergency contacts", text: text }).catch(function () {}); }
    else { try { navigator.clipboard.writeText(text); toast("Copied to clipboard"); } catch (e) { toast("Press and hold the text to copy it."); } }
  }
  function printWalletCard() {
    var old = document.getElementById("walletCard"); if (old && old.parentNode) old.parentNode.removeChild(old);
    var card = el("div"); card.id = "walletCard";
    card.appendChild(el("h3", null, "Emergency contacts"));
    if (user) card.appendChild(el("div", "wc-owner", user.username));
    var list = contacts();
    if (!list.length) card.appendChild(el("div", "wc-row", "No contacts saved."));
    list.forEach(function (c) { var r = el("div", "wc-row"); r.appendChild(el("b", null, c.name + (c.relation ? " · " + c.relation : ""))); r.appendChild(el("span", null, c.phone || "")); card.appendChild(r); });
    document.body.appendChild(card);
    window.print();
    setTimeout(function () { if (card.parentNode) card.parentNode.removeChild(card); }, 800);
  }
  function cField(label, key, type) {
    var f = el("label", "v2-field"); f.appendChild(el("span", null, label));
    var i = el("input", "v2-input"); i.type = type || "text"; i.value = cEdit[key] || ""; i.setAttribute("aria-label", label);
    i.addEventListener("input", function () { cEdit[key] = i.value; });
    f.appendChild(i); return f;
  }
  function renderContacts() {
    if (S && !Array.isArray(S.contacts)) S.contacts = [];
    var wrap = gShell(false);
    if (user) appHeader(wrap, function () { view = "app"; appView = "home"; render(); });
    else { var top = gBrand(wrap, false); top.insertBefore(btnIcon(G.back, "Back", function () { gGo(S.trips.length ? "home" : "welcome"); }), top.firstChild); }
    wrap.appendChild(el("h1", "v2-h1", "Emergency contacts"));
    wrap.appendChild(el("p", "v2-sub", "Private to you — never shown to your family, groups or admins. Carry them with you in case of an emergency."));
    var list = contacts();
    list.forEach(function (c) {
      if (cEdit && cEdit.id === c.id) return;
      var card = el("div", "v2-rowcard");
      var topr = el("div", "top"); topr.appendChild(el("b", null, c.name || "(no name)")); card.appendChild(topr);
      var meta = [c.relation, c.phone].filter(Boolean).join(" · ");
      if (meta) card.appendChild(el("div", "v2-sub", meta));
      var acts = el("div", "row");
      if (c.phone) {
        var tel = String(c.phone).replace(/[^\d+]/g, "");
        var call = el("a", "v2-btn sec", "Call"); call.href = "tel:" + tel; call.setAttribute("aria-label", "Call " + (c.name || "contact")); acts.appendChild(call);
        var msg = el("a", "v2-btn sec", "Message"); msg.href = "sms:" + tel; msg.setAttribute("aria-label", "Message " + (c.name || "contact")); acts.appendChild(msg);
        acts.appendChild(btn("v2-btn sec", "Save to phone", function () { saveContactVcf(c); }));
      }
      acts.appendChild(btn("v2-btn sec", "Edit", function () { cEdit = Object.assign({}, c); renderContacts(); }));
      acts.appendChild(btn("v2-btn sec v2-danger-btn", "Delete", function () { deleteContact(c.id); }));
      card.appendChild(acts); wrap.appendChild(card);
    });
    if (!list.length && !cEdit) wrap.appendChild(el("p", "v2-sub", "No contacts yet. Add someone to reach in an emergency."));
    if (cEdit) {
      var form = el("div", "v2-card"); form.style.cssText = "display:flex;flex-direction:column;gap:10px";
      form.appendChild(el("h2", "v2-h2", cEdit.id ? "Edit contact" : "Add a contact"));
      if (cEdit.err) { var er = el("p", "v2-alert bad", cEdit.err); er.setAttribute("role", "alert"); form.appendChild(er); }
      form.appendChild(cField("Name", "name"));
      form.appendChild(cField("Phone", "phone", "tel"));
      form.appendChild(cField("Relation (optional)", "relation"));
      var frow = el("div"); frow.style.cssText = "display:flex;gap:10px";
      frow.appendChild(btn("v2-btn", "Save", function () { saveContact(cEdit); }));
      frow.appendChild(btn("v2-btn sec", "Cancel", function () { cEdit = null; renderContacts(); }));
      form.appendChild(frow); wrap.appendChild(form);
    } else {
      wrap.appendChild(btn("v2-btn full", "Add a contact", function () { cEdit = {}; renderContacts(); }));
    }
    if (list.length) {
      var tools = el("div"); tools.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;margin-top:4px";
      tools.appendChild(btn("v2-btn sec", "Share", shareContacts));
      tools.appendChild(btn("v2-btn sec", "Save all to phone", saveAllVcf));
      tools.appendChild(btn("v2-btn sec", "Wallet card", printWalletCard));
      wrap.appendChild(tools);
    }
  }
  // ---- Share & save helpers (no network; no runtime deps) ----
  function reducedMotion() { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } }
  function buzz(ms) { if (reducedMotion()) return; try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }
  // QR via the vendored static generator (public/vendor/qr.js). Returns a canvas; falls back to text.
  function makeQR(text) {
    if (window.BaggoQR) { try { return window.BaggoQR.canvas(text, 164); } catch (e) {} }
    var d = el("div", "v2-sub", text); return d;
  }
  // Short canvas confetti burst. Disabled under reduced-motion. Removes itself when done.
  function confetti() {
    if (reducedMotion()) return;
    var cv = el("canvas"); cv.className = "v2-confetti"; cv.setAttribute("aria-hidden", "true");
    var w = cv.width = window.innerWidth, h = cv.height = window.innerHeight;
    document.body.appendChild(cv); var ctx = cv.getContext("2d");
    var cols = ["#D83A4E", "#0E7C66", "#B45309", "#6D28D9", "#1361D1", "#FFD9C9"];
    var N = 90, P = [];
    for (var i = 0; i < N; i++) P.push({ x: w / 2 + (Math.random() - 0.5) * 80, y: h / 3, vx: (Math.random() - 0.5) * 9, vy: -6 - Math.random() * 7, g: 0.22 + Math.random() * 0.1, s: 4 + Math.random() * 5, c: cols[i % cols.length], r: Math.random() * 6 });
    var t0 = Date.now();
    (function frame() {
      var dt = Date.now() - t0; ctx.clearRect(0, 0, w, h);
      P.forEach(function (p) { p.vy += p.g; p.x += p.vx; p.y += p.vy; p.r += 0.2; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.globalAlpha = Math.max(0, 1 - dt / 1600); ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6); ctx.restore(); });
      if (dt < 1600 && cv.parentNode) requestAnimationFrame(frame); else if (cv.parentNode) cv.parentNode.removeChild(cv);
    })();
  }
  // Fire confetti + a toast once a trip crosses into fully-packed (guarded so it fires only on the transition).
  function celebrateIfComplete(t, c) {
    if (!c || !c.need || c.packed < c.need) return;
    if (celebrated[t.id]) return; celebrated[t.id] = true;
    confetti(); toast("All packed! 🎉"); buzz(20);
  }
  function shareText(title, text) {
    if (navigator.share) { navigator.share({ title: title, text: text }).catch(function () {}); return; }
    try { navigator.clipboard.writeText(text); toast("Copied"); } catch (e) { toast("Press and hold the text to copy it."); }
  }
  function shareWhatsApp(text) { window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener"); }
  // A plain-text packing list. Private (hidden) items/lists and the personal "Before you leave" list are left out.
  function formatTripText(trip) {
    var out = "🧳 " + (trip.name || "Trip") + " — packing list";
    (trip.lists || []).forEach(function (l) {
      if (l.hidden || l.kind === "leave") return;
      var items = (l.items || []).filter(function (i) { return !i.hidden; });
      if (!items.length) return;
      out += "\n\n" + (l.emoji ? l.emoji + " " : "") + l.name;
      items.forEach(function (i) { out += "\n" + (i.state === "packed" ? "✅" : "☐") + " " + i.name + (i.qty && i.qty > 1 ? " ×" + i.qty : ""); });
    });
    return out;
  }
  function copyTripList(trip) { try { navigator.clipboard.writeText(formatTripText(trip)); toast("Copied"); } catch (e) { toast("Press and hold the text to copy it."); } }
  function shareProgress(trip, c) {
    var pct = c && c.need ? Math.round(c.packed / c.need * 100) : 0;
    shareText("Baggo", "I'm " + pct + "% packed for " + (trip.name || "my trip") + " with Baggo 🧳 " + location.origin);
  }
  function emailTrip(trip) {
    var subj = "Packing list: " + (trip.name || "Trip");
    window.location.href = "mailto:?subject=" + encodeURIComponent(subj) + "&body=" + encodeURIComponent(formatTripText(trip));
  }
  // Clone a trip's structure into a fresh trip (items reset to todo, new ids, "(copy)" name, new dates).
  function cloneTrip(t) {
    var copy = JSON.parse(JSON.stringify(t));
    copy.id = nid(); copy.name = (t.name || "Trip") + " (copy)"; copy.created = Date.now(); copy.packedAt = null; copy.archived = false;
    copy.start = null; copy.end = null; copy.travelDate = null; copy.departAt = null;
    (copy.lists || []).forEach(function (l) { l.id = nid(); (l.items || []).forEach(function (i) { i.id = nid(); i.state = "todo"; }); });
    return copy;
  }
  function copyThisTrip(t) {
    var copy = cloneTrip(t); S.trips.push(copy);
    if (user) { S.curTrip = copy.id; S.curList = copy.lists[0] ? copy.lists[0].id : null; view = "app"; appView = "trip"; closeAppMenu(); touch(); render(); }
    else { S.curTrip = copy.id; gFix(); gcat = "all"; guestPersist(); gGo("trip"); }
    toast("Copied “" + (t.name || "trip") + "”.");
  }
  // "Copy a trip" from a Home screen: one trip copies straight away; several open a chooser.
  function copyTripFromHome() {
    var active = (S.trips || []).filter(function (t) { return !t.archived; });
    if (!active.length) return;
    if (active.length === 1) return copyThisTrip(active[0]);
    openModal({ title: "Copy a trip", text: "Choose a trip to duplicate — its items start unpacked and you set new dates.", input: false, select: active.map(function (t) { return [t.id, t.name]; }), ok: "Copy" }, function (_v, id) {
      var t = active.filter(function (x) { return x.id === id; })[0]; if (t) copyThisTrip(t);
    });
  }
  // Save a trip's list structure as the user's own reusable template (local-first; private).
  function saveAsTemplate(t) {
    if (!S.myTemplates) S.myTemplates = [];
    var lists = (t.lists || []).filter(function (l) { return l.kind !== "leave"; }).map(function (l) {
      return [l.name, l.emoji, l.kind || "packing", (l.items || []).filter(function (i) { return !i.hidden; }).map(function (i) { return [i.emoji, i.name, i.qty || null, i.mnf ? true : null]; })];
    });
    S.myTemplates.push({ id: "my-" + nid(), label: t.name || "My template", emoji: "⭐", lists: lists });
    cPersist(); toast("Saved as your template.");
  }
  function tripDirections(t) {
    openModal({ title: "Directions to…", text: "Type your station, airport or address.", inputType: "text", value: "", ok: "Open in Maps" }, function (v) {
      v = String(v || "").trim(); if (!v) return;
      window.open("https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(v), "_blank", "noopener");
    });
  }
  // vCards for saving contacts to the phone's address book (data download; no network).
  function vcard(c) {
    return "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:" + (c.name || "Contact") + "\r\nTEL;TYPE=CELL:" + (c.phone || "") + (c.relation ? "\r\nNOTE:" + c.relation : "") + "\r\nEND:VCARD\r\n";
  }
  function downloadFile(name, text, type) {
    try {
      var blob = new Blob([text], { type: type || "text/plain" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a"); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    } catch (e) { toast("Couldn't save the file on this device."); }
  }
  function saveContactVcf(c) { downloadFile((c.name || "contact").replace(/[^\w.-]+/g, "_") + ".vcf", vcard(c), "text/vcard"); }
  function saveAllVcf() { var list = contacts(); if (!list.length) return; downloadFile("emergency-contacts.vcf", list.map(vcard).join(""), "text/vcard"); }
  // Print just a trip's list (and "Save as PDF" via the browser's print dialog).
  function printTripList(trip) {
    var old = document.getElementById("printSheet"); if (old && old.parentNode) old.parentNode.removeChild(old);
    var sheet = el("div"); sheet.id = "printSheet";
    sheet.appendChild(el("h2", null, "🧳 " + (trip.name || "Trip")));
    (trip.lists || []).forEach(function (l) {
      if (l.hidden) return;
      sheet.appendChild(el("h3", null, (l.emoji ? l.emoji + " " : "") + l.name));
      var ul = el("ul");
      (l.items || []).filter(function (i) { return !i.hidden; }).forEach(function (i) { ul.appendChild(el("li", null, (i.state === "packed" ? "☑ " : "☐ ") + i.name + (i.qty && i.qty > 1 ? " ×" + i.qty : ""))); });
      sheet.appendChild(ul);
    });
    document.body.appendChild(sheet); window.print();
    setTimeout(function () { if (sheet.parentNode) sheet.parentNode.removeChild(sheet); }, 800);
  }
  // Bottom sheet: Share & save. opts = { trip } or { family: familyView }.
  function openShareSheet(opts) {
    opts = opts || {};
    var scrim = el("div", "v2-sheet-scrim");
    var sheet = el("div", "v2-sheet v2-sheet-share"); sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-label", "Share and save");
    function close() { if (scrim.parentNode) scrim.parentNode.removeChild(scrim); }
    scrim.addEventListener("click", function (e) { if (e.target === scrim) close(); });
    sheet.appendChild(el("div", "v2-sheet-grip"));
    sheet.appendChild(el("h2", "v2-h2", "Share & save"));
    function row(label, fn) { var b = btn("v2-btn sec full", label, function () { close(); fn(); }); sheet.appendChild(b); return b; }
    if (opts.trip) {
      var t = opts.trip, c = user ? tripCounts(t) : gCounts(t); if (user) c = { packed: c.p, need: c.need };
      row("Share list on WhatsApp", function () { shareWhatsApp(formatTripText(t)); });
      row("Share list…", function () { shareText("Packing list: " + (t.name || "Trip"), formatTripText(t)); });
      row("Copy list", function () { copyTripList(t); });
      row("Share my progress", function () { shareProgress(t, c); });
      if (t.departAt) row("Add to calendar", function () { addToCalendar(t); });
      row("Email", function () { emailTrip(t); });
      row("Print / Save as PDF", function () { printTripList(t); });
      row("Copy this trip", function () { copyThisTrip(t); });
      row("Save as my template", function () { saveAsTemplate(t); });
    }
    if (opts.family && opts.family.code) {
      var code = opts.family.code;
      sheet.appendChild(el("div", "v2-sheet-qr-wrap")).appendChild(makeQR(location.origin + "/?family=" + encodeURIComponent(code)));
      sheet.appendChild(el("p", "v2-sub", "Scan to open Baggo and join with code " + fmtCode(code) + "."));
      row("Copy family code", function () { famCopyCode(code); });
      row("Share family code", function () { famShare(code); });
    }
    sheet.appendChild(btn("v2-btn full", "Close", close));
    scrim.appendChild(sheet); document.body.appendChild(scrim);
  }
  function loadAdmin() {
    Promise.all([api("GET", "/api/admin/users"), api("GET", "/api/admin/feed"), api("GET", "/api/admin/overview"), api("GET", "/api/admin/groups")]).then(function (r) {
      adminUsers = r[0].users; adminFeed = r[1].events; adminTrips = r[2].trips; adminGroups = r[3].groups; if (view === "admin") render();
    }).catch(function (e) { if (e.status === 401) sessionExpired(); else { flash = { error: errText(e) }; render(); } });
  }
  function v2Bar(packed, need) {
    var pct = need ? Math.round(packed / need * 100) : 0;
    var pr = el("div", "v2-progress"); pr.setAttribute("role", "progressbar"); pr.setAttribute("aria-valuemin", "0"); pr.setAttribute("aria-valuemax", String(need)); pr.setAttribute("aria-valuenow", String(packed)); pr.setAttribute("aria-label", pct + "% packed");
    var fi = document.createElement("i"); fi.style.width = pct + "%"; pr.appendChild(fi); return pr;
  }
  function renderAdmin() {
    var wrap = gShell(false); appHeader(wrap, function () { appGo("home"); });
    wrap.appendChild(el("h1", "v2-h1", "Admin"));
    wrap.appendChild(el("p", "v2-sub", "Who's going where, who packed what, and everyone's accounts. Private items stay hidden."));
    if (flash) {
      var fb = el("div", "v2-alert " + (flash.error ? "bad" : "good"));
      if (flash.error) fb.textContent = flash.error;
      else { fb.appendChild(el("div", null, flash.title || "Done.")); if (flash.password) fb.appendChild(el("div", "v2-sub", "Temporary password: " + flash.password + " — copy it now, it won't be shown again.")); }
      wrap.appendChild(fb);
    }
    var tabs = el("div", "v2-listtabs"); tabs.setAttribute("role", "tablist"); tabs.setAttribute("aria-label", "Admin sections");
    [["people", "People"], ["trips", "Trips"], ["families", "Families"], ["groups", "Groups"], ["activity", "Activity"]].forEach(function (x) {
      var b = el("button", "v2-tab"); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", adminTab === x[0] ? "true" : "false"); b.appendChild(document.createTextNode(x[1]));
      b.addEventListener("click", function () { adminTab = x[0]; render(); }); tabs.appendChild(b);
    });
    wrap.appendChild(tabs);
    if (!adminUsers) { wrap.appendChild(el("p", "v2-sub", "Loading…")); return; }
    if (adminTab === "activity") {
      if (!adminFeed || !adminFeed.length) { wrap.appendChild(el("p", "v2-sub", "No activity yet.")); return; }
      var fd = el("div", "v2-feed"); adminFeed.forEach(function (ev) { var r = el("div", "v2-feedrow"); r.appendChild(el("span", null, feedLine(ev))); r.appendChild(el("span", "when", ago(ev.t))); fd.appendChild(r); }); wrap.appendChild(fd); return;
    }
    if (adminTab === "families") {
      // Group every account by its family (circle) code — built from the users list, no extra call.
      var fam = {};
      adminUsers.forEach(function (u) { var k = u.circle || "__none__"; (fam[k] = fam[k] || []).push(u); });
      var codes = Object.keys(fam).filter(function (k) { return k !== "__none__"; }).sort();
      if (!codes.length) { wrap.appendChild(el("p", "v2-sub", "No families yet. A family forms when someone creates a code in Together and others join it.")); }
      codes.forEach(function (code) {
        var mem = fam[code];
        var c = el("div", "v2-rowcard"); c.setAttribute("data-family", code);
        var top = el("div", "top"); top.appendChild(el("b", null, "👪 " + fmtCode(code))); top.appendChild(el("span", "v2-by", mem.length + (mem.length === 1 ? " person" : " people"))); c.appendChild(top);
        c.appendChild(el("div", "v2-stat", mem.map(function (u) { return u.username + (u.role === "admin" ? " (admin)" : ""); }).join(", ")));
        wrap.appendChild(c);
      });
      var none = fam["__none__"];
      if (none && none.length) {
        wrap.appendChild(el("h2", "v2-h2", "Not in a family (" + none.length + ")"));
        wrap.appendChild(el("p", "v2-sub", none.map(function (u) { return u.username; }).join(", ")));
      }
      return;
    }
    if (adminTab === "groups") {
      if (!adminGroups.length) { wrap.appendChild(el("p", "v2-sub", "No groups yet.")); return; }
      adminGroups.forEach(function (g) {
        var c = el("div", "v2-rowcard"); c.setAttribute("data-group-card", g.name);
        var top = el("div", "top"); top.appendChild(el("b", null, "👥 " + g.name)); top.appendChild(el("span", "v2-by", fmtCode(g.code))); c.appendChild(top);
        c.appendChild(el("div", "v2-stat", "👤 " + (g.members.length ? g.members.join(", ") : "nobody") + " · 📅 " + dayWords(g.travelDate) + " · " + g.packed + "/" + g.need + " packed"));
        c.appendChild(v2Bar(g.packed, g.need)); wrap.appendChild(c);
      });
      return;
    }
    if (adminTab === "trips") {
      if (!adminTrips.length) { wrap.appendChild(el("p", "v2-sub", "No trips yet.")); return; }
      adminTrips.forEach(function (t) {
        var c = el("div", "v2-rowcard"); c.setAttribute("data-trip", t.username + "|" + t.trip);
        var top = el("div", "top"); top.appendChild(el("b", null, "👤 " + t.username)); if (t.packedAt) top.appendChild(el("span", "v2-by", "✅ packed")); c.appendChild(top);
        c.appendChild(el("div", "v2-stat", "✈️ " + t.trip + " · 📅 " + dayWords(t.travelDate) + " · " + t.packed + "/" + t.need + " packed"));
        c.appendChild(v2Bar(t.packed, t.need)); wrap.appendChild(c);
      });
      return;
    }
    // people tab: add a member + the list
    var addCard = el("div", "v2-card"); addCard.style.cssText = "display:flex;flex-direction:column;gap:12px";
    addCard.appendChild(el("h2", "v2-h2", "Add a family member"));
    var form = document.createElement("form"); form.noValidate = true; form.style.cssText = "display:flex;flex-direction:column;gap:12px";
    var n = v2Field("uName", "Name", "text", "off"), p = v2Field("uPass", "Temporary password", "text", "off", "blank = make one for them");
    form.appendChild(n.wrap); form.appendChild(p.wrap);
    var go = el("button", "v2-btn full", "Create account"); go.type = "submit"; form.appendChild(go);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      api("POST", "/api/admin/users", { username: n.input.value.trim(), password: p.input.value || undefined }).then(function (r) {
        flash = { title: "✅ Created " + r.user.username, password: r.password }; loadAdmin(); render();
      }).catch(function (e) { flash = { error: errText(e) }; render(); });
    });
    addCard.appendChild(form); wrap.appendChild(addCard);
    wrap.appendChild(el("h2", "v2-h2", "People (" + adminUsers.length + ")"));
    adminUsers.forEach(function (u) {
      var c = el("div", "v2-rowcard"); c.setAttribute("data-user", u.key);
      var top = el("div", "top"); top.appendChild(el("b", null, u.username));
      if (u.role === "admin") top.appendChild(el("span", "v2-you", "admin"));
      if (u.mustChange) top.appendChild(el("span", "v2-by", "must reset pw")); c.appendChild(top);
      c.appendChild(el("div", "v2-stat", "joined " + fmtDate(u.createdAt) + " · " + u.trips + (u.trips === 1 ? " trip" : " trips") + ", " + u.items + " shared" + (u.privateItems ? " · 🙈 " + u.privateItems + " private" : "") + (u.circle ? " · code " + u.circle : " · no family")));
      var acts = el("div"); acts.style.cssText = "display:flex;flex-wrap:wrap;gap:8px";
      acts.appendChild(btn("v2-btn sec", "View lists", function () { viewUser(u); }));
      if (u.role !== "admin") {
        acts.appendChild(btn("v2-btn sec", "Reset password", function () {
          openModal({ title: "Reset password for " + u.username, text: "Leave empty to make a random password.", placeholder: "new password (optional)", ok: "Reset", optional: true }, function (v) { resetPassword(u, v); });
        }));
        acts.appendChild(btn("v2-btn sec v2-danger-btn", "Delete", function () {
          confirmBox("Delete " + u.username + "?", "Their account and all their lists will be removed for good.", "Delete", function () {
            api("DELETE", "/api/admin/users/" + encodeURIComponent(u.key)).then(function () { flash = { title: "🗑️ Deleted " + u.username }; loadAdmin(); }).catch(function (e) { flash = { error: errText(e) }; render(); });
          });
        }));
      }
      c.appendChild(acts); wrap.appendChild(c);
    });
  }
  function resetPassword(u, custom) {
    api("POST", "/api/admin/users/" + encodeURIComponent(u.key) + "/reset", custom ? { password: custom } : {}).then(function (r) {
      flash = { title: "🔑 New password for " + u.username, password: r.password }; loadAdmin(); render();
    }).catch(function (e) { flash = { error: errText(e) }; render(); });
  }
  function viewUser(u) {
    api("GET", "/api/admin/users/" + encodeURIComponent(u.key) + "/data").then(function (r) { adminDetail = r; view = "adminuser"; render(); }).catch(function (e) { flash = { error: errText(e) }; render(); });
  }
  // Read-only view of someone's lists (admin → a user). Reuses the v2 read-only item rows.
  function renderReadOnly(o) {
    var wrap = gShell(false);
    var top = v2Brandbar(wrap); top.insertBefore(btnIcon(G.back, "Back", o.onBack), top.firstChild);
    wrap.appendChild(el("h1", "v2-h1", o.username + (o.you ? " (you)" : "") + "’s lists"));
    wrap.appendChild(el("p", "v2-sub", "Read-only · last saved " + fmtDateTime(o.updatedAt) + "." + (o.privateItems ? " " + o.privateItems + " private item" + (o.privateItems === 1 ? "" : "s") + " hidden." : "")));
    var trips = (o.data && o.data.trips) || [];
    if (!trips.length) { wrap.appendChild(el("p", "v2-sub", "Nothing shared yet.")); return; }
    trips.forEach(function (t) {
      var card = el("div", "v2-card"); card.style.cssText = "display:flex;flex-direction:column;gap:10px";
      var hh = el("div"); hh.style.cssText = "display:flex;align-items:baseline;justify-content:space-between;gap:10px";
      var left = el("div"); left.appendChild(el("div", "v2-h2", "✈️ " + t.name)); if (t.travelDate) left.appendChild(el("div", "v2-meta", "📅 " + dayWords(t.travelDate))); hh.appendChild(left);
      var pk = 0, nn = 0; (t.lists || []).forEach(function (l) { (l.items || []).forEach(function (i) { if (i.state === "packed") { pk++; nn++; } else if (i.state !== "skip") nn++; }); });
      hh.appendChild(el("span", "v2-pct", nn ? Math.round(pk / nn * 100) + "% packed" : "—")); card.appendChild(hh);
      (t.lists || []).forEach(function (l) {
        card.appendChild(el("div", "v2-kicker", (l.emoji ? l.emoji + " " : "") + l.name));
        var box = el("div", "v2-ro");
        if (!l.items || !l.items.length) { var e = el("div", "v2-roitem"); e.appendChild(el("span", "st")); e.appendChild(el("span", "nm", "Nothing here")); box.appendChild(e); }
        else l.items.forEach(function (i) { box.appendChild(roItem(i)); });
        card.appendChild(box);
      });
      wrap.appendChild(card);
    });
  }
  function renderAdminUser() {
    renderReadOnly({ onBack: function () { view = "admin"; adminDetail = null; render(); }, username: adminDetail.username, data: adminDetail.data, updatedAt: adminDetail.updatedAt, privateItems: adminDetail.privateItems });
  }

  /* ================= family ================= */
  function loadFamily() {
    return api("GET", "/api/family").then(function (r) {
      family = r; unread = 0; if (view === "family") render(); else renderSide();
      if (r.circle) api("POST", "/api/family/seen", {}).catch(function () { });
    }).catch(function (e) { if (e.status === 401) sessionExpired(); });
  }
  function leaveFamily() {
    confirmBox("Leave this family?", "You'll stop seeing each other's lists and activity. You can join again with the code.", "Leave", function () {
      api("POST", "/api/family/leave", {}).then(function (r) { family = r; render(); }).catch(function (e) { flash = { error: errText(e) }; render(); });
    });
  }
  function viewMember(m) {
    api("GET", "/api/family/" + encodeURIComponent(m.key)).then(function (r) { member = r; view = "member"; render(); }).catch(function (e) { flash = { error: errText(e) }; render(); });
  }
  /* ---- v2 Together / Member (signed-in). The v1 sidebar is hidden by gShell; a
     Back control returns to the trips app (Together) or to Together (Member). ---- */
  var famErr = null, famReconnect = false;
  var AVCOLORS = ["#0E7C66", "#B45309", "#6D28D9", "#D83A4E", "#1361D1"];
  function initials(name) {
    var s = String(name || "").trim(); if (!s) return "?";
    var parts = s.split(/\s+/);
    return (parts[0].charAt(0) + (parts[1] ? parts[1].charAt(0) : "")).toUpperCase();
  }
  function avatarColor(name) {
    var s = String(name || ""), h = 0, i;
    for (i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return AVCOLORS[h % AVCOLORS.length];
  }
  // Member-card headline: progress across the trips they share. "% packed" is literal
  // progress (packed of packed+to-go), not a readiness score — skipped items don't count.
  function famAgg(m) {
    var p = 0, n = 0; (m.trips || []).forEach(function (t) { p += t.packed || 0; n += t.need || 0; });
    return { p: p, n: n, pct: n ? Math.round(p / n * 100) : 0 };
  }
  function famConnect(code) {
    var c = String(code || "").trim();
    if (!c) { famErr = "Enter your family's code."; return render(); }
    joinByCode(c, function (err) { if (err) { famErr = errText(err); render(); } });
  }
  function famCreate() {
    api("POST", "/api/family/create", {}).then(function (r) {
      family = r; unread = 0; famErr = null; famReconnect = false; render();
    }).catch(function (e) { famErr = errText(e); render(); });
  }
  // Copy/share use the RAW code (what joins); the screen shows it prettified with fmtCode.
  function famCopyCode(code) { try { navigator.clipboard.writeText(code); toast("Code copied"); } catch (e) { toast("Press and hold the code to copy it."); } }
  function famShare(code) {
    if (navigator.share) { navigator.share({ title: "Baggo", text: "Join my family on Baggo — our code is " + code, url: location.origin + "/?family=" + encodeURIComponent(code) }).catch(function () {}); }
    else famCopyCode(code);
  }
  function renderFamily(main) {
    var wrap = gShell(false);
    var top = gBrand(wrap, false);
    top.insertBefore(btnIcon(G.back, "Back to home", function () { famErr = null; famReconnect = false; appGo("home"); }), top.firstChild);
    wrap.appendChild(el("h1", "v2-h1", "Together"));
    if (!family) { wrap.appendChild(el("p", "v2-sub", "Loading…")); return; }
    if (!family.circle || famReconnect) {
      var c = el("div", "v2-card"); c.style.cssText = "display:flex;flex-direction:column;gap:12px";
      c.appendChild(el("h2", "v2-h2", "Connect with your family"));
      c.appendChild(el("p", "v2-sub", "Everyone in the same family is connected: you'll see who's going where and what they've packed, and they'll see you. Your private items, lists and trips stay private."));
      // Option 1 — create a new family and get a code to share.
      c.appendChild(btn("v2-btn full", "Create a family", famCreate));
      c.appendChild(el("p", "v2-sub", "Start a new family and get a code to share with everyone."));
      // Option 2 — join an existing family with a code someone shared.
      c.appendChild(el("h2", "v2-h2", "Join a family"));
      var f = el("label", "v2-field"); f.appendChild(el("span", null, "Family code"));
      var inp = el("input", "v2-input"); inp.setAttribute("aria-label", "Family code"); inp.placeholder = "family code"; inp.autocomplete = "off"; if (famErr) inp.setAttribute("aria-invalid", "true");
      if (pendingFamily) { inp.value = pendingFamily; pendingFamily = null; }   // pre-fill from a scanned "?family=" link, once
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); famConnect(inp.value); } });
      f.appendChild(inp); c.appendChild(f);
      if (famErr) { var er = el("p", "v2-err", famErr); er.setAttribute("role", "alert"); c.appendChild(er); }
      c.appendChild(btn("v2-btn sec full", "Join a family", function () { famConnect(inp.value); }));
      if (family.circle) c.appendChild(btn("v2-btn sec full", "Cancel", function () { famErr = null; famReconnect = false; render(); }));
      wrap.appendChild(c); return;
    }
    // The family's shared join code, prominent near the top, with Copy / Share.
    if (family.code) {
      var cc = el("div", "v2-share");
      cc.appendChild(el("div", "v2-sub", "Your family code — share it to invite others"));
      cc.appendChild(el("div", "code", fmtCode(family.code)));
      var crow = el("div", "row");
      crow.appendChild(btn("v2-btn sec", "Copy code", function () { famCopyCode(family.code); }));
      crow.appendChild(btn("v2-btn sec", "Share", function () { famShare(family.code); }));
      crow.appendChild(btn("v2-btn sec", "Share & save", function () { openShareSheet({ family: family }); }));
      cc.appendChild(crow); wrap.appendChild(cc);
    }
    var n = family.circle.members;
    wrap.appendChild(el("p", "v2-sub", n + (n === 1 ? " person is" : " people are") + " connected. Tap a name to see what they chose and packed."));
    if (family.unread) wrap.appendChild(el("p", "v2-meta", "🔔 " + family.unread + " new since you last looked"));
    // Family trips: every shared (non-private) trip across members, front and centre — so the screen
    // is worth something the moment you join, not just a list of names. Private trips are already
    // filtered out server-side (summarize runs on the visible view), so nothing hidden leaks here.
    var allTrips = [];
    family.members.forEach(function (m) { (m.trips || []).forEach(function (t) { allTrips.push({ m: m, t: t }); }); });
    allTrips.sort(function (a, b) { var ad = a.t.travelDate || "9999-99", bd = b.t.travelDate || "9999-99"; return ad < bd ? -1 : ad > bd ? 1 : 0; });
    if (allTrips.length) {
      wrap.appendChild(el("h2", "v2-h2", "Trips you're packing for together"));
      var tl = el("div", "v2-memgrid"); tl.style.marginBottom = "6px";   // flex column on phones, grid on desktop
      allTrips.forEach(function (x) {
        var t = x.t, m = x.m;
        var card = el("button", "v2-card"); card.type = "button"; card.style.cssText = "display:block;width:100%;text-align:left";
        card.setAttribute("aria-label", t.name + " — " + (m.you ? "your trip" : m.username + "'s trip") + ", " + t.packed + " of " + t.need + " packed");
        var head = el("div"); head.style.cssText = "display:flex;align-items:center;gap:8px;margin-bottom:6px";
        var av = el("div", "v2-avatar", initials(m.username)); av.style.background = avatarColor(m.username); av.style.flex = "none"; av.setAttribute("aria-hidden", "true");
        head.appendChild(av);
        var ht = el("b"); ht.style.cssText = "flex:1;min-width:0;overflow-wrap:anywhere"; ht.textContent = t.name; head.appendChild(ht);
        card.appendChild(head);
        card.appendChild(el("div", "v2-sub", (m.you ? "You" : m.username) + (t.travelDate ? " · " + dayWords(t.travelDate) : "") + " · " + t.packed + "/" + t.need + " packed"));
        card.appendChild(v2Bar(t.packed, t.need));
        card.addEventListener("click", function () { viewMember(m); });
        tl.appendChild(card);
      });
      wrap.appendChild(tl);
    } else {
      var es = el("div", "v2-card"); es.style.cssText = "display:flex;flex-direction:column;gap:10px";
      es.appendChild(el("p", "v2-sub", "No shared trips yet. Plan a trip and everyone here will see it — anything you mark private (🙈) stays yours alone."));
      es.appendChild(btn("v2-btn full", "Plan a trip", function () { view = "app"; newTripV2(); }));
      wrap.appendChild(es);
    }
    wrap.appendChild(el("h2", "v2-h2", "People"));
    var people = el("div", "v2-memgrid");
    family.members.forEach(function (m) {
      var ag = famAgg(m);
      var row = el("button", "v2-member"); row.type = "button"; row.setAttribute("data-member", m.key);
      row.setAttribute("aria-label", "See " + (m.you ? "your shared lists" : m.username + "'s lists"));
      var av = el("div", "v2-avatar", initials(m.username)); av.style.background = avatarColor(m.username); av.setAttribute("aria-hidden", "true");
      row.appendChild(av);
      var info = el("div", "mi");
      var nm = el("b"); nm.appendChild(document.createTextNode(m.username)); if (m.you) nm.appendChild(el("span", "v2-you", "you")); info.appendChild(nm);
      var sub = m.trips && m.trips.length ? (m.trips.length + (m.trips.length === 1 ? " trip" : " trips") + " · " + (m.lastSaved ? ago(m.lastSaved) : "no activity yet")) : "No trips shared yet";
      info.appendChild(el("small", null, sub));
      row.appendChild(info);
      row.appendChild(el("span", "v2-pct", ag.n ? ag.pct + "% packed" : "—"));
      row.addEventListener("click", function () { viewMember(m); });
      people.appendChild(row);
    });
    wrap.appendChild(people);
    wrap.appendChild(el("h2", "v2-h2", "Recent activity"));
    if (!family.feed || !family.feed.length) wrap.appendChild(el("p", "v2-sub", "Nothing yet. When someone packs or adds something, it shows up here."));
    else {
      var fd = el("div", "v2-feed");
      family.feed.forEach(function (ev) { var r = el("div", "v2-feedrow"); r.appendChild(el("span", null, feedLine(ev))); r.appendChild(el("span", "when", ago(ev.t))); fd.appendChild(r); });
      wrap.appendChild(fd);
    }
    var tools = el("div"); tools.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin-top:4px";
    tools.appendChild(btn("v2-btn sec", "Use a different code", function () { famErr = null; famReconnect = true; render(); }));
    tools.appendChild(btn("v2-btn sec", "Leave family", leaveFamily));
    wrap.appendChild(tools);
  }
  function roDot() {
    var ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg");
    s.setAttribute("width", 16); s.setAttribute("height", 16); s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", 2); s.setAttribute("aria-hidden", "true");
    var c = document.createElementNS(ns, "circle"); c.setAttribute("cx", 12); c.setAttribute("cy", 12); c.setAttribute("r", 8); s.appendChild(c); return s;
  }
  function roItem(i) {
    var st = i.state === "packed" ? "packed" : i.state === "skip" ? "skip" : "todo";
    var row = el("div", "v2-roitem" + (st === "packed" ? " packed" : st === "skip" ? " skip" : ""));
    var mark = el("span", "st");
    if (st === "packed") mark.appendChild(gsvg(G.tick));
    else if (st === "skip") mark.appendChild(gsvg(G.skip));
    else mark.appendChild(roDot());
    row.appendChild(mark);
    row.appendChild(el("span", "nm", (i.emoji ? i.emoji + " " : "") + i.name));
    return row;
  }
  function renderMember(main) {
    var wrap = gShell(false);
    var top = gBrand(wrap, false);
    top.insertBefore(btnIcon(G.back, "Back to Together", function () { view = "family"; member = null; render(); loadFamily(); }), top.firstChild);
    wrap.appendChild(el("h1", "v2-h1", member.you ? "Your shared lists" : member.username + "’s lists"));
    wrap.appendChild(el("p", "v2-sub", "View only" + (member.updatedAt ? " · updated " + fmtDateTime(member.updatedAt) : "") + ". Private items stay hidden."));
    var trips = (member.data && member.data.trips) || [];
    if (!trips.length) { wrap.appendChild(el("p", "v2-sub", (member.you ? "You haven’t" : "They haven’t") + " shared any trips yet.")); return; }
    trips.forEach(function (t) {
      var card = el("div", "v2-card"); card.style.cssText = "display:flex;flex-direction:column;gap:10px";
      var h = el("div"); h.style.cssText = "display:flex;align-items:baseline;justify-content:space-between;gap:10px";
      var left = el("div"); left.appendChild(el("div", "v2-h2", "✈️ " + t.name));
      if (t.travelDate) left.appendChild(el("div", "v2-meta", "📅 " + dayWords(t.travelDate)));
      h.appendChild(left);
      var p = 0, n = 0; (t.lists || []).forEach(function (l) { (l.items || []).forEach(function (i) { if (i.state === "packed") { p++; n++; } else if (i.state !== "skip") n++; }); });
      h.appendChild(el("span", "v2-pct", n ? Math.round(p / n * 100) + "% packed" : "—"));
      card.appendChild(h);
      (t.lists || []).forEach(function (l) {
        card.appendChild(el("div", "v2-kicker", (l.emoji ? l.emoji + " " : "") + l.name));
        var box = el("div", "v2-ro");
        if (!l.items || !l.items.length) { var e = el("div", "v2-roitem"); e.appendChild(el("span", "st")); e.appendChild(el("span", "nm", "Nothing shared here")); box.appendChild(e); }
        else l.items.forEach(function (i) { box.appendChild(roItem(i)); });
        card.appendChild(box);
      });
      wrap.appendChild(card);
    });
  }
  function pollUnread() {
    if (!user || document.hidden) return;
    if (view === "family") { loadFamily(); return; }
    api("GET", "/api/family/unread").then(function (r) { if (r.unread !== unread) { unread = r.unread; renderSide(); } }).catch(function () { });
  }
  setInterval(pollUnread, 20000);


  /* ================= toast + notifications ================= */
  function toast(text) {
    var t = $("toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; t.setAttribute("role", "status"); t.setAttribute("aria-live", "polite"); document.body.appendChild(t); }
    t.textContent = text; t.className = "toast show";
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = "toast"; }, 5500);
  }
  function browserNotify(title, body) {
    if (!("Notification" in window) || Notification.permission !== "granted" || !document.hidden) return;
    try { new Notification(title, { body: body, icon: "/icons/icon-192.png" }); } catch (e) { }
  }
  function enableAlerts() {
    if (!("Notification" in window)) { toast("This browser can't show alerts."); return; }
    Notification.requestPermission().then(function (p) { toast(p === "granted" ? "🔔 Alerts are on while the app is open." : "Alerts are off."); render(); });
  }
  function copyText(txt) { try { navigator.clipboard.writeText(txt); toast("Copied ✓"); } catch (e) { toast("Press and hold the text to copy it."); } }
  function fmtCode(c) { return c ? c.slice(0, 4) + "-" + c.slice(4) : ""; }

  /* ================= sharing code (view only) ================= */
  var sharePanel = null, shared = null;
  function toggleSharePanel(t) {
    if (sharePanel && sharePanel.tripId === t.id) { sharePanel = null; render(); return; }
    sharePanel = { tripId: t.id, code: undefined, error: null }; render();
    flush().then(function () { return api("GET", "/api/share/" + t.id); }).then(function (r) { if (sharePanel && sharePanel.tripId === t.id) { sharePanel.code = r.code; render(); } })
      .catch(function (e) { if (sharePanel) { sharePanel.code = null; sharePanel.error = errText(e); render(); } });
  }
  function makeShare(t, tries) {
    flush().then(function () { return api("POST", "/api/share/" + t.id); }).then(function (r) { sharePanel.code = r.code; sharePanel.error = null; render(); })
      .catch(function (e) { if (e.status === 404 && (tries || 0) < 3) setTimeout(function () { makeShare(t, (tries || 0) + 1); }, 900); else { sharePanel.error = errText(e); render(); } });
  }
  function stopShare(t) { api("DELETE", "/api/share/" + t.id).then(function () { sharePanel.code = null; render(); }).catch(function (e) { sharePanel.error = errText(e); render(); }); }
  function buildSharePanel(t) {
    var box = el("div", "flash share"); box.setAttribute("role", "status");
    box.appendChild(el("div", null, "🔗 Share “" + t.name + "” (view only)"));
    if (sharePanel.error) box.appendChild(el("div", "err", sharePanel.error));
    if (sharePanel.code === undefined) { box.appendChild(el("div", null, "Loading…")); return box; }
    if (t.hidden) { box.appendChild(el("div", null, "This trip is private (🙈). Tap the 👁️ at the top to share it first.")); return box; }
    if (!sharePanel.code) {
      box.appendChild(el("p", "fine", "Make a sharing code so friends and family can look at this list. They can't edit or delete anything, and your 🙈 private items and your “Before you leave” reminders stay hidden."));
      box.appendChild(btn("btn", "Create sharing code", function () { makeShare(t); }));
      return box;
    }
    var c = el("code", "bigcode", fmtCode(sharePanel.code)); c.id = "shareCode"; box.appendChild(c);
    var link = location.origin + "/?code=" + sharePanel.code;
    var row = el("div", "uacts"); row.style.marginTop = "8px";
    row.appendChild(btn("", "Copy code", function () { copyText(fmtCode(sharePanel.code)); })); row.appendChild(btn("", "Copy link", function () { copyText(link); }));
    row.appendChild(btn("", "🔄 New code", function () { makeShare(t); })); row.appendChild(btn("danger", "⛔ Stop sharing", function () { stopShare(t); }));
    box.appendChild(row);
    box.appendChild(el("p", "fine", "Anyone with this code can view the list. Making a new code stops the old one."));
    return box;
  }
  function askSharedCode() {
    closeSide();
    openModal({ title: "Open a shared list 🔗", text: "Type the sharing code a friend gave you. You can look at the list, but not change it.", placeholder: "ABCD-2345", ok: "Open" }, function (code) { openShared(code); });
  }
  function openShared(code) {
    return api("GET", "/api/shared/" + encodeURIComponent(String(code).replace(/[^A-Za-z0-9]/g, ""))).then(function (r) {
      shared = { code: code, ownerName: r.ownerName, trip: r.trip, updatedAt: r.updatedAt }; if (user) view = "shared"; render();
      try { history.replaceState(null, "", location.pathname); } catch (e) { }
    }).catch(function (e) { if (user) { flash = { error: errText(e) }; view = "app"; toast(errText(e)); render(); } else { expiredMsg = errText(e); render(); } });
  }
  setInterval(function () {
    if (!shared || document.hidden || !(view === "shared" || !user)) return;
    api("GET", "/api/shared/" + encodeURIComponent(String(shared.code).replace(/[^A-Za-z0-9]/g, ""))).then(function (r) { if (!shared) return; shared.trip = r.trip; shared.updatedAt = r.updatedAt; shared.ownerName = r.ownerName; render(); }).catch(function () { });
  }, 15000);
  function renderShared() {
    var wrap = gShell(false);
    var top = v2Brandbar(wrap);
    top.insertBefore(btnIcon(G.back, user ? "Back to my trips" : "Back", function () { shared = null; view = "app"; if (user) appView = "home"; render(); }), top.firstChild);
    var t = shared.trip;
    wrap.appendChild(el("h1", "v2-h1", "👀 " + shared.ownerName + "'s " + t.name));
    wrap.appendChild(el("p", "v2-sub", "View only · updated " + fmtDateTime(shared.updatedAt) + ". You can look, but you can't change anything."));
    var card = el("div", "v2-card"); card.style.cssText = "display:flex;flex-direction:column;gap:10px";
    var h = el("div"); h.style.cssText = "display:flex;align-items:baseline;justify-content:space-between;gap:10px";
    var left = el("div"); left.appendChild(el("div", "v2-h2", "✈️ " + t.name));
    if (t.travelDate) left.appendChild(el("div", "v2-meta", "📅 " + dayWords(t.travelDate)));
    h.appendChild(left);
    var p = 0, n = 0; (t.lists || []).forEach(function (l) { (l.items || []).forEach(function (i) { if (i.state === "packed") { p++; n++; } else if (i.state !== "skip") n++; }); });
    h.appendChild(el("span", "v2-pct", n ? Math.round(p / n * 100) + "% packed" : "—")); card.appendChild(h);
    (t.lists || []).forEach(function (l) {
      card.appendChild(el("div", "v2-kicker", (l.emoji ? l.emoji + " " : "") + l.name));
      var box = el("div", "v2-ro");
      if (!l.items || !l.items.length) { var e = el("div", "v2-roitem"); e.appendChild(el("span", "st")); e.appendChild(el("span", "nm", "Nothing here")); box.appendChild(e); }
      else l.items.forEach(function (i) { box.appendChild(roItem(i)); });
      card.appendChild(box);
    });
    wrap.appendChild(card);
    if (!user) {
      var links = el("div", "v2-linkrow");
      links.appendChild(btn("v2-btn full", "Create your own Baggo account", function () { shared = null; authMode = "signup"; render(); }));
      wrap.appendChild(links); v2Footer(wrap);
    }
  }
  function renderSharedGuest() { renderShared(); }

  /* ================= group travel checklists ================= */
  var pendingGroup = null, pendingFamily = null, groups = null, curGroup = null, groupListId = null, toasted = {}, groupTick = 0;
  function groupLine(e) {
    var n = e.n, ic = { pack: "✅", skip: "🚫", add: "➕", remove: "➖", unpack: "↩️" }[e.k], verb = { pack: "packed", skip: "skipped", add: "added", remove: "removed", unpack: "un-packed" }[e.k];
    switch (e.k) {
      case "created": return "🎉 " + n + " created the group";
      case "join": return "👋 " + n + " joined the group";
      case "leave": return "🚪 " + n + " left the group";
      case "list": return "📋 " + n + " added the checklist “" + e.list + "”";
      case "removelist": return "🗑️ " + n + " removed the checklist “" + e.list + "”";
      case "date": return "📅 " + n + (e.date ? " set the travel date to " + e.date : " cleared the travel date");
      case "rename": return "✏️ " + n + " renamed the group to “" + e.name + "”";
      default: return ic + " " + n + " " + verb + " " + e.emoji + " " + e.item + (e.list ? " · " + e.list : "");
    }
  }
  function updateBell() {
    var b = $("bell"); if (!b) return; var n = groups ? groups.unread : 0;
    b.textContent = "🔔 " + n; b.hidden = !n; b.setAttribute("aria-label", n + " new change" + (n === 1 ? "" : "s") + " in your groups");
  }
  function notifyGroups(r, first) {
    var key = function (g, e) { return g.id + ":" + e.t + ":" + e.u + ":" + e.k; };
    if (first) { if (r.unread > 0) toast("🔔 " + r.unread + " new change" + (r.unread === 1 ? "" : "s") + " in your groups"); r.groups.forEach(function (g) { g.latest.forEach(function (e) { toasted[key(g, e)] = 1; }); }); return; }
    r.groups.forEach(function (g) {
      g.latest.slice().reverse().forEach(function (e) {
        var k = key(g, e); if (toasted[k]) return; toasted[k] = 1;
        toast("🔔 " + groupLine(e) + "  ·  " + g.name); browserNotify(g.name, groupLine(e));
      });
    });
  }
  function loadGroups() {
    return api("GET", "/api/groups").then(function (r) { var first = !groups; groups = r; notifyGroups(r, first); renderSide(); updateBell(); }).catch(function (e) { if (e.status === 401) sessionExpired(); });
  }
  function openBell() {
    if (!groups || !groups.groups.length) return loadGroups();
    var best = groups.groups.slice().sort(function (a, b) { return b.unread - a.unread; })[0]; openGroup(best.id);
  }
  function showGroup(r) {
    var last = 0; r.feed.forEach(function (e) { last = Math.max(last, e.t); });
    r._lastT = last; curGroup = r; view = "group"; closeSide();
    if (!r.lists.some(function (l) { return l.id === groupListId; })) groupListId = r.lists[0] ? r.lists[0].id : null;
    render(); api("POST", "/api/groups/" + r.group.id + "/seen", {}).then(loadGroups).catch(function () { });
  }
  function openGroup(id) { api("GET", "/api/groups/" + id).then(showGroup).catch(function (e) { toast(errText(e)); }); }
  function newGroup() {
    closeSide();
    openModal({ title: "Create a group checklist 👥", text: "Give it a name, like “Family trip crew”. You'll get a code to share, so everyone can pack together.", placeholder: "Group name", ok: "Create group" }, function (name) {
      api("POST", "/api/groups", { name: name }).then(showGroup).catch(function (e) { toast(errText(e)); });
    });
  }
  // One join for both systems: try the code as a group first (groups validate and 404 on a bad
  // code), then fall back to joining it as a family. So a family OR group code works in either box.
  function joinByCode(code, cb) {
    var c = String(code || "").trim();
    if (!c) { if (cb) cb(new Error("empty")); return; }
    api("POST", "/api/groups/join", { code: c }).then(function (r) { showGroup(r); if (cb) cb(null, "group"); }).catch(function () {
      api("POST", "/api/family/join", { code: c }).then(function (r) {
        family = r; unread = 0; famErr = null; famReconnect = false; view = "family"; render(); toast("You've joined the family! 👪"); if (cb) cb(null, "family");
      }).catch(function (e) { if (cb) cb(e); });
    });
  }
  function joinGroup() {
    closeSide();
    openModal({ title: "Join with a code 🔑", text: "Type the family or group code someone shared with you.", placeholder: "e.g. 5EBEK3", ok: "Join" }, function (code) {
      joinByCode(code, function (err) { if (err) toast(errText(err)); });
    });
  }
  function groupOp(body) {
    var id = curGroup.group.id;
    return api("POST", "/api/groups/" + id + "/op", body).then(function (r) {
      if (!curGroup || curGroup.group.id !== id) return;
      var last = curGroup._lastT; r.feed.forEach(function (e) { last = Math.max(last, e.t); }); r._lastT = last; curGroup = r; render();
    }).catch(function (e) { toast(errText(e)); });
  }
  function leaveGroup() {
    confirmBox("Leave this group?", "You'll stop seeing it. You can join again with the code.", "Leave", function () {
      var id = curGroup.group.id;
      api("POST", "/api/groups/" + id + "/leave", {}).then(function () { curGroup = null; view = "app"; loadGroups(); render(); }).catch(function (e) { toast(errText(e)); });
    });
  }
  function refreshGroup() {
    if (!curGroup || document.hidden) return;
    var id = curGroup.group.id;
    api("GET", "/api/groups/" + id).then(function (r) {
      if (view !== "group" || !curGroup || curGroup.group.id !== id) return;
      var changed = JSON.stringify([r.lists, r.members, r.group]) !== JSON.stringify([curGroup.lists, curGroup.members, curGroup.group]);
      var fresh = r.feed.filter(function (e) { return e.u !== r.you && e.t > curGroup._lastT; }).reverse();
      fresh.slice(-3).forEach(function (e) { toast("🔔 " + groupLine(e)); });
      var last = curGroup._lastT; r.feed.forEach(function (e) { last = Math.max(last, e.t); }); r._lastT = last; curGroup = r;
      var a = document.activeElement; var typing = a && a.id === "gNewItem" && a.value;
      if ((changed || fresh.length) && !typing && !$("modal").classList.contains("show")) render();
      if (fresh.length) api("POST", "/api/groups/" + id + "/seen", {}).catch(function () { });
    }).catch(function (e) { if (e.status === 401) sessionExpired(); else if (e.status === 403 || e.status === 404) { curGroup = null; view = "app"; loadGroups(); render(); } });
  }
  setInterval(function () {
    if (!user) return; groupTick++;
    if (view === "group" && curGroup) refreshGroup(); else if (groupTick % 3 === 0) loadGroups();
  }, 6000);

  function groupCounts(G) { var p = 0, t = 0, s = 0; G.lists.forEach(function (l) { var c = counts(l.items); p += c.p; t += c.t; s += c.s; }); return { p: p, t: t, s: s, need: p + t }; }
  function groupItemV2(grp, it) {
    var li = el("li", "v2-item" + (it.state === "packed" ? " done" : it.state === "skip" ? " skip" : ""));
    var chk = el("button", "v2-check"); chk.type = "button"; chk.setAttribute("role", "checkbox"); chk.setAttribute("aria-checked", it.state === "packed" ? "true" : "false"); chk.setAttribute("aria-label", (it.state === "packed" ? "Packed: " : "Pack: ") + it.name);
    var bx = el("span", "box"); if (it.state === "packed") bx.appendChild(gsvg(G.tick, 3)); chk.appendChild(bx);
    chk.addEventListener("click", function () { groupOp({ op: "setState", itemId: it.id, state: it.state === "packed" ? "todo" : "packed" }); });
    var lab = el("button", "label"); lab.type = "button"; lab.setAttribute("aria-label", it.name);
    if (it.emoji) lab.appendChild(el("span", "emoji", it.emoji));
    lab.appendChild(el("span", "nm", it.name));
    if (it.by) { var meName = (grp.members.filter(function (m) { return m.key === grp.you; })[0] || {}).name; lab.appendChild(el("span", "v2-by", (it.state === "skip" ? "✕ " : "✓ ") + (it.by === meName ? "you" : it.by))); }
    lab.addEventListener("click", function () { groupOp({ op: "setState", itemId: it.id, state: it.state === "packed" ? "todo" : "packed" }); });
    var skip = el("button", "v2-skip"); skip.type = "button"; skip.setAttribute("aria-pressed", it.state === "skip" ? "true" : "false"); skip.setAttribute("aria-label", "Not needed: " + it.name); skip.title = "Not needed"; skip.appendChild(gsvg(G.skip)); skip.addEventListener("click", function () { groupOp({ op: "setState", itemId: it.id, state: it.state === "skip" ? "todo" : "skip" }); });
    var rm = el("button", "v2-rowbtn danger"); rm.type = "button"; rm.setAttribute("aria-label", "Remove: " + it.name); rm.title = "Remove"; rm.appendChild(gsvg("M5 12h14")); rm.addEventListener("click", function () { groupOp({ op: "removeItem", itemId: it.id }); });
    li.appendChild(chk); li.appendChild(lab); li.appendChild(skip); li.appendChild(rm); return li;
  }
  function renderGroup() {
    var grp = curGroup, g = grp.group;
    var l = grp.lists.filter(function (x) { return x.id === groupListId; })[0] || grp.lists[0];
    var wrap = gShell(false); appHeader(wrap, function () { view = "app"; appView = "home"; curGroup = null; render(); });
    // title + rename
    var h = el("div"); h.style.cssText = "display:flex;align-items:flex-start;gap:8px";
    var tt = el("h1", "v2-h1"); tt.style.cssText = "flex:1;min-width:0;overflow-wrap:anywhere"; tt.appendChild(document.createTextNode("👥 " + g.name)); h.appendChild(tt);
    var ic = el("div", "v2-iconrow"); ic.style.flex = "none";
    var re = el("button", "v2-iconbtn"); re.type = "button"; re.setAttribute("aria-label", "Rename group"); re.title = "Rename group"; re.appendChild(gsvg(G.pencil)); re.addEventListener("click", function () { openModal({ title: "Rename group", value: g.name, ok: "Save" }, function (n) { groupOp({ op: "rename", name: n }); }); }); ic.appendChild(re);
    h.appendChild(ic); wrap.appendChild(h);
    wrap.appendChild(el("p", "v2-sub", "With " + grp.members.map(function (m) { return m.key === grp.you ? "you" : m.name; }).join(", ")));
    // share code
    var cb = el("div", "v2-share"); cb.appendChild(el("div", "v2-h2", "🔑 Group code"));
    cb.appendChild(el("p", "v2-sub", "Share it so others can join and pack together."));
    cb.appendChild(el("div", "code", fmtCode(g.code)));
    var cr = el("div", "row"); cr.appendChild(btn("v2-btn sec", "Copy code", function () { copyText(fmtCode(g.code)); })); cr.appendChild(btn("v2-btn sec", "Copy link", function () { copyText(location.origin + "/?group=" + g.code); })); cb.appendChild(cr); wrap.appendChild(cb);
    var gc = groupCounts(grp);
    wrap.appendChild(v2Countdown({ travelDate: g.travelDate }, {
      counts: { t: gc.t },
      onSet: function () { openModal({ title: "When is the group travelling? 📅", inputType: "date", value: g.travelDate || "", ok: "Save date" }, function (v) { if (parseDay(v)) groupOp({ op: "setDate", date: v }); }); },
      onClear: function () { groupOp({ op: "setDate", date: null }); },
    }));
    var prow = el("div"); prow.style.cssText = "display:flex;justify-content:space-between;align-items:baseline;gap:10px";
    prow.appendChild(el("span", "v2-sub", gc.p + " of " + gc.need + " packed together"));
    prow.appendChild(el("span", "v2-pct", (gc.need ? Math.round(gc.p / gc.need * 100) : 0) + "% packed")); wrap.appendChild(prow);
    wrap.appendChild(v2Bar(gc.p, gc.need));
    // list tabs
    var tabs = el("div", "v2-listtabs"); tabs.setAttribute("role", "tablist"); tabs.setAttribute("aria-label", "Group checklists");
    grp.lists.forEach(function (x) { var c = counts(x.items); var b = el("button", "v2-tab"); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", x.id === l.id ? "true" : "false"); b.appendChild(document.createTextNode((x.emoji ? x.emoji + " " : "") + x.name)); b.appendChild(el("span", "c", c.p + "/" + c.need)); b.addEventListener("click", function () { groupListId = x.id; render(); }); tabs.appendChild(b); });
    var addTab = el("button", "v2-tab"); addTab.type = "button"; addTab.appendChild(gsvg(G.plus)); addTab.appendChild(document.createTextNode(" Checklist")); addTab.addEventListener("click", function () { openModal({ title: "New group checklist 📋", placeholder: "Checklist name", ok: "Add" }, function (n) { groupOp({ op: "addList", name: n, emoji: guess(LIST_EMOJI, n, "📋") }); }); }); tabs.appendChild(addTab);
    wrap.appendChild(tabs);
    if (grp.lists.length > 1) { var tools = el("div"); tools.style.cssText = "display:flex;flex-wrap:wrap;gap:8px"; tools.appendChild(btn("v2-btn sec v2-danger-btn", "Delete this list", function () { confirmBox("Delete “" + l.name + "”?", "Its items are removed for everyone in the group.", "Delete", function () { groupOp({ op: "removeList", listId: l.id }); }); })); wrap.appendChild(tools); }
    // items
    var ul = el("ul", "v2-rows"); ul.setAttribute("aria-label", l.name);
    if (!l.items.length) { var li0 = el("li"); li0.style.cssText = "background:var(--bg);padding:14px 16px;color:var(--slate);font-size:14px"; li0.textContent = "Nothing in " + l.name + " yet — anyone in the group can add items."; ul.appendChild(li0); }
    l.items.forEach(function (it) { ul.appendChild(groupItemV2(grp, it)); });
    wrap.appendChild(ul);
    // quick add
    var form = document.createElement("form"); form.className = "v2-add";
    var inp = el("input", "v2-input"); inp.id = "gNewItem"; inp.maxLength = 80; inp.autocomplete = "off"; inp.placeholder = "Add to " + l.name + " (everyone sees it)…"; inp.setAttribute("aria-label", "New group item");
    form.appendChild(inp); var addb = el("button", "v2-btn", "Add"); addb.type = "submit"; form.appendChild(addb);
    form.addEventListener("submit", function (ev) { ev.preventDefault(); var v = inp.value.trim(); if (!v) { inp.focus(); return; } inp.value = ""; groupOp({ op: "addItem", listId: l.id, name: v, emoji: guess(ITEM_EMOJI, v, "🧳") }).then(function () { var nf = $("gNewItem"); if (nf) nf.focus(); }); });
    wrap.appendChild(form);
    // finish
    wrap.appendChild(btn("v2-btn full", "🧳 Everything packed!", function () {
      var m = $("msg"); if (!m) return; m.className = ""; m.innerHTML = "";
      var left = []; grp.lists.forEach(function (x) { x.items.forEach(function (i) { if (i.state === "todo") left.push(x.emoji + " " + i.emoji + " " + i.name); }); });
      if (!gc.need && !gc.s) { m.className = "v2-finish bad"; m.textContent = "Nothing in this group yet. Add some items first. 📝"; return; }
      if (left.length) { m.className = "v2-finish bad"; m.appendChild(el("div", null, "😬 Not done yet — " + left.length + (left.length === 1 ? " item is" : " items are") + " still waiting:")); var u = el("ul"); left.forEach(function (t) { u.appendChild(el("li", null, t)); }); m.appendChild(u); }
      else { m.className = "v2-finish good"; m.textContent = "🎉 The whole group is packed! Have a great trip. ✈️"; }
    }));
    var msg = el("div"); msg.id = "msg"; msg.setAttribute("role", "status"); wrap.appendChild(msg);
    // activity
    wrap.appendChild(el("h2", "v2-h2", "Group activity"));
    if (!grp.feed || !grp.feed.length) wrap.appendChild(el("p", "v2-sub", "Nothing yet. Changes by anyone in the group show up here."));
    else { var fd = el("div", "v2-feed"); grp.feed.forEach(function (ev) { var r = el("div", "v2-feedrow"); r.appendChild(el("span", null, groupLine(ev))); r.appendChild(el("span", "when", ago(ev.t))); fd.appendChild(r); }); wrap.appendChild(fd); }
    var tools2 = el("div"); tools2.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin-top:4px";
    if ("Notification" in window && Notification.permission === "default") tools2.appendChild(btn("v2-btn sec", "Turn on alerts", enableAlerts));
    tools2.appendChild(btn("v2-btn sec v2-danger-btn", "Leave group", leaveGroup));
    wrap.appendChild(tools2);
  }

  /* ================= main app render ================= */
  function renderSide() {
    var side = $("side"), scrim = $("scrim"); if (side) side.style.display = ""; if (scrim) scrim.style.display = "";   // restore v1 chrome (hidden during guest mode)
    var box = $("tripList"), foot = $("sideFoot"), gbox = $("groupList"); box.innerHTML = ""; foot.innerHTML = ""; gbox.innerHTML = "";
    if (!user || !S) return;
    gbox.appendChild(el("div", "sidehead", "👥 Group checklists"));
    if (groups) groups.groups.forEach(function (g) {
      var gb = el("button", "trip-btn" + (view === "group" && curGroup && curGroup.group.id === g.id ? " cur" : "")); gb.type = "button"; gb.setAttribute("data-group", g.id);
      var nm = el("span", "trip-name", "👥 " + g.name); if (g.unread) nm.appendChild(el("span", "dot", "🔔 " + g.unread)); gb.appendChild(nm);
      gb.appendChild(el("span", "trip-meta", g.members + (g.members === 1 ? " person" : " people") + " · " + g.packed + " of " + g.need + " packed"));
      gb.addEventListener("click", function () { openGroup(g.id); }); gbox.appendChild(gb);
    });
    var gr = el("div", "uacts"); gr.style.margin = "6px 4px 10px"; gr.appendChild(btn("", "➕ New group", newGroup)); gr.appendChild(btn("", "🔑 Join with code", joinGroup)); gbox.appendChild(gr);
    if (!S.trips.length) box.appendChild(el("p", "empty-side", "No trips yet. Tap New trip to start."));
    S.trips.slice().reverse().forEach(function (t) {
      var cur = t.id === S.curTrip && view === "app", c = tripCounts(t);
      var wrap = el("div", "trip" + (cur ? " cur" : "")), b = el("button", "trip-btn"); b.type = "button";
      b.appendChild(el("span", "trip-name", "✈️ " + t.name));
      var du = daysUntil(t), when = (du != null && du >= 0) ? (du === 0 ? "🎉 Today · " : "⏳ in " + du + (du === 1 ? " day" : " days") + " · ") : "";
      b.appendChild(el("span", "trip-meta", t.packedAt ? "✅ Packed " + fmtDate(t.packedAt) : when + c.p + " of " + c.need + " packed"));
      b.addEventListener("click", function () { selectTrip(t.id); if (!t.lists.length) closeSide(); });
      wrap.appendChild(b);
      if (t.id === S.curTrip) {
        var sub = el("div", "sublists");
        t.lists.forEach(function (l) {
          var lc = counts(l.items), sb = el("button", "sub-btn" + (l.id === S.curList && view === "app" ? " cur" : "")); sb.type = "button";
          sb.appendChild(el("span", null, l.emoji + " " + l.name)); sb.appendChild(el("span", null, lc.p + "/" + lc.need));
          sb.addEventListener("click", function () { selectTrip(t.id, l.id); closeSide(); }); sub.appendChild(sb);
        });
        var ab = el("button", "sub-btn add"); ab.type = "button"; ab.appendChild(el("span", null, "➕ New checklist")); ab.appendChild(el("span", null, "")); ab.addEventListener("click", newList); sub.appendChild(ab);
        wrap.appendChild(sub);
      }
      box.appendChild(wrap);
    });
    foot.appendChild(el("div", "me", "👤 " + user.username + (user.role === "admin" ? " (admin)" : "")));
    foot.appendChild(btn("", "🏠 Home", function () { appGo("home"); }));
    foot.appendChild(btn("", "👨‍👩‍👧 Family" + (unread ? "  🔔 " + unread : ""), function () { go("family"); loadFamily(); }));
    if (user.role === "admin") foot.appendChild(btn("", "👑 Admin", function () { go("admin"); loadAdmin(); }));
    foot.appendChild(btn("", "🔑 My account", function () { go("account"); }));
    foot.appendChild(btn("", "🔗 Open a shared list", askSharedCode));
    foot.appendChild(btn("", "Log out", logout));
  }
  function renderMain() {
    // The signed-in app (Home + Trip + New-trip) is v2: it builds its own shell (no v1 topbar/sidebar).
    if (view === "app") {
      if (appView === "new" && ntForm) return renderNewTripV2();
      if (appView === "contacts") return renderContacts();
      return (appView === "trip" && trip()) ? renderTripV2() : renderHomeV2();
    }
    var main = $("main"); main.innerHTML = "";
    var top = el("div", "topbar"); top.appendChild(btn("menu", "☰ Trips", openSide));
    var bell = btn("bell", "🔔 0", openBell); bell.id = "bell"; bell.hidden = true; top.appendChild(bell); updateBell();
    var st = el("span", "status " + saveState, STATUS_TEXT[saveState]); st.id = "saveStatus"; st.setAttribute("role", "status"); top.appendChild(st); main.appendChild(top);
    if (view === "account") return renderAccount(main);
    if (view === "admin") return renderAdmin(main);
    if (view === "family") return renderFamily(main);
    if (view === "member" && member) return renderMember(main);
    if (view === "group" && curGroup) return renderGroup(main);
    if (view === "shared" && shared) return renderShared(main);
    if (view === "adminuser" && adminDetail) return renderAdminUser(main);
  }

  /* ================= signed-in v2: Home + Trip ================= */
  // Navigation hub for the signed-in app. The v1 sidebar is hidden on v2 screens, so the overflow
  // sheet (openAppMenu) reaches Together, groups, account, admin, shared and log out.
  function appHeader(wrap, backTo) {
    var top = el("div", "v2-top");
    if (backTo) top.appendChild(btnIcon(G.back, "Back", backTo));
    top.appendChild(brandEl(false));
    var sp = el("div"); sp.style.flex = "1"; top.appendChild(sp);
    var st = el("span", "status " + saveState, STATUS_TEXT[saveState]); st.id = "saveStatus"; st.setAttribute("role", "status"); st.style.cssText = "font-size:var(--fs-meta);color:var(--slate);font-family:var(--font-mono);margin-inline-end:4px;flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"; top.appendChild(st);
    var menu = el("button", "v2-iconbtn v2-topmenu"); menu.type = "button"; menu.setAttribute("aria-label", "Menu" + (unread ? " (" + unread + " new)" : "")); menu.appendChild(gsvg(G.menu));
    if (unread) { var d = el("span"); d.style.cssText = "position:absolute;margin:-14px 0 0 12px;width:8px;height:8px;border-radius:50%;background:var(--together)"; menu.style.position = "relative"; menu.appendChild(d); }
    menu.addEventListener("click", openAppMenu); top.appendChild(menu);
    wrap.appendChild(top); return top;
  }
  function cdText(t) {
    var n = daysUntil(t);
    if (n == null) return "No dates yet";
    if (n > 1) return "In " + n + " days"; if (n === 1) return "Tomorrow"; if (n === 0) return "Today"; return "Date passed";
  }
  function renderHomeV2() {
    var wrap = gShell(false); appHeader(wrap, null);
    wrap.appendChild(el("h1", "v2-h1", "Hi " + user.username + " 👋"));
    var active = S.trips.filter(function (t) { return !t.archived; });
    if (!active.length) {
      var em = el("div", "v2-empty"); em.style.paddingTop = "8px";
      em.appendChild(el("h2", "v2-h2", "Where to next?"));
      em.appendChild(el("p", "v2-sub", "You have no trips yet. Plan one and add checklists like Documents, Clothing or Gadgets — nothing is added until you do."));
      em.appendChild(btn("v2-btn full", "Plan a trip", newTripV2));
      wrap.appendChild(em); return;
    }
    var next = nextTripV2(active), c = tripCounts(next), days = daysUntil(next);
    // departure-day surfacing: on the day or the day before, lead with the final "Before you leave" list
    var leave = next.lists.filter(function (l) { return l.kind === "leave"; })[0];
    if (days != null && days >= 0 && days <= 1 && leave) {
      var openN = leave.items.filter(function (i) { return i.state === "todo"; }).length;
      var dep = el("button", "v2-card"); dep.type = "button"; dep.style.cssText = "display:block;width:100%;text-align:start;cursor:pointer;background:var(--together-bg);border-color:var(--together)";
      dep.appendChild(el("div", "v2-kicker", (days === 0 ? "Leaving today" : "Leaving tomorrow") + " · " + next.name));
      dep.appendChild(el("div", "v2-h2", (leave.emoji || "🔑") + " " + leave.name));
      dep.appendChild(el("p", "v2-sub", openN ? (openN + " thing" + (openN === 1 ? "" : "s") + " left before you walk out the door.") : "You're all set — nothing left on this list."));
      dep.addEventListener("click", function () { selectTrip(next.id, leave.id); });
      wrap.appendChild(dep);
    }
    wrap.appendChild(el("div", "v2-kicker", "Next up"));
    wrap.appendChild(tripCardV2(next, c, true));
    var nextCd = v2Countdown(next, { mini: true }); if (nextCd) wrap.appendChild(nextCd);
    var others = active.filter(function (t) { return t.id !== next.id; });
    if (others.length) {
      wrap.appendChild(el("div", "v2-kicker", "Your other trips"));
      var grid = el("div", "v2-cardgrid"); wrap.appendChild(grid);
      others.forEach(function (t) { grid.appendChild(tripCardV2(t, tripCounts(t), false)); });
    }
    wrap.appendChild(btn("v2-btn sec full", "Plan another trip", newTripV2));
    wrap.appendChild(btn("v2-btn sec full", "Copy a trip", copyTripFromHome));
  }
  // Soonest upcoming, then undated, then past; most recently created breaks ties (matches guest Home).
  function nextTripV2(active) {
    var a = active.slice();
    a.sort(function (x, y) { var dx = daysUntil(x), dy = daysUntil(y); var rx = dx == null ? 1e8 : dx < 0 ? 1e7 - dx : dx; var ry = dy == null ? 1e8 : dy < 0 ? 1e7 - dy : dy; return rx - ry || (y.created || 0) - (x.created || 0); });
    return a[0];
  }
  function tripCardV2(t, c, big) {
    var card = el("button", "v2-trip"); card.type = "button"; if (!big) card.style.background = "var(--bg)";
    var tn = el("div", "tn"); tn.appendChild(document.createTextNode(t.name));
    if (t.hidden) { var pv = el("span", "v2-privtag"); pv.style.marginInlineStart = "8px"; pv.appendChild(gsvg(G.eyeoff, 2)); pv.appendChild(document.createTextNode("private")); tn.appendChild(pv); }
    card.appendChild(tn);
    card.appendChild(el("div", "td", cdText(t) + (t.travelDate ? " · " + fmtDate(t.travelDate) : "") + " · " + c.p + "/" + c.need + " packed" + (t.packedAt ? " · ✅" : "")));
    if (big) { var pr = el("div", "v2-progress"); pr.setAttribute("role", "progressbar"); pr.setAttribute("aria-valuemin", "0"); pr.setAttribute("aria-valuemax", String(c.need)); pr.setAttribute("aria-valuenow", String(c.p)); pr.style.margin = "12px 0 2px"; var fi = document.createElement("i"); fi.style.width = (c.need ? Math.round(c.p / c.need * 100) : 0) + "%"; pr.appendChild(fi); card.appendChild(pr); }
    card.addEventListener("click", function () { selectTrip(t.id); });
    return card;
  }
  // Signed-in New-trip: the v2 three-field flow (name, dates, who's going → ready-made lists),
  // replacing the v1 modal. Nothing is created until Create — no auto-create.
  function newTripV2() { ntForm = { name: "", start: "", end: "", noDates: false, mode: null, template: null, transport: null, departTime: "", pick: {}, err: "" }; appView = "new"; closeAppMenu(); render(); }
  function renderNewTripV2() {
    var f = ntForm; var wrap = gShell(false);
    appHeader(wrap, function () { ntForm = null; appGo("home"); });
    wrap.appendChild(el("h1", "v2-h1", "Plan a trip"));
    tripFormFields(wrap, f, renderNewTripV2);
    wrap.appendChild(btn("v2-btn full", "Create trip", ntCreate));
  }
  function ntCreate() {
    var f = ntForm; if (!f) return;
    if (!f.name.trim()) { f.err = "Give your trip a name."; return render(); }
    var trip = buildTripFromForm(f);
    S.trips.push(trip); S.curTrip = trip.id; S.curList = trip.lists[0].id;
    ntForm = null; appView = "trip"; msgClear(); touch(); render();
  }
  // ---- Add to calendar (offline .ics download + a Google Calendar fallback link) ----
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function icsEscape(s) { return String(s).replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n"); }
  // departAt is "YYYY-MM-DDTHH:MM" local wall-clock → floating stamp "YYYYMMDDTHHMMSS" (+minutesToAdd).
  function floatStamp(departAt, minutesToAdd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(departAt || ""); if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
    if (minutesToAdd) d.setMinutes(d.getMinutes() + minutesToAdd);
    return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "T" + pad2(d.getHours()) + pad2(d.getMinutes()) + "00";
  }
  function utcStamp(d) { return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) + "T" + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + "Z"; }
  function buildICS(trip) {
    var start = floatStamp(trip.departAt, 0); if (!start) return null;
    var end = floatStamp(trip.departAt, 60);
    var summary = icsEscape("Leave for " + (trip.name || "your trip"));
    return [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Baggo//Trip//EN", "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT", "UID:baggo-" + trip.id + "@baggo", "DTSTAMP:" + utcStamp(new Date()),
      "DTSTART:" + start, "DTEND:" + end, "SUMMARY:" + summary,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + summary, "TRIGGER:-PT3H", "END:VALARM",
      "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
  }
  function gcalUrl(trip) {
    var start = floatStamp(trip.departAt, 0); if (!start) return null;
    var end = floatStamp(trip.departAt, 60);
    return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent("Leave for " + (trip.name || "your trip")) + "&dates=" + start + "/" + end;
  }
  function addToCalendar(trip) {
    var ics = buildICS(trip); if (!ics) return;
    try {
      var blob = new Blob([ics], { type: "text/calendar" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a"); a.href = url; a.download = (trip.name ? trip.name.replace(/[^\w.-]+/g, "_") : "trip") + ".ics";
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      toast("Calendar file downloaded");
    } catch (e) { toast("Couldn't create the calendar file."); }
  }
  function calRow(t) {
    if (!t.departAt) return null;
    var row = el("div"); row.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:2px";
    row.appendChild(btn("v2-btn sec", "📅 Add to calendar", function () { addToCalendar(t); }));
    var g = gcalUrl(t);
    if (g) { var a = el("a", "v2-link", "Google Calendar"); a.href = g; a.target = "_blank"; a.rel = "noopener"; row.appendChild(a); }
    return row;
  }
  function renderTripV2() {
    var t = trip(); var wrap = gShell(false);
    var top = appHeader(wrap, function () { appGo("home"); });
    // trip title + actions
    var h = el("div"); h.style.cssText = "display:flex;align-items:flex-start;gap:8px";
    var tt = el("h1", "v2-h1"); tt.style.cssText = "flex:1;min-width:0;overflow-wrap:anywhere"; tt.appendChild(document.createTextNode(t.name)); h.appendChild(tt);
    var ic = el("div", "v2-iconrow"); ic.style.flex = "none";
    var ey = el("button", "v2-iconbtn" + (t.hidden ? " on" : "")); ey.type = "button"; ey.setAttribute("aria-label", t.hidden ? "Private trip — hidden from family. Tap to share." : "Shared with family. Tap to make private."); ey.title = ey.getAttribute("aria-label"); ey.appendChild(gsvg(t.hidden ? G.eyeoff : G.eye)); ey.addEventListener("click", function () { toggleHidden(t); }); ic.appendChild(ey);
    var sh = el("button", "v2-iconbtn"); sh.type = "button"; sh.setAttribute("aria-label", "Share this trip (view only)"); sh.title = sh.getAttribute("aria-label"); sh.appendChild(gsvg(G.link)); sh.addEventListener("click", function () { toggleSharePanel(t); }); ic.appendChild(sh);
    var re = el("button", "v2-iconbtn"); re.type = "button"; re.setAttribute("aria-label", "Rename trip"); re.title = "Rename trip"; re.appendChild(gsvg(G.pencil)); re.addEventListener("click", renameTrip); ic.appendChild(re);
    var de = el("button", "v2-iconbtn danger"); de.type = "button"; de.setAttribute("aria-label", "Delete trip"); de.title = "Delete trip"; de.appendChild(gsvg(G.trash)); de.addEventListener("click", deleteTrip); ic.appendChild(de);
    h.appendChild(ic); wrap.appendChild(h);
    var tc = tripCounts(t);
    if (t.packedAt || t.hidden) wrap.appendChild(el("div", "v2-meta", [t.packedAt ? "✅ Packed " + fmtDate(t.packedAt) : "", t.hidden ? "🙈 private" : ""].filter(Boolean).join(" · ")));
    wrap.appendChild(v2Countdown(t, { onSet: setTravelDate, onClear: clearTravelDate, counts: tc }));
    var trCal = calRow(t); if (trCal) wrap.appendChild(trCal);
    var trTools = el("div"); trTools.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;margin-top:2px";
    trTools.appendChild(btn("v2-btn sec", "Share & save", function () { openShareSheet({ trip: t }); }));
    if (t.transport) trTools.appendChild(btn("v2-btn sec", "Directions", function () { tripDirections(t); }));
    wrap.appendChild(trTools);
    var trTips = travelTipsSection(t); if (trTips) wrap.appendChild(trTips);
    if (sharePanel && sharePanel.tripId === t.id) wrap.appendChild(buildShareV2(t));
    // Progress: packed of (packed + to-go), labelled "% packed" — progress, not a readiness score.
    var pct = tc.need ? Math.round(tc.p / tc.need * 100) : 0;
    var prow = el("div"); prow.style.cssText = "display:flex;justify-content:space-between;align-items:baseline;gap:10px";
    prow.appendChild(el("span", "v2-sub", tc.p + " of " + tc.need + " packed"));
    prow.appendChild(el("span", "v2-pct", pct + "% packed"));
    wrap.appendChild(prow);
    var pr = el("div", "v2-progress"); pr.setAttribute("role", "progressbar"); pr.setAttribute("aria-valuemin", "0"); pr.setAttribute("aria-valuemax", String(tc.need)); pr.setAttribute("aria-valuenow", String(tc.p)); pr.setAttribute("aria-label", pct + "% packed"); var fi = document.createElement("i"); fi.style.width = pct + "%"; pr.appendChild(fi); wrap.appendChild(pr);
    wrap.appendChild(buildEssentialsV2(t));
    // list tabs
    var cur = list();
    var tabs = el("div", "v2-listtabs"); tabs.setAttribute("role", "tablist"); tabs.setAttribute("aria-label", "Checklists");
    t.lists.forEach(function (l) {
      var lc = counts(l.items); var b = el("button", "v2-tab"); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", cur && l.id === cur.id ? "true" : "false");
      b.appendChild(document.createTextNode((l.hidden ? "🙈 " : (l.emoji ? l.emoji + " " : "")) + l.name)); b.appendChild(el("span", "c", lc.p + "/" + lc.need));
      b.addEventListener("click", function () { S.curList = l.id; msgClear(); render(); }); tabs.appendChild(b);
    });
    var addTab = el("button", "v2-tab"); addTab.type = "button"; addTab.appendChild(gsvg(G.plus)); addTab.appendChild(document.createTextNode(" Checklist")); addTab.addEventListener("click", newList); tabs.appendChild(addTab);
    wrap.appendChild(tabs);
    var l = cur;
    if (!l) { wrap.appendChild(el("p", "v2-sub", "No checklists yet. Add one like Documents, Clothing or Gadgets.")); return; }
    // list tools
    if (l.kind === "leave") { wrap.appendChild(el("p", "v2-note", "🔑 Reminders for before you walk out the door. They're only for you — never shown to family.")); wrap.appendChild(contactsPrompt()); }
    else {
      var tools = el("div"); tools.style.cssText = "display:flex;flex-wrap:wrap;gap:8px";
      tools.appendChild(btn("v2-btn sec", "Rename list", renameList));
      tools.appendChild(btn("v2-btn sec", l.hidden ? "Share list" : "Make list private", function () { toggleHidden(l); }));
      tools.appendChild(btn("v2-btn sec", "Delete list", deleteList));
      wrap.appendChild(tools);
    }
    // items
    var ul = el("ul", "v2-rows"); ul.setAttribute("aria-label", l.name);
    if (!l.items.length) { var li0 = el("li"); li0.style.cssText = "background:var(--bg);padding:14px 16px;color:var(--slate);font-size:14px"; li0.textContent = "Nothing in " + l.name + " yet — add your first item below."; ul.appendChild(li0); }
    l.items.forEach(function (it) { ul.appendChild(tripItemV2(l, it)); });
    wrap.appendChild(ul);
    // quick add
    var form = document.createElement("form"); form.className = "v2-add";
    var inp = el("input", "v2-input"); inp.id = "newItem"; inp.maxLength = 80; inp.autocomplete = "off"; inp.placeholder = "Add to " + l.name + "…"; inp.setAttribute("aria-label", "New item");
    form.appendChild(inp); var addb = el("button", "v2-btn", "Add"); addb.type = "submit"; form.appendChild(addb);
    form.addEventListener("submit", function (ev) { ev.preventDefault(); addItem(); });
    wrap.appendChild(form);
    // finish
    wrap.appendChild(btn("v2-btn full", "🧳 Everything packed!", finishV2));
    var m = el("div"); m.id = "msg"; m.setAttribute("role", "status"); wrap.appendChild(m);
  }
  function tripItemV2(l, it) {
    var li = el("li", "v2-item" + (it.state === "packed" ? " done" : it.state === "skip" ? " skip" : "") + (it.hidden ? " priv" : ""));
    var chk = el("button", "v2-check"); chk.type = "button"; chk.setAttribute("role", "checkbox"); chk.setAttribute("aria-checked", it.state === "packed" ? "true" : "false"); chk.setAttribute("aria-label", (it.state === "packed" ? "Packed: " : "Pack: ") + it.name);
    var bx = el("span", "box"); if (it.state === "packed") bx.appendChild(gsvg(G.tick, 3)); chk.appendChild(bx);
    chk.addEventListener("click", function () { setState(it, "packed"); });
    var lab = el("button", "label"); lab.type = "button"; lab.setAttribute("aria-label", it.name);
    if (it.mnf) { var star = el("span", "star"); star.setAttribute("aria-label", "Must not forget"); star.appendChild(gsvg(G.star, 1.6)); lab.appendChild(star); }
    if (it.emoji) lab.appendChild(el("span", "emoji", it.emoji));
    lab.appendChild(el("span", "nm", it.name));
    if (it.qty && it.qty > 1) lab.appendChild(el("span", "qty", "×" + it.qty));
    if (it.hidden) { var pt = el("span", "v2-privtag"); pt.appendChild(gsvg(G.eyeoff, 2)); pt.appendChild(document.createTextNode("private")); lab.appendChild(pt); }
    lab.addEventListener("click", function () { setState(it, "packed"); });
    var skip = el("button", "v2-skip"); skip.type = "button"; skip.setAttribute("aria-pressed", it.state === "skip" ? "true" : "false"); skip.setAttribute("aria-label", "Not needed: " + it.name); skip.title = "Not needed"; skip.appendChild(gsvg(G.skip)); skip.addEventListener("click", function () { setState(it, "skip"); });
    li.appendChild(chk); li.appendChild(lab); li.appendChild(skip);
    if (l.kind !== "leave") { var eye = el("button", "v2-rowbtn" + (it.hidden ? " on" : "")); eye.type = "button"; eye.setAttribute("aria-label", (it.hidden ? "Private, hidden from family: " : "Shared with family: ") + it.name); eye.setAttribute("aria-pressed", it.hidden ? "true" : "false"); eye.appendChild(gsvg(it.hidden ? G.eyeoff : G.eye)); eye.addEventListener("click", function () { toggleHidden(it); }); li.appendChild(eye); }
    var rm = el("button", "v2-rowbtn danger"); rm.type = "button"; rm.setAttribute("aria-label", "Remove: " + it.name); rm.title = "Remove"; rm.appendChild(gsvg("M5 12h14")); rm.addEventListener("click", function () { removeItem(l, it); }); li.appendChild(rm);
    return li;
  }
  // Essentials: progress + a named list of what's missing. Never a score (CLAUDE.md).
  function buildEssentialsV2(t) {
    var st = essentialsStatus(t), miss = st.filter(function (x) { return x.st === "missing"; }), todo = st.filter(function (x) { return x.st === "todo"; });
    var box = document.createElement("details"); box.className = "v2-ess" + (miss.length ? " warn" : "");
    box.open = miss.length > 0;
    var sum = document.createElement("summary");
    sum.textContent = miss.length ? "⚠️ Missing essentials: " + miss.map(function (x) { return x.e.emoji + " " + x.e.label; }).join(", ")
      : todo.length ? "🕐 Essentials still to pack: " + todo.map(function (x) { return x.e.emoji + " " + x.e.label; }).join(", ")
        : "✅ All essentials are packed";
    box.appendChild(sum);
    st.forEach(function (x) {
      var r = el("div", "essrow"); r.appendChild(el("span", null, x.e.emoji + " " + x.e.label));
      if (x.st === "missing") { var b = btn("v2-btn sec", "Add", function () { addEssential(x.e); }); b.setAttribute("aria-label", "Add " + x.e.label + " to your list"); b.style.minHeight = "var(--tap)"; r.appendChild(b); }
      else r.appendChild(el("span", "st", x.st === "ok" ? "✓ packed" : "to pack"));
      box.appendChild(r);
    });
    return box;
  }
  function buildShareV2(t) {
    var box = el("div", "v2-share"); box.setAttribute("role", "status");
    box.appendChild(el("div", "v2-h2", "🔗 Share “" + t.name + "” (view only)"));
    if (sharePanel.error) box.appendChild(el("p", "v2-err", sharePanel.error));
    if (t.hidden) { box.appendChild(el("p", "v2-sub", "This trip is private. Tap the eye icon above to share it before making a code.")); return box; }
    if (sharePanel.code === undefined) { box.appendChild(el("p", "v2-sub", "Loading…")); return box; }
    if (!sharePanel.code) {
      box.appendChild(el("p", "v2-sub", "Make a code so friends can view this list. They can't change anything, and your 🙈 private items and your “Before you leave” list stay hidden."));
      box.appendChild(btn("v2-btn", "Create sharing code", function () { makeShare(t); }));
      return box;
    }
    box.appendChild(el("div", "code", fmtCode(sharePanel.code)));
    var link = location.origin + "/?code=" + sharePanel.code;
    var row = el("div", "row");
    row.appendChild(btn("v2-btn sec", "Copy code", function () { copyText(fmtCode(sharePanel.code)); }));
    row.appendChild(btn("v2-btn sec", "Copy link", function () { copyText(link); }));
    row.appendChild(btn("v2-btn sec", "New code", function () { makeShare(t); }));
    row.appendChild(btn("v2-btn sec", "Stop sharing", function () { stopShare(t); }));
    box.appendChild(row);
    return box;
  }
  function finishV2() {
    var t = trip(), m = $("msg"); if (!m) return; m.className = ""; m.innerHTML = "";
    var total = tripCounts(t);
    if (!total.need && !total.s) { m.className = "v2-finish bad"; m.textContent = "Nothing on this trip yet. Add items to a checklist first. 📝"; return; }
    var left = [];
    t.lists.forEach(function (l) { var u = l.items.filter(function (i) { return i.state === "todo"; }); if (u.length) left.push({ l: l, u: u }); });
    if (left.length) {
      m.className = "v2-finish bad";
      var n = left.reduce(function (a, g) { return a + g.u.length; }, 0);
      var det = document.createElement("details"); det.className = "v2-pending";
      var sum = document.createElement("summary"); sum.style.cssText = "padding:10px 0;cursor:pointer;min-height:44px;display:flex;align-items:center";
      sum.textContent = "😬 Not done yet — " + n + (n === 1 ? " item" : " items") + " still to pack. Tap to see " + (n === 1 ? "it" : "them") + ".";
      det.appendChild(sum);
      left.forEach(function (g) { var ul = el("ul"); ul.appendChild(el("div", null, g.l.emoji + " " + g.l.name)); g.u.forEach(function (i) { ul.appendChild(el("li", null, i.emoji + " " + i.name)); }); det.appendChild(ul); });
      m.appendChild(det);
    } else {
      m.className = "v2-finish good"; m.textContent = "🎉 All packed for " + t.name + "! Have a great trip. ✈️";
      t.packedAt = Date.now(); touch();
    }
    var miss = essentialsStatus(t).filter(function (x) { return x.st === "missing"; });
    if (miss.length) m.appendChild(el("div", null, "⚠️ Missing essentials (not on your list): " + miss.map(function (x) { return x.e.emoji + " " + x.e.label; }).join(", ")));
    m.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  // Overflow sheet: the signed-in nav the hidden v1 sidebar used to carry.
  var appMenuEl = null;
  function closeAppMenu() { if (appMenuEl) { appMenuEl.remove(); appMenuEl = null; } }
  function openAppMenu() {
    closeAppMenu();
    var scrim = el("div", "v2-scrim"); scrim.addEventListener("click", function (e) { if (e.target === scrim) closeAppMenu(); });
    var sheet = el("div", "v2-sheet"); sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-label", "Menu");
    sheet.appendChild(el("h2", null, "👤 " + user.username + (user.role === "admin" ? " · admin" : "")));
    function row(icon, label, fn, badge) {
      var b = el("button", "v2-sheet-row"); b.type = "button";
      b.appendChild(el("span", "ic", icon)); b.appendChild(document.createTextNode(label));
      if (badge) b.appendChild(el("span", "badge", "🔔 " + badge));
      b.addEventListener("click", function () { closeAppMenu(); fn(); }); sheet.appendChild(b); return b;
    }
    row("👨‍👩‍👧", "Together", function () { go("family"); loadFamily(); }, unread || 0);
    // groups the user is in
    if (groups && groups.groups && groups.groups.length) {
      sheet.appendChild(el("div", "v2-sheet-sep"));
      groups.groups.forEach(function (g) { row("👥", g.name, function () { openGroup(g.id); }, g.unread || 0); });
    }
    sheet.appendChild(el("div", "v2-sheet-sep"));
    row("➕", "New group", newGroup);
    row("🔑", "Join with a code", joinGroup);
    row("🔗", "Open a shared list", askSharedCode);
    sheet.appendChild(el("div", "v2-sheet-sep"));
    if (canInstall()) row("📲", "Install app", doInstall);
    row("⚙️", "My account", function () { go("account"); });
    if (user.role === "admin") row("👑", "Admin", function () { go("admin"); loadAdmin(); });
    row("🚪", "Log out", logout);
    scrim.appendChild(sheet); document.body.appendChild(scrim); appMenuEl = scrim;
  }

  function render() {
    if (!user) {
      if (shared) return renderSharedGuest();
      if (guestMode) return renderGuest();
      return renderAuth();
    }
    if (view === "mustchange") return renderMustChange();
    document.body.className = "";
    if (!S) { $("main").innerHTML = '<p class="sub loading">Loading…</p>'; return; }
    renderSide(); renderMain();
  }
  $("newTripBtn").addEventListener("click", newTripV2);

  /* ================= boot ================= */
  api("GET", "/api/me").then(function (r) {
    cfg.signupEnabled = !!r.signupEnabled; cfg.googleEnabled = !!r.googleEnabled; cfg.emailEnabled = !!r.emailEnabled; user = r.user;
    // Password-reset link (/reset?token=…): show the reset form and skip the normal guest/login flow.
    try {
      if (location.pathname === "/reset") {
        var rtok = new URLSearchParams(location.search).get("token");
        if (rtok) { renderReset(rtok); return; }
      }
    } catch (e) { }
    var qc = null, authMsg = null;
    try {
      var sp = new URLSearchParams(location.search); qc = sp.get("code"); pendingGroup = sp.get("group"); pendingFamily = sp.get("family"); authMsg = sp.get("auth");
      // Clear the ?auth=… marker the Google callback adds, so a refresh or share link stays clean.
      if (authMsg) { sp.delete("auth"); var qs = sp.toString(); history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash); }
    } catch (e) { }
    var first = user ? afterLogin() : enterGuest();   // no account → guest-first (works offline)
    return first.then(function () {
      if (authMsg === "google_failed") toast("Google sign-in didn't finish. Please try again.");
      if (qc) return openShared(qc);
      // A scanned/followed "?family=CODE" link (from the QR or Share) jumps a signed-in user straight
      // to Together with the code pre-filled. Guests have no account yet, so they stay on Home.
      if (pendingFamily && user) { view = "family"; render(); loadFamily(); }
      else if (pendingFamily && !user) { toast("You're invited to a family — create a free account to join."); }
    });
  }).catch(function (e) {
    // Offline or server down: if this device has a signed-in session and cached trips, boot anyway.
    return bootOffline(e);
  });

  function bootOffline(e) {
    if (!window.BaggoDB) return showBootError(e);
    return BaggoDB.getSession().then(function (sess) {
      if (!sess) return enterGuest();   // never signed in → guest works offline from first open
      return BaggoDB.loadState(sess.key).then(function (local) {
        // A valid session boots straight into the signed-in app, even with an empty account (no
        // trips yet) or no cached state — the v2 Home shows the empty state and sync reconciles online.
        user = { username: sess.username, key: sess.key, role: sess.role, mustChange: false };
        lastKey = user.key; S = (local && local.trips) ? normalize(local) : emptyState(); view = "app"; appView = "home"; offlineBoot = true;
        configureSync();
        return BaggoSync.loadMeta().then(function () {
          setStatus(BaggoSync.anyDirty() ? "pending" : "saved"); render();
          setTimeout(pollUnread, 3000); setTimeout(loadGroups, 3000); setTimeout(flush, 1500);   // reconcile when the network returns
        });
      });
    }).catch(function () { return showBootError(e); });
  }
  function showBootError(e) {
    $("main").innerHTML = ""; var c = el("div", "auth"); c.appendChild(el("div", "big", "😕")); c.appendChild(el("h1", null, "Can't load right now"));
    c.appendChild(el("p", "sub", errText(e))); c.appendChild(btn("btn full", "Try again", function () { location.reload(); })); $("main").appendChild(c);
  }

  /* ================= guest mode (v2 · Journey 1) =================
     No account, no network needed. Trips live on the device (IndexedDB, owner "guest");
     nothing is sent anywhere. Signing in (v1) is one tap away for family/groups. */
  var GUEST = "guest", guestMode = false, gview = "welcome", gform = null, gcat = "all";
  // Ready-made trip templates: each has selectable lists. List shape: [name, emoji, kind,
  // [[emoji, name, qty?, mustNotForget?], ...]]. No list states a visa/health/entry fact (CLAUDE.md).
  var TEMPLATES = [
    { id:"summer", emoji:"☀️", label:"Summer trip", lists:[
      ["Clothes","👕","packing",[["👕","T-shirts & light tops",4],["🩳","Shorts / light bottoms",3],["🩱","Swimwear"],["🧢","Hat / cap"],["🕶️","Sunglasses"],["🩴","Sandals / flip-flops"]]],
      ["Sun & skin","🧴","packing",[["🧴","Sunscreen",1,true],["🧴","After-sun / moisturiser"],["💧","Water bottle"],["🦟","Mosquito repellent"]]],
      ["Documents","🛂","documents",[["🛂","ID / passport",1,true],["🎟️","Tickets & bookings"],["💳","Wallet & cards"]]],
      ["Essentials","🎒","packing",[["📱","Phone"],["🔌","Charger & power bank",1,true],["💊","Medicines"],["🪥","Toiletries bag"]]] ]},
    { id:"winter", emoji:"❄️", label:"Winter trip", lists:[
      ["Warm clothes","🧥","packing",[["🧥","Heavy jacket / coat",1,true],["🧶","Sweaters / jumpers",2],["🩲","Thermals / base layers"],["🧦","Woollen socks",3],["🧤","Gloves"],["🧣","Scarf & beanie"]]],
      ["Cold-weather care","🧴","packing",[["🧴","Moisturiser"],["💄","Lip balm"],["💊","Cold & flu medicine"]]],
      ["Documents","🛂","documents",[["🛂","ID / passport",1,true],["🎟️","Tickets & bookings"],["💳","Wallet & cards"]]],
      ["Essentials","🎒","packing",[["📱","Phone"],["🔌","Charger & power bank",1,true],["🪥","Toiletries bag"],["👟","Warm shoes / boots"]]] ]},
    { id:"beach", emoji:"🏖️", label:"Beach / holiday", lists:[
      ["Beach bag","🏖️","packing",[["🩱","Swimwear",2],["🏖️","Beach towel"],["🧴","Sunscreen",1,true],["🕶️","Sunglasses"],["🧢","Hat"],["🩴","Flip-flops"]]],
      ["Clothes","👕","packing",[["👕","Light tops",4],["🩳","Shorts / dresses"],["👗","One nice outfit"],["🧥","Light cover-up for evenings"]]],
      ["Documents","🛂","documents",[["🛂","ID / passport",1,true],["🎟️","Tickets & bookings"],["💳","Wallet & cards"]]],
      ["Essentials","🎒","packing",[["📱","Phone"],["🔌","Charger & power bank",1,true],["💊","Medicines"],["💧","Water bottle"]]] ]},
    { id:"business", emoji:"💼", label:"Business trip", lists:[
      ["Work","💼","packing",[["💻","Laptop & charger",1,true],["🔌","Adapters & cables"],["📓","Notebook & pen"],["🪪","Work ID / badge"],["🪙","Business cards"]]],
      ["Clothes","👔","packing",[["👔","Formal outfits",2],["👕","Shirts",3],["👞","Formal shoes"],["🧥","Blazer"],["🧰","Grooming kit"]]],
      ["Documents","🛂","documents",[["🛂","ID / passport",1,true],["🎟️","Tickets & bookings"],["💳","Wallet & cards"],["🧾","Expense receipts folder"]]],
      ["Essentials","🎒","packing",[["📱","Phone"],["🔋","Power bank",1,true],["💊","Medicines"]]] ]},
    { id:"weekend", emoji:"🎒", label:"Weekend getaway", lists:[
      ["Weekend bag","🎒","packing",[["👕","Tops",2],["🩳","Bottoms",1],["🩲","Underwear",2],["🧦","Socks",2],["🌙","Nightwear"]]],
      ["Toiletries","🧴","packing",[["🪥","Toothbrush & toothpaste"],["🧴","Mini toiletries"],["💊","Medicines"]]],
      ["Essentials","🔑","packing",[["📱","Phone"],["🔌","Charger",1,true],["💳","Wallet & cards"],["🔑","Keys"]]] ]},
    { id:"family", emoji:"👨‍👩‍👧", label:"Family trip", lists:[
      ["Family packing","👨‍👩‍👧","packing",[["👕","Clothes for everyone"],["🧥","Jackets"],["🩲","Underwear & socks"],["🪥","Toiletries bag"],["💊","Medicines"]]],
      ["Kids","🧸","packing",[["🍼","Snacks & bottles"],["🧸","Comfort toy"],["🩹","Plasters"],["👶","Spare clothes"],["🎧","Headphones / tablet"]]],
      ["Documents","🛂","documents",[["🛂","Passports / IDs",1,true],["🎟️","Tickets & bookings"],["💳","Wallet & cards"]]],
      ["Before you leave","🔑","leave",[["🔑","Lock up"],["🔥","Turn off the gas"],["🚰","Turn off taps"],["🪴","Water plants / arrange pets"]]] ]},
    { id:"pilgrimage", emoji:"🕋", label:"Pilgrimage / group", lists:[
      ["Essentials","📋","packing",[["🪪","ID card",1,true],["👝","Pouch / belt bag"],["💧","Water bottle"],["📿","Prayer items"]]],
      ["Modesty & prayer","🧕","packing",[["🧕","Modest clothing"],["🧦","Extra socks"],["🧴","Travel prayer mat"],["🧣","Scarf / shawl"]]],
      ["Long journey","🚌","custom",[["🍿","Snacks for the journey"],["🎧","Headphones"],["🔌","Power bank",1,true],["💊","Travel-sickness tablets"]]],
      ["Documents","🛂","documents",[["🛂","Passport / ID",1,true],["🎟️","Group booking reference"],["💳","Cash & cards"]]] ]}
  ];
  // Transport dimension. addon = one extra packing list for the mode; travel = travel-day reminder lines.
  // (Logistics only — no visa/health/entry facts.)
  var TRANSPORT = [
    { id:"plane", emoji:"✈️", label:"Plane",
      addon:["Air travel","✈️","transport",[["🛂","Passport / ID",1,true],["🎟️","Tickets / booking",1,true],["📱","Web check-in done"],["🧳","Baggage within airline limit"],["🔌","Charger & power bank"]]],
      travel:["Reach the airport 2–3 hours before","Web check-in usually opens ~48h before","Keep ID & boarding pass handy"],
      tips:["Do your web check-in early — it usually opens ~48h before.","Reach the airport 2–3 hours before departure.","Check your airline's cabin-bag size and weight before you pack.","Charge your phone and carry a power bank.","Keep ID and boarding pass easy to reach."] },
    { id:"train", emoji:"🚆", label:"Train",
      addon:["Train travel","🚆","transport",[["🪪","ID card",1,true],["🎟️","Ticket / PNR",1,true],["💺","Coach & seat noted"],["🍿","Snacks & water"],["🔌","Power bank"]]],
      travel:["Reach the station 30–45 min before","Check the platform number","Note your coach position"],
      tips:["Reach the station 30–45 minutes early.","Note your coach, seat, and the platform.","Carry snacks and a water bottle for the journey.","Keep your ticket/PNR and ID handy.","A power bank helps on long routes."] },
    { id:"road", emoji:"🚗", label:"By road / car",
      addon:["Road trip","🚗","transport",[["🪪","Driving licence",1,true],["📄","Vehicle papers (RC, insurance, PUC)",1,true],["💳","FASTag balance"],["⛽","Full fuel tank"],["🛞","Tyre & spare check"],["🔌","Phone mount & charger"]]],
      travel:["Fuel up the night before","Check tyres & spare","Plan your rest stops"],
      tips:["Fuel up and check tyres (including the spare) the night before.","Check your FASTag balance.","Carry your licence and vehicle papers.","Plan your rest stops.","Phone mount, charger, water and snacks in reach."] },
    { id:"bus", emoji:"🚌", label:"Bus",
      addon:["Bus travel","🚌","transport",[["🪪","ID card",1,true],["🎟️","Ticket",1,true],["📍","Boarding point noted"],["🍿","Snacks & water"],["🔌","Power bank"]]],
      travel:["Reach the boarding point 15–20 min before","Note the boarding point"],
      tips:["Reach the boarding point 15–20 minutes early.","Note the boarding point and operator.","Carry snacks, water and a power bank.","Keep your ticket and ID handy.","Travel-sickness tablets if you're prone to it."] },
    { id:"ship", emoji:"🚢", label:"Ship / ferry",
      addon:["Sea travel","🚢","transport",[["🛂","ID / passport",1,true],["🎟️","Ticket / boarding",1,true],["💊","Motion-sickness tablets"],["🧥","Light jacket"]]],
      travel:["Reach the port early for check-in","Keep ID & ticket handy"],
      tips:["Reach the port early for check-in.","Keep ID and ticket handy.","Carry travel-sickness tablets.","A light jacket for the deck breeze.","Keep essentials in a small bag you carry on."] }
  ];
  function transportById(id) { for (var i = 0; i < TRANSPORT.length; i++) if (TRANSPORT[i].id === id) return TRANSPORT[i]; return null; }
  // A collapsed "Travel tips" panel for the trip's transport mode. Preparation reminders only — it never
  // states a visa / entry / health / customs rule. Returns null when the trip has no transport mode.
  function travelTipsSection(t) {
    if (!t || !t.transport) return null;
    var tp = transportById(t.transport);
    if (!tp || !tp.tips || !tp.tips.length) return null;
    var d = el("details", "v2-tips");
    d.appendChild(el("summary", null, tp.emoji + " Travel tips for " + tp.label));
    var ul = el("ul");
    tp.tips.forEach(function (s) { ul.appendChild(el("li", null, s)); });
    d.appendChild(ul);
    return d;
  }
  function gsvg(d, w) { var s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("width", 18); s.setAttribute("height", 18); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", w || 2); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true"); var pth = document.createElementNS("http://www.w3.org/2000/svg", "path"); pth.setAttribute("d", d); s.appendChild(pth); return s; }
  var G = { tick: "M5 12.5 10 17.5 19 7", skip: "M18 6 6 18", star: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 17l-5.2 2.6 1-5.8L3.5 9.7l5.9-.9z", back: "M15 6l-6 6 6 6", plus: "M12 5v14M5 12h14", home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z", bag: "M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M4 7h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z", people: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20a7 7 0 0 1 14 0M17 11a3 3 0 1 0-1-5.8M22 20a7 7 0 0 0-5-6.7",
    eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", eyeoff: "M3 3l18 18 M10.6 10.6a3 3 0 0 0 4.2 4.2 M9.8 5.1A9.6 9.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9 M6 6.1A17 17 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 3-.5",
    link: "M9 15l6-6 M10.5 7.5l1-1a4 4 0 0 1 6 6l-1 1 M13.5 16.5l-1 1a4 4 0 0 1-6-6l1-1", menu: "M4 7h16M4 12h16M4 17h16", pencil: "M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3z M13.5 6.5l3 3", trash: "M4 7h16 M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2 M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13",
    gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.1 12.9a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V20a2 2 0 0 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3a2 2 0 0 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3a2 2 0 0 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 0 1 0 4h-.1a1.6 1.6 0 0 0-1.8 1.1z", shield: "M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6z" };

  function enterGuest() {
    guestMode = true; user = null; gcat = "all";
    var load = (window.BaggoDB ? BaggoDB.loadState(GUEST) : Promise.resolve(null)).catch(function () { return null; });
    return load.then(function (local) {
      if (local && local.trips && local.trips.length) { S = local; gFix(); gview = "home"; }
      else { S = emptyState(); gview = "welcome"; }
      renderGuest();
    });
  }
  function gFix() {
    if (!S) return;
    if (!S.trips.some(function (t) { return t.id === S.curTrip; })) { var last = S.trips[S.trips.length - 1]; S.curTrip = last ? last.id : null; }
    var ct = S.trips.filter(function (t) { return t.id === S.curTrip; })[0];
    if (ct && !ct.lists.some(function (l) { return l.id === S.curList; })) S.curList = ct.lists[0] ? ct.lists[0].id : null;
  }
  function guestPersist() { if (window.BaggoDB) BaggoDB.saveState(GUEST, S); }
  function gTrip() { return S && S.trips.filter(function (t) { return t.id === S.curTrip; })[0] || null; }
  function gGo(v, extra) { gview = v; if (extra) { if ("cat" in extra) gcat = extra.cat; } renderGuest(); var m = $("main"); if (m) m.scrollTop = 0; }
  function guestSignIn() { guestMode = false; gform = null; expiredMsg = null; render(); }

  function gCounts(t) { var p = 0, n = 0; t.lists.forEach(function (l) { l.items.forEach(function (i) { if (i.state === "packed") { p++; n++; } else if (i.state === "todo") n++; }); }); return { packed: p, need: n, pct: n ? Math.round(p / n * 100) : 0 }; }
  // Guest trips keep dates in start (and travelDate = start, which the countdown reads).
  function gSetDate() {
    var t = gTrip(); if (!t) return;
    openModal({ title: "When are you travelling? 📅", text: "We'll count down the days for you.", inputType: "date", value: t.start || "", ok: "Save date" }, function (v) {
      if (!parseDay(v)) return; t.start = v; t.travelDate = v; guestPersist(); renderGuest();
    });
  }
  function gClearDate() { var t = gTrip(); if (!t) return; t.start = null; t.travelDate = null; t.departAt = null; guestPersist(); renderGuest(); }

  // Build a trip from a New-trip form (shared by guest and signed-in). Nothing is created until
  // the person taps Create — the chosen starter lists only, or one empty "Packing" list.
  function myTemplates() { return (S && Array.isArray(S.myTemplates)) ? S.myTemplates : []; }
  function templateById(id) {
    for (var i = 0; i < TEMPLATES.length; i++) if (TEMPLATES[i].id === id) return TEMPLATES[i];
    var my = myTemplates(); for (var j = 0; j < my.length; j++) if (my[j].id === id) return my[j];
    return null;
  }
  function tplCard(tpl, f, rerender) {
    var b = el("button", "v2-choice"); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", f.template === tpl.id ? "true" : "false");
    var ring = el("span", "ring"); ring.appendChild(el("i")); b.appendChild(ring);
    var ct = el("span", "ct"); ct.appendChild(el("b", null, tpl.emoji + "  " + tpl.label)); ct.appendChild(el("small", null, tpl.lists.length + " lists")); b.appendChild(ct);
    b.addEventListener("click", function () { f.mode = "ready"; f.template = tpl.id; f.pick = {}; rerender(); });
    return b;
  }
  // Render the ready-made template cards + the user's own saved templates into a wrap.
  function templatePicker(wrap, f, rerender, label) {
    var tp = el("div", "v2-field"); if (label) tp.appendChild(el("span", null, label));
    var cards = el("div", "v2-choices"); cards.setAttribute("role", "radiogroup"); cards.setAttribute("aria-label", "Ready-made lists");
    TEMPLATES.forEach(function (tpl) { cards.appendChild(tplCard(tpl, f, rerender)); });
    tp.appendChild(cards); wrap.appendChild(tp);
    var mine = myTemplates();
    if (mine.length) {
      var yt = el("div", "v2-field"); yt.appendChild(el("span", null, "Your templates"));
      var yc = el("div", "v2-choices"); yc.setAttribute("role", "radiogroup"); yc.setAttribute("aria-label", "Your templates");
      mine.forEach(function (tpl) { yc.appendChild(tplCard(tpl, f, rerender)); });
      yt.appendChild(yc); wrap.appendChild(yt);
    }
  }
  function buildTripFromForm(f) {
    var lists = [];
    if (f.mode === "ready" && f.template) {
      var tpl = templateById(f.template);
      var src = tpl ? tpl.lists : [];
      lists = src.filter(function (t) { return f.pick[t[0]] !== false; }).map(function (t) {
        return { id: nid(), name: t[0], emoji: t[1], kind: t[2], items: t[3].map(function (it) { var o = { id: nid(), emoji: it[0], name: it[1], state: "todo" }; if (it[2]) o.qty = it[2]; if (it[3]) o.mnf = true; return o; }) };
      });
    }
    // Start blank (or a ready-made trip with every list unticked) → one empty Packing list.
    if (!lists.length) lists = [{ id: nid(), name: "Packing", emoji: "🎒", kind: "packing", items: [] }];
    // Transport: append the mode's add-on packing list and a "Travel day" reminder list.
    var tp = f.transport ? transportById(f.transport) : null;
    if (tp) {
      var a = tp.addon;
      lists.push({ id: nid(), name: a[0], emoji: a[1], kind: a[2], items: a[3].map(function (it) { var o = { id: nid(), emoji: it[0], name: it[1], state: "todo" }; if (it[2]) o.qty = it[2]; if (it[3]) o.mnf = true; return o; }) });
      lists.push({ id: nid(), name: "Travel day", emoji: "⏰", kind: "transport", items: tp.travel.map(function (s) { return { id: nid(), emoji: "⏰", name: s, state: "todo" }; }) });
    }
    // Every trip carries the universal "Before you leave" checklist (normalize() enforces this on load;
    // adding it at creation keeps new trips born-normalized, so a two-device pull never triggers a
    // migration-save that could clobber a concurrent edit).
    if (!lists.some(function (l) { return l.kind === "leave"; })) lists.push(mkLeaveList());
    var start = f.noDates ? null : (f.start || null);
    // Departure date + optional time → an ISO datetime (local wall-clock) for "Add to calendar".
    var departAt = (start && f.departTime) ? (start + "T" + f.departTime) : null;
    var trip = { id: nid(), name: f.name.trim(), created: Date.now(), packedAt: null, start: start, end: f.noDates ? null : (f.end || null), travelDate: start, profile: (f.mode === "ready" ? f.template : null) || null, transport: f.transport || null, departAt: departAt, lists: lists };
    if (f.travellers) trip.travellers = f.travellers;   // optional "who's going" count from the guided survey
    return trip;
  }
  // The three New-trip fields (name, dates, who's going → starter lists) rendered into a wrap.
  // `rerender` redraws the screen after a toggle; the caller adds its own header and Create button.
  function tripFormFields(wrap, f, rerender) {
    var nameF = el("label", "v2-field"); nameF.appendChild(el("span", null, "Trip name"));
    var nameI = el("input", "v2-input"); nameI.id = "ntName"; nameI.value = f.name; nameI.placeholder = "e.g. Weekend in Lisbon"; nameI.setAttribute("aria-label", "Trip name"); if (f.err) nameI.setAttribute("aria-invalid", "true");
    nameI.addEventListener("input", function () { f.name = nameI.value; f.err = ""; });
    nameF.appendChild(nameI); wrap.appendChild(nameF);
    if (f.err) { var e = el("p", "v2-err", f.err); e.setAttribute("role", "alert"); wrap.appendChild(e); }
    var datesF = el("div", "v2-field"); datesF.appendChild(el("span", null, "When?"));
    var grid = el("div", "v2-dates");
    var ds = el("input", "v2-input date"); ds.type = "date"; ds.value = f.start; ds.disabled = f.noDates; ds.setAttribute("aria-label", "Departure date"); ds.addEventListener("change", function () { f.start = ds.value; });
    var de = el("input", "v2-input date"); de.type = "date"; de.value = f.end; de.disabled = f.noDates; de.setAttribute("aria-label", "Return date"); de.addEventListener("change", function () { f.end = de.value; });
    grid.appendChild(ds); grid.appendChild(de); datesF.appendChild(grid);
    var nd = el("label", "v2-checkline"); var ndi = document.createElement("input"); ndi.type = "checkbox"; ndi.checked = f.noDates; ndi.addEventListener("change", function () { f.noDates = ndi.checked; rerender(); }); nd.appendChild(ndi); nd.appendChild(document.createTextNode("I don't know my dates yet")); datesF.appendChild(nd);
    wrap.appendChild(datesF);
    // Optional departure time → combines with the date into departAt (used for "Add to calendar").
    var timeF = el("label", "v2-field"); timeF.appendChild(el("span", null, "Departure time (optional)"));
    var ti = el("input", "v2-input date"); ti.type = "time"; ti.value = f.departTime || ""; ti.disabled = f.noDates; ti.setAttribute("aria-label", "Departure time"); ti.addEventListener("change", function () { f.departTime = ti.value; });
    timeF.appendChild(ti); wrap.appendChild(timeF);
    // Start your lists: a clear two-way choice — a blank list, or pick a ready-made template.
    var start = el("div", "v2-field"); start.appendChild(el("span", null, "Start your lists"));
    var choices = el("div", "v2-choices"); choices.setAttribute("role", "radiogroup"); choices.setAttribute("aria-label", "Start your lists");
    [["blank", "Start blank", "One empty “Packing” list to fill yourself"], ["ready", "Use a ready-made list", "Pick a template and tick what to include"]].forEach(function (p) {
      var b = el("button", "v2-choice"); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", f.mode === p[0] ? "true" : "false");
      var ring = el("span", "ring"); ring.appendChild(el("i")); b.appendChild(ring);
      var ct = el("span", "ct"); ct.appendChild(el("b", null, p[1])); ct.appendChild(el("small", null, p[2])); b.appendChild(ct);
      b.addEventListener("click", function () { f.mode = p[0]; if (p[0] === "blank") { f.template = null; f.pick = {}; } rerender(); });
      choices.appendChild(b);
    });
    start.appendChild(choices); wrap.appendChild(start);
    if (f.mode === "ready") {
      // Template picker: selectable cards (emoji + name + "N lists").
      templatePicker(wrap, f, rerender, "Choose a ready-made list");
      var chosen = templateById(f.template);
      if (chosen) {
        // The chosen template's lists, tick-to-include (nothing is added without you).
        var sl = el("div", "v2-field");
        sl.appendChild(el("span", null, "Lists in “" + chosen.label + "”"));
        sl.appendChild(el("p", "v2-sub", "Tick what to add — nothing is added without you."));
        var box = el("div"); box.style.cssText = "display:flex;flex-direction:column;gap:8px";
        chosen.lists.forEach(function (t) {
          var on = f.pick[t[0]] !== false;
          var b = el("button", "v2-starter"); b.type = "button"; b.setAttribute("role", "checkbox"); b.setAttribute("aria-checked", on ? "true" : "false");
          var bx = el("span", "box"); if (on) bx.appendChild(gsvg(G.tick, 3)); b.appendChild(bx);
          var st = el("span", "st"); st.appendChild(el("b", null, t[1] + "  " + t[0])); st.appendChild(el("small", null, t[3].length + " items")); b.appendChild(st);
          b.addEventListener("click", function () { f.pick[t[0]] = (f.pick[t[0]] === false); rerender(); });
          box.appendChild(b);
        });
        sl.appendChild(box); wrap.appendChild(sl);
      }
    }
    if (!f.mode) return;
    // Traveling by? (optional) — adds the mode's packing add-on list + a travel-day reminder list.
    var tr = el("div", "v2-field"); tr.appendChild(el("span", null, "Traveling by?"));
    var trc = el("div", "v2-choices"); trc.setAttribute("role", "radiogroup"); trc.setAttribute("aria-label", "Traveling by");
    TRANSPORT.forEach(function (m) {
      var b = el("button", "v2-choice"); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", f.transport === m.id ? "true" : "false");
      var ring = el("span", "ring"); ring.appendChild(el("i")); b.appendChild(ring);
      var ct = el("span", "ct"); ct.appendChild(el("b", null, m.emoji + "  " + m.label)); b.appendChild(ct);
      b.addEventListener("click", function () { f.transport = (f.transport === m.id ? null : m.id); rerender(); });
      trc.appendChild(b);
    });
    tr.appendChild(trc); wrap.appendChild(tr);
  }
  function gCreateTrip() {
    var f = gform;
    if (!f.name.trim()) { f.err = "Give your trip a name."; return renderGuest(); }
    var trip = buildTripFromForm(f);
    S.trips.push(trip); S.curTrip = trip.id; S.curList = trip.lists[0].id; gform = null; gcat = "all";
    guestPersist(); gGo("trip");
    toast("Trip created on this device.");
  }
  function gToggleItem(listId, id) {
    var t = gTrip(); if (!t) return; var l = t.lists.filter(function (x) { return x.id === listId; })[0]; if (!l) return;
    var it = l.items.filter(function (i) { return i.id === id; })[0]; if (!it) return;
    var was = it.state;
    it.state = it.state === "packed" ? "todo" : "packed"; if (it.state !== "packed") t.packedAt = null;
    if (it.state === "packed" && was !== "packed") buzz(10);
    var c = gCounts(t); if (c.packed < c.need) celebrated[t.id] = false; celebrateIfComplete(t, { packed: c.packed, need: c.need });
    guestPersist(); renderGuest();
  }
  function gSkipItem(listId, id) {
    var t = gTrip(); if (!t) return; var l = t.lists.filter(function (x) { return x.id === listId; })[0]; if (!l) return;
    var it = l.items.filter(function (i) { return i.id === id; })[0]; if (!it) return;
    it.state = it.state === "skip" ? "todo" : "skip"; guestPersist(); renderGuest();
  }
  function gAddItem(listId, name) {
    var t = gTrip(); if (!t) return; var l = t.lists.filter(function (x) { return x.id === listId; })[0]; if (!l) return;
    l.items.push({ id: nid(), emoji: "🧳", name: name, state: "todo" }); t.packedAt = null; guestPersist(); renderGuest();
  }

  function renderGuest() {
    if (gview === "new") return renderGNew();
    if (gview === "contacts") return renderContacts();
    if (gview === "together") return renderGTogether();
    if (gview === "trips") return renderGTrips();
    if (gview === "trip" && gTrip()) return renderGTrip();
    if (gActive().length || (S && S.trips.length)) return renderGHome();
    return renderGWelcome();
  }
  function guestCreateAccount() { authMode = "signup"; guestSignIn(); }
  function gActive() { return S ? S.trips.filter(function (t) { return !t.archived; }) : []; }
  function gArchived() { return S ? S.trips.filter(function (t) { return t.archived; }) : []; }
  function gDaysUntil(t) { return daysUntil({ travelDate: t.start }); }
  function gCountdown(t) { var n = gDaysUntil(t); if (n == null) return "No dates yet"; if (n > 1) return "In " + n + " days"; if (n === 1) return "Tomorrow"; if (n === 0) return "Today"; return "Date passed"; }
  // The trip Home focuses on: soonest upcoming, then undated, then past; most recently created breaks ties.
  function gNextTrip() {
    var a = gActive().slice(); if (!a.length) return null;
    a.sort(function (x, y) { var dx = gDaysUntil(x), dy = gDaysUntil(y); var rx = dx == null ? 1e8 : dx < 0 ? 1e7 - dx : dx; var ry = dy == null ? 1e8 : dy < 0 ? 1e7 - dy : dy; return rx - ry || (y.created || 0) - (x.created || 0); });
    return a[0];
  }
  function gNewForm() { gform = newForm(); gGo("new"); }
  /* ================= desktop rail (>=768px) =================
     A left navigation rail that replaces the mobile bottom tab bar / overflow menu on wider
     viewports (icon-only 768–1023px, icon+label >=1024px). Pure presentation of each mode's
     existing navigation — it reuses the same handlers, so no new screens or features. On phones
     it is display:none (the mobile layout is untouched). */
  function railApplies() {
    if (user) return true;                                     // signed-in: every app screen
    if (!guestMode) return false;                              // sign-in / shared-stranger screens
    if (gview === "new" && gform && gform._survey) return false;   // first-run guided survey is a clean onboarding
    return ["home", "trips", "trip", "together", "contacts", "new"].indexOf(gview) >= 0;
  }
  function railBtn(n) {
    var b = el("button", "v2-rail-btn" + (n.active ? " cur" : "")); b.type = "button";
    if (n.active) b.setAttribute("aria-current", "page");
    var ic = el("span", "v2-rail-ic"); ic.appendChild(gsvg(n.icon)); b.appendChild(ic);
    b.appendChild(el("span", "v2-rail-label", n.label));
    if (n.badge) { b.setAttribute("aria-label", n.label + " (" + n.badge + " new)"); b.appendChild(el("span", "v2-rail-badge", String(n.badge))); }
    b.addEventListener("click", n.go);
    return b;
  }
  function railNav() {
    if (user) return [
      { label: "Home", icon: G.home, active: view === "app" && appView !== "contacts", go: function () { appGo("home"); } },
      { label: "Together", icon: G.people, active: view === "family" || view === "member", badge: unread || 0, go: function () { go("family"); loadFamily(); } },
    ];
    return [
      { label: "Home", icon: G.home, active: gview === "home" || gview === "trip" || (gview === "new" && !(gform && gform._survey)), go: function () { gGo("home"); } },
      { label: "Trips", icon: G.bag, active: gview === "trips", go: function () { gGo("trips"); } },
      { label: "Together", icon: G.people, active: gview === "together", go: function () { gGo("together"); } },
    ];
  }
  function railAccount() {
    if (user) {
      var b = el("button", "v2-rail-acct"); b.type = "button"; b.setAttribute("aria-label", "Menu and account");
      var av = el("span", "v2-rail-avatar", initials(user.username)); av.style.background = avatarColor(user.username); av.setAttribute("aria-hidden", "true");
      b.appendChild(av);
      var txt = el("span", "v2-rail-accttext");
      txt.appendChild(el("span", "v2-rail-acctname", user.username));
      txt.appendChild(el("span", "v2-rail-acctsub", user.role === "admin" ? "admin" : "account"));
      b.appendChild(txt);
      b.addEventListener("click", openAppMenu);                // groups, shared lists and log out stay reachable
      return b;
    }
    var g = el("button", "v2-rail-acct"); g.type = "button"; g.setAttribute("aria-label", "Sign in or create an account");
    var ic = el("span", "v2-rail-avatar ghost"); ic.appendChild(gsvg(G.people)); ic.setAttribute("aria-hidden", "true"); g.appendChild(ic);
    var gt = el("span", "v2-rail-accttext");
    gt.appendChild(el("span", "v2-rail-acctname", "Sign in"));
    gt.appendChild(el("span", "v2-rail-acctsub", "or create account"));
    g.appendChild(gt);
    g.addEventListener("click", guestSignIn);
    return g;
  }
  function buildRail() {
    var rail = el("nav", "v2-rail"); rail.setAttribute("aria-label", "Primary");
    var logo = el("div", "v2-rail-logo"); logo.appendChild(baggoMarkImg(30)); logo.appendChild(el("span", "v2-rail-word", "Baggo"));
    rail.appendChild(logo);
    railNav().forEach(function (n) { rail.appendChild(railBtn(n)); });
    if (user) {
      rail.appendChild(railBtn({ label: "Settings", icon: G.gear, active: view === "account", go: function () { go("account"); } }));
      if (user.role === "admin") rail.appendChild(railBtn({ label: "Admin", icon: G.shield, active: view === "admin" || view === "adminuser", go: function () { go("admin"); loadAdmin(); } }));
    }
    rail.appendChild(el("div", "v2-rail-spacer"));
    rail.appendChild(railAccount());
    return rail;
  }
  function gShell(hasTabs, noRail) {
    document.body.className = "v2";
    var side = $("side"), scrim = $("scrim"); if (side) side.style.display = "none"; if (scrim) scrim.style.display = "none";   // hide v1 chrome in guest mode
    var main = $("main"); main.innerHTML = ""; main.className = "main v2";
    if (!noRail && railApplies()) { main.appendChild(buildRail()); main.classList.add("has-rail"); }
    var wrap = el("div", "v2-wrap"); main.appendChild(wrap);
    if (hasTabs) wrap.style.paddingBottom = "96px";
    return wrap;
  }
  function gBrand(wrap, withSignIn, tagline) {
    var top = el("div", "v2-top");
    top.appendChild(brandEl(!!tagline));
    if (withSignIn) top.appendChild(btn("v2-link", "Sign in", guestSignIn));
    wrap.appendChild(top); return top;
  }
  function gTabbar() {
    var bar = el("nav", "v2-tabbar"); bar.setAttribute("aria-label", "Main");
    [["home", "Home", G.home], ["trips", "Trips", G.bag], ["together", "Together", G.people]].forEach(function (x) {
      var current = x[0] === "home" ? (gview === "home" || gview === "trip") : gview === x[0];
      var b = el("button"); b.type = "button"; if (current) b.setAttribute("aria-current", "page");
      var pill = el("span", "pill"); pill.appendChild(gsvg(x[2])); b.appendChild(pill); b.appendChild(el("span", null, x[1]));
      b.addEventListener("click", function () { gGo(x[0]); });
      bar.appendChild(b);
    });
    return bar;
  }
  function renderGTogether() {
    var wrap = gShell(true); gBrand(wrap, true);
    var em = el("div", "v2-empty");
    var icon = el("span"); icon.style.cssText = "width:56px;height:56px;border-radius:16px;background:var(--together-bg);color:var(--together-fg);display:flex;align-items:center;justify-content:center"; var big = gsvg(G.people, 2); big.setAttribute("width", 28); big.setAttribute("height", 28); icon.appendChild(big); em.appendChild(icon);
    em.appendChild(el("h1", "v2-h1", "Pack together"));
    em.appendChild(el("p", "v2-sub", "Create a free account to connect your family or group: see who's ready, share a list everyone packs from, and keep your own private items private. Your trips on this device move with you — nothing is lost."));
    em.appendChild(btn("v2-btn full", "Create an account", guestCreateAccount));
    em.appendChild(btn("v2-btn sec full", "I already have one — sign in", guestSignIn));
    wrap.appendChild(em);
    $("main").appendChild(gTabbar());
  }
  function newForm(extra) { return Object.assign({ name: "", start: "", end: "", noDates: false, mode: null, template: null, transport: null, departTime: "", travellers: null, pick: {}, err: "" }, extra || {}); }
  function loadSurveyPrefs() { try { return JSON.parse(localStorage.getItem("baggo.survey") || "{}") || {}; } catch (e) { return {}; } }
  function saveSurveyPrefs(f) { try { localStorage.setItem("baggo.survey", JSON.stringify({ template: f.template, transport: f.transport, travellers: f.travellers })); } catch (e) {} }
  var SURVEY_WHO = [["solo", "Just me", 1], ["couple", "With a partner", 2], ["family", "Family", 4], ["group", "A group", 8]];
  // "Start packing" from the landing → the guided survey, pre-filled from last time's answers.
  function startSurvey() {
    var p = loadSurveyPrefs();
    gform = newForm({ _survey: true, _step: 1, mode: p.template ? "ready" : null, template: p.template || null, transport: p.transport || null, travellers: p.travellers || null });
    gGo("new");
  }
  // Landing: brand lockup + one plain line + two actions + a 3-item "why" strip. This in-app screen IS the landing.
  function renderGWelcome() {
    var wrap = gShell(false, true); gBrand(wrap, true);
    var hero = el("div", "v2-empty"); hero.style.paddingTop = "26px";
    hero.appendChild(brandLockup());
    hero.appendChild(el("p", "v2-sub", "Your travel packing companion — never leave a thing behind."));
    var row = el("div"); row.style.cssText = "display:flex;flex-direction:column;gap:10px;width:100%;margin-top:6px";
    row.appendChild(btn("v2-btn full", "Start packing", startSurvey));
    row.appendChild(btn("v2-btn sec full", "Create account", guestCreateAccount));
    if (canInstall()) row.appendChild(btn("v2-btn sec full", "📲 Install Baggo", doInstall));
    hero.appendChild(row);
    var why = el("div", "v2-why");
    [["🧳", "Ready-made lists", "Start from a template, tweak to taste"], ["👨‍👩‍👧", "Pack together", "See who's ready across your phones"], ["📴", "Works offline", "No account needed to start"]].forEach(function (w) {
      var c = el("div", "item"); c.appendChild(el("span", "e", w[0]));
      var t = el("div", "t"); t.appendChild(el("b", null, w[1])); t.appendChild(el("small", null, w[2])); c.appendChild(t);
      why.appendChild(c);
    });
    hero.appendChild(why); wrap.appendChild(hero);
  }
  // The guided survey: the first trip as a short, skippable stepper (reuses buildTripFromForm via gCreateTrip).
  function renderSurvey() {
    var f = gform; var wrap = gShell(false, true);
    var top = gBrand(wrap, false);
    top.insertBefore(btnIcon(G.back, "Back", function () { if (f._step > 1) { f._step--; renderGuest(); } else { gform = null; gGo(S.trips.length ? "home" : "welcome"); } }), top.firstChild);
    var TOTAL = 4, titles = ["", "What kind of trip?", "Who's going? (optional)", "Traveling by? (optional)", "Trip name & dates"];
    wrap.appendChild(el("h1", "v2-h1", titles[f._step]));
    var dots = el("div", "v2-dots"); dots.setAttribute("role", "img"); dots.setAttribute("aria-label", "Step " + f._step + " of " + TOTAL);
    for (var i = 1; i <= TOTAL; i++) dots.appendChild(el("span", "dot" + (i === f._step ? " on" : i < f._step ? " done" : "")));
    wrap.appendChild(dots);
    if (f._step === 1) {
      templatePicker(wrap, f, renderGuest, null);
    } else if (f._step === 2) {
      var who = el("div", "v2-choices"); who.setAttribute("role", "radiogroup"); who.setAttribute("aria-label", "Who's going");
      SURVEY_WHO.forEach(function (w) {
        var b = el("button", "v2-choice"); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", f.travellers === w[2] ? "true" : "false");
        var ring = el("span", "ring"); ring.appendChild(el("i")); b.appendChild(ring);
        var ct = el("span", "ct"); ct.appendChild(el("b", null, w[1])); b.appendChild(ct);
        b.addEventListener("click", function () { f.travellers = (f.travellers === w[2] ? null : w[2]); renderGuest(); });
        who.appendChild(b);
      });
      wrap.appendChild(who);
    } else if (f._step === 3) {
      var tr = el("div", "v2-choices"); tr.setAttribute("role", "radiogroup"); tr.setAttribute("aria-label", "Traveling by");
      TRANSPORT.forEach(function (m) {
        var b = el("button", "v2-choice"); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", f.transport === m.id ? "true" : "false");
        var ring = el("span", "ring"); ring.appendChild(el("i")); b.appendChild(ring);
        var ct = el("span", "ct"); ct.appendChild(el("b", null, m.emoji + "  " + m.label)); b.appendChild(ct);
        b.addEventListener("click", function () { f.transport = (f.transport === m.id ? null : m.id); renderGuest(); });
        tr.appendChild(b);
      });
      wrap.appendChild(tr);
    } else {
      var nameF = el("label", "v2-field"); nameF.appendChild(el("span", null, "Trip name"));
      var nameI = el("input", "v2-input"); nameI.id = "ntName"; nameI.value = f.name; nameI.placeholder = "e.g. Weekend in Lisbon"; nameI.setAttribute("aria-label", "Trip name"); if (f.err) nameI.setAttribute("aria-invalid", "true");
      nameI.addEventListener("input", function () { f.name = nameI.value; f.err = ""; });
      nameF.appendChild(nameI); wrap.appendChild(nameF);
      if (f.err) { var e = el("p", "v2-err", f.err); e.setAttribute("role", "alert"); wrap.appendChild(e); }
      var datesF = el("div", "v2-field"); datesF.appendChild(el("span", null, "When?"));
      var grid = el("div", "v2-dates");
      var ds = el("input", "v2-input date"); ds.type = "date"; ds.value = f.start; ds.disabled = f.noDates; ds.setAttribute("aria-label", "Departure date"); ds.addEventListener("change", function () { f.start = ds.value; });
      var de = el("input", "v2-input date"); de.type = "date"; de.value = f.end; de.disabled = f.noDates; de.setAttribute("aria-label", "Return date"); de.addEventListener("change", function () { f.end = de.value; });
      grid.appendChild(ds); grid.appendChild(de); datesF.appendChild(grid);
      var nd = el("label", "v2-checkline"); var ndi = document.createElement("input"); ndi.type = "checkbox"; ndi.checked = f.noDates; ndi.addEventListener("change", function () { f.noDates = ndi.checked; renderGuest(); }); nd.appendChild(ndi); nd.appendChild(document.createTextNode("I don't know my dates yet")); datesF.appendChild(nd);
      wrap.appendChild(datesF);
      var timeF = el("label", "v2-field"); timeF.appendChild(el("span", null, "Departure time (optional)"));
      var ti = el("input", "v2-input date"); ti.type = "time"; ti.value = f.departTime || ""; ti.disabled = f.noDates; ti.setAttribute("aria-label", "Departure time"); ti.addEventListener("change", function () { f.departTime = ti.value; });
      timeF.appendChild(ti); wrap.appendChild(timeF);
    }
    wrap.appendChild(btn("v2-btn full", f._step === TOTAL ? "Create trip" : "Next", function () {
      if (f._step < TOTAL) { f._step++; renderGuest(); return; }
      if (!f.name.trim()) { f.err = "Give your trip a name."; renderGuest(); return; }
      saveSurveyPrefs(f); gCreateTrip();
    }));
    wrap.appendChild(btn("v2-btn sec full", "Skip, start blank", function () {
      f.mode = "blank"; f.template = null; f.transport = null; f.travellers = null; f.pick = {};
      if (!f.name.trim()) f.name = "My trip";
      saveSurveyPrefs(f); gCreateTrip();
    }));
  }
  function renderGNew() {
    var f = gform;
    if (f && f._survey) return renderSurvey();
    var wrap = gShell(false);
    var top = gBrand(wrap, false); top.insertBefore(btnIcon(G.back, "Back", function () { gform = null; gGo(S.trips.length ? "home" : "welcome"); }), top.firstChild);
    wrap.appendChild(el("h1", "v2-h1", "Plan a trip"));
    tripFormFields(wrap, f, renderGNew);
    wrap.appendChild(btn("v2-btn full", "Create trip", gCreateTrip));
  }
  function gOpenTrip(t) { S.curTrip = t.id; gFix(); gcat = "all"; guestPersist(); gGo("trip"); }
  function gOpenList(t, listId) { S.curTrip = t.id; gFix(); gcat = listId; guestPersist(); gGo("trip"); }
  function gOtherList(t) { return t.lists.filter(function (l) { return l.kind !== "leave" && l.items.some(function (i) { return i.state === "todo"; }); })[0] || t.lists.filter(function (l) { return l.kind !== "leave"; })[0]; }
  function gLeaveList(t) { return t.lists.filter(function (l) { return l.kind === "leave"; })[0]; }

  function renderGHome() {
    var wrap = gShell(true); gBrand(wrap, true);
    var active = gActive();
    if (!active.length) {
      var em = el("div", "v2-empty");
      em.appendChild(el("h1", "v2-h1", "No active trips"));
      em.appendChild(el("p", "v2-sub", gArchived().length ? "Your trips are archived. Plan a new one, or reopen one from Trips." : "Plan your first trip to get started."));
      em.appendChild(btn("v2-btn full", "Plan a trip", gNewForm));
      if (gArchived().length) em.appendChild(btn("v2-btn sec full", "See archived trips", function () { gGo("trips"); }));
      wrap.appendChild(em); $("main").appendChild(gTabbar()); return;
    }
    var next = gNextTrip(), days = gDaysUntil(next), c = gCounts(next);
    // departure-day surfacing: on the day or the day before, lead with the final check
    var leave = gLeaveList(next);
    if (days != null && days >= 0 && days <= 1 && leave) {
      var open = leave.items.filter(function (i) { return i.state === "todo"; }).length;
      var dep = el("button", "v2-card"); dep.type = "button"; dep.style.cssText = "display:block;width:100%;text-align:start;cursor:pointer;background:var(--together-bg);border-color:var(--together)";
      dep.appendChild(el("div", "v2-kicker", (days === 0 ? "Leaving today" : "Leaving tomorrow") + " · " + next.name));
      dep.appendChild(el("div", "v2-h2", leave.emoji + " " + leave.name));
      dep.appendChild(el("p", "v2-sub", open ? (open + " thing" + (open === 1 ? "" : "s") + " left before you walk out the door.") : "You're all set — nothing left on this list."));
      dep.addEventListener("click", function () { gOpenList(next, leave.id); });
      wrap.appendChild(dep);
    }
    wrap.appendChild(el("div", "v2-kicker", "Next up"));
    var card = el("button", "v2-trip"); card.type = "button";
    card.appendChild(el("div", "tn", next.name));
    card.appendChild(el("div", "td", gCountdown(next) + (next.start ? " · " + next.start : "") + " · " + c.packed + "/" + c.need + " packed"));
    var pr = el("div", "v2-progress"); pr.setAttribute("role", "progressbar"); pr.setAttribute("aria-valuemin", "0"); pr.setAttribute("aria-valuemax", String(c.need)); pr.setAttribute("aria-valuenow", String(c.packed)); pr.style.margin = "12px 0 4px"; var fi = el("i"); fi.style.width = c.pct + "%"; pr.appendChild(fi); card.appendChild(pr);
    card.addEventListener("click", function () { gOpenTrip(next); });
    wrap.appendChild(card);
    var nextCd = v2Countdown(next, { mini: true }); if (nextCd) wrap.appendChild(nextCd);
    var ol = gOtherList(next);
    if (ol) wrap.appendChild(btn("v2-btn full", "Open " + ol.emoji + " " + ol.name, function () { gOpenList(next, ol.id); }));

    var others = active.filter(function (t) { return t.id !== next.id; });
    if (others.length) {
      wrap.appendChild(el("div", "v2-kicker", "Your other trips"));
      var ogrid = el("div", "v2-cardgrid"); wrap.appendChild(ogrid);
      others.forEach(function (t) {
        var cc = gCounts(t); var row = el("button", "v2-trip"); row.type = "button"; row.style.background = "var(--bg)";
        row.appendChild(el("div", "tn", t.name)); row.appendChild(el("div", "td", gCountdown(t) + " · " + cc.packed + "/" + cc.need + " packed"));
        row.addEventListener("click", function () { gOpenTrip(t); }); ogrid.appendChild(row);
      });
    }
    wrap.appendChild(btn("v2-btn sec full", "Plan another trip", gNewForm));
    wrap.appendChild(btn("v2-btn sec full", "Copy a trip", copyTripFromHome));
    $("main").appendChild(gTabbar());
  }

  function gDuplicateTrip(t) {
    var copy = JSON.parse(JSON.stringify(t));
    copy.id = nid(); copy.name = t.name + " (copy)"; copy.created = Date.now(); copy.packedAt = null; copy.archived = false;
    copy.start = null; copy.end = null; copy.travelDate = null;   // new dates for the new trip
    copy.lists.forEach(function (l) { l.id = nid(); l.items.forEach(function (i) { i.id = nid(); i.state = "todo"; }); });  // reset states; keep flags/qty
    S.trips.push(copy); S.curTrip = copy.id; gFix(); guestPersist(); gcat = "all"; gGo("trip");
    toast("Duplicated “" + t.name + "”. Set its dates.");
  }
  function gArchiveTrip(t) { t.archived = true; if (S.curTrip === t.id) { var a = gActive(); S.curTrip = a[0] ? a[0].id : null; } gFix(); guestPersist(); renderGuest(); toast("Archived “" + t.name + "”."); }
  function gUnarchive(t) { t.archived = false; guestPersist(); renderGuest(); }

  function renderGTrips() {
    var wrap = gShell(true); var top = gBrand(wrap, true);
    wrap.appendChild(el("h1", "v2-h1", "Trips"));
    var active = gActive();
    if (!active.length) wrap.appendChild(el("p", "v2-sub", "No active trips. Plan one below."));
    var tgrid = el("div", "v2-cardgrid"); wrap.appendChild(tgrid);
    active.forEach(function (t) {
      var cc = gCounts(t); var card = el("div", "v2-card"); card.style.display = "flex"; card.style.flexDirection = "column"; card.style.gap = "10px";
      var open = el("button", "v2-trip"); open.type = "button"; open.style.cssText = "background:transparent;border:0;padding:0;text-align:start;cursor:pointer";
      open.appendChild(el("div", "tn", t.name)); open.appendChild(el("div", "td", gCountdown(t) + " · " + cc.packed + "/" + cc.need + " packed"));
      open.addEventListener("click", function () { gOpenTrip(t); }); card.appendChild(open);
      var acts = el("div"); acts.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
      acts.appendChild(btn("v2-btn sec", "Duplicate", function () { gDuplicateTrip(t); }));
      acts.appendChild(btn("v2-btn sec", "Archive", function () { gArchiveTrip(t); }));
      card.appendChild(acts); tgrid.appendChild(card);
    });
    wrap.appendChild(btn("v2-btn full", "Plan a trip", gNewForm));
    var arch = gArchived();
    if (arch.length) {
      wrap.appendChild(el("div", "v2-kicker", "Archived"));
      arch.forEach(function (t) {
        var row = el("div", "v2-card"); row.style.cssText = "display:flex;align-items:center;gap:12px";
        row.appendChild(el("div", "tn", t.name)); var sp = el("div"); sp.style.flex = "1"; row.appendChild(sp);
        row.appendChild(btn("v2-btn sec", "Reopen", function () { gUnarchive(t); }));
        wrap.appendChild(row);
      });
    }
    $("main").appendChild(gTabbar());
  }
  function renderGTrip() {
    var t = gTrip(); var wrap = gShell(true); var top = gBrand(wrap, true);
    top.insertBefore(btnIcon(G.back, "Back", function () { gGo("home"); }), top.firstChild);
    wrap.appendChild(el("h1", "v2-h1", t.name));
    var c = gCounts(t);
    wrap.appendChild(v2Countdown(t, { onSet: gSetDate, onClear: gClearDate, counts: { t: c.need - c.packed } }));
    var gCal = calRow(t); if (gCal) wrap.appendChild(gCal);
    var gTools = el("div"); gTools.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;margin-top:2px";
    gTools.appendChild(btn("v2-btn sec", "Share & save", function () { openShareSheet({ trip: t }); }));
    if (t.transport) gTools.appendChild(btn("v2-btn sec", "Directions", function () { tripDirections(t); }));
    wrap.appendChild(gTools);
    var gTips = travelTipsSection(t); if (gTips) wrap.appendChild(gTips);
    var prow = el("div"); prow.style.cssText = "display:flex;justify-content:space-between;align-items:baseline;gap:10px";
    prow.appendChild(el("span", "v2-sub", c.packed + " of " + c.need + " packed"));
    prow.appendChild(el("span", "v2-pct", c.pct + "% packed")); wrap.appendChild(prow);
    var pr = el("div", "v2-progress"); pr.setAttribute("role", "progressbar"); pr.setAttribute("aria-valuemin", "0"); pr.setAttribute("aria-valuemax", String(c.need)); pr.setAttribute("aria-valuenow", String(c.packed)); var fi = el("i"); fi.style.width = c.pct + "%"; pr.appendChild(fi); wrap.appendChild(pr);
    // list tabs
    var tabs = el("div", "v2-listtabs"); tabs.setAttribute("role", "tablist"); tabs.setAttribute("aria-label", "Lists");
    var mk = function (id, label, count) { var b = el("button", "v2-tab"); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", gcat === id ? "true" : "false"); b.appendChild(document.createTextNode(label)); if (count != null) { var cc = el("span", "c", count); b.appendChild(cc); } b.addEventListener("click", function () { gcat = id; renderGuest(); }); return b; };
    tabs.appendChild(mk("all", "All"));
    t.lists.forEach(function (l) { var lc = l.items.filter(function (i) { return i.state === "packed"; }).length; tabs.appendChild(mk(l.id, (l.emoji ? l.emoji + " " : "") + l.name, lc + "/" + l.items.length)); });
    wrap.appendChild(tabs);
    // items
    var lists = gcat === "all" ? t.lists : t.lists.filter(function (l) { return l.id === gcat; });
    lists.forEach(function (l) {
      if (gcat === "all") { var h = el("div", "v2-listhead"); h.style.marginTop = "6px"; h.appendChild(el("h2", "v2-h2", (l.emoji ? l.emoji + " " : "") + l.name)); wrap.appendChild(h); }
      var ul = el("ul", "v2-rows"); ul.setAttribute("aria-label", l.name);
      if (!l.items.length) { var li0 = el("li"); li0.style.cssText = "background:var(--bg);padding:14px 16px;color:var(--slate);font-size:14px"; li0.textContent = "Nothing here yet."; ul.appendChild(li0); }
      l.items.forEach(function (it) {
        var li = el("li", "v2-item" + (it.state === "packed" ? " done" : it.state === "skip" ? " skip" : ""));
        var chk = el("button", "v2-check"); chk.type = "button"; chk.setAttribute("role", "checkbox"); chk.setAttribute("aria-checked", it.state === "packed" ? "true" : "false"); chk.setAttribute("aria-label", (it.state === "packed" ? "Packed: " : "Pack: ") + it.name);
        var bx = el("span", "box"); if (it.state === "packed") bx.appendChild(gsvg(G.tick, 3)); chk.appendChild(bx);
        chk.addEventListener("click", function () { gToggleItem(l.id, it.id); });
        var lab = el("button", "label"); lab.type = "button"; lab.setAttribute("aria-label", it.name);
        if (it.mnf) { var st = el("span", "star"); st.setAttribute("aria-label", "Must not forget"); st.appendChild(gsvg(G.star, 1.6)); lab.appendChild(st); }
        if (it.emoji) lab.appendChild(el("span", "emoji", it.emoji));
        lab.appendChild(el("span", "nm", it.name));
        if (it.qty && it.qty > 1) lab.appendChild(el("span", "qty", "×" + it.qty));
        var skip = el("button", "v2-skip"); skip.type = "button"; skip.setAttribute("aria-pressed", it.state === "skip" ? "true" : "false"); skip.setAttribute("aria-label", "Not needed: " + it.name); skip.title = "Not needed"; skip.appendChild(gsvg(G.skip));
        skip.addEventListener("click", function () { gSkipItem(l.id, it.id); });
        li.appendChild(chk); li.appendChild(lab); li.appendChild(skip); ul.appendChild(li);
      });
      wrap.appendChild(ul);
      if (l.kind === "leave") wrap.appendChild(contactsPrompt());
    });
    // quick add (to the current list, or the first list when on "All")
    var target = gcat === "all" ? t.lists[0] : t.lists.filter(function (l) { return l.id === gcat; })[0];
    if (target) {
      var form = document.createElement("form"); form.className = "v2-add";
      var inp = el("input", "v2-input"); inp.id = "gNewItem"; inp.maxLength = 80; inp.autocomplete = "off"; inp.placeholder = "Add to " + target.name + "…"; inp.setAttribute("aria-label", "New item");
      form.appendChild(inp); var add = el("button", "v2-btn", "Add"); add.type = "submit"; form.appendChild(add);
      form.addEventListener("submit", function (ev) { ev.preventDefault(); var v = inp.value.trim(); if (!v) { inp.focus(); return; } inp.value = ""; gAddItem(target.id, v); var n = $("gNewItem"); if (n) n.focus(); });
      wrap.appendChild(form);
    }
    $("main").appendChild(gTabbar());
  }
  function btnIcon(d, label, fn) { var b = el("button", "v2-link"); b.type = "button"; b.setAttribute("aria-label", label); b.style.cssText = "display:flex;align-items:center;justify-content:center;min-width:var(--tap);min-height:var(--tap);padding:0;margin-inline-start:-6px"; b.appendChild(gsvg(d)); if (fn) b.addEventListener("click", fn); return b; }

  /* ================= service worker ================= */
  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    // Reload once when a NEW worker takes control (a real update). A first-time visitor has no
    // controller at load, so being claimed by the first worker does NOT reload them mid-task.
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!hadController || reloaded) return; reloaded = true;
      toast("Updated to the latest version.");
      setTimeout(function () { location.reload(); }, 600);
    });
    navigator.serviceWorker.register("/sw.js").then(function (reg) {
      // The worker self-activates (skipWaiting + claim); this nudges a waiting one along too.
      if (reg.waiting && navigator.serviceWorker.controller) reg.waiting.postMessage({ type: "SKIP_WAITING" });
      reg.addEventListener("updatefound", function () {
        var sw = reg.installing; if (!sw) return;
        sw.addEventListener("statechange", function () { if (sw.state === "installed" && navigator.serviceWorker.controller) sw.postMessage({ type: "SKIP_WAITING" }); });
      });
      setInterval(function () { reg.update(); }, 60 * 60 * 1000);   // check for a new build hourly while open
    }).catch(function () { });
  }
  registerSW();

  /* ---- Install (Add to Home Screen): capture the prompt so we can offer it in-app ---- */
  var deferredInstall = null;
  function isStandalone() { try { return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true; } catch (e) { return false; } }
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent || ""); }
  function canInstall() { return !!deferredInstall || (isIOS() && !isStandalone()); }
  function doInstall() {
    if (deferredInstall) { deferredInstall.prompt(); deferredInstall.userChoice.then(function () { deferredInstall = null; }).catch(function () {}); return; }
    if (isIOS() && !isStandalone()) toast("To install: tap the Share button, then “Add to Home Screen”.");
  }
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferredInstall = e; try { render(); } catch (err) {} });
  window.addEventListener("appinstalled", function () { deferredInstall = null; toast("Baggo installed 🎉"); });

  /* ---- Mobile back button: step back within the app instead of closing it ---- */
  function backOverlayClose() {
    var sheet = document.querySelector(".v2-sheet-scrim"); if (sheet && sheet.parentNode) { sheet.parentNode.removeChild(sheet); return true; }
    if (appMenuEl) { closeAppMenu(); return true; }
    var md = $("modal"); if (md && md.classList.contains("show")) { closeModal(); return true; }
    var sd = $("side"); if (sd && sd.classList.contains("open")) { closeSide(); return true; }
    return false;
  }
  function backIsRoot() {
    if (!user) { if (shared) return false; if (guestMode) return gview === "welcome" || gview === "home"; return true; }
    if (view === "app") return appView === "home";
    return false;
  }
  function backUp() {
    if (!user) {
      if (shared) { shared = null; render(); return; }
      if (guestMode) { gGo(S && S.trips && S.trips.length ? "home" : "welcome"); return; }
      return;
    }
    if (view === "member") { view = "family"; render(); return; }
    appGo("home");
  }
  var lastRootBack = 0, backExiting = false;
  function backArm() { try { history.pushState({ baggo: 1 }, ""); } catch (e) {} }
  window.addEventListener("popstate", function () {
    if (backExiting) return;
    if (backOverlayClose()) { backArm(); return; }
    if (backIsRoot()) {
      var now = Date.now();
      if (now - lastRootBack < 2000) { backExiting = true; history.back(); return; }
      lastRootBack = now; toast("Press back again to exit"); backArm(); return;
    }
    backUp(); backArm();
  });
  backArm();
})();
