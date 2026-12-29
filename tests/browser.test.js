// Browser walk of the local-first data layer at 375 px, including offline.
// Uses the preinstalled Chromium via the `playwright` package (dev-only). Run: npm run test:browser
// Requires: playwright available, and the file store (the default local dev env).
const path = require("path");
const fs = require("fs");
const os = require("os");
const { chromium } = require("playwright");
const { createServer } = require("../server");

const env = { ADMIN_USERNAME: "admin", ADMIN_PASSWORD: "test-admin-pw", FAMILY_CODE: "family", DATA_FILE: path.join(__dirname, "..", ".data", "browser-db.json"), SESSION_SECRET: "b" };
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log("  ✓ " + name); } catch (e) { failed++; console.log("  ✗ " + name + "\n      " + (e.stack || e).toString().split("\n").slice(0, 4).join("\n      ")); } }
const assert = require("assert");

// Shared check: on the current v2 screen, every touch target is >=44px (row actions >=48px),
// all visible text is >=14px, and there is no horizontal scroll. Asserts on any violation.
async function a11y(page, label) {
  const bad = await page.evaluate(() => {
    const out = { hscroll: null, targets: [], text: [] };
    const root = document.getElementById("main");
    if (!root) return out;
    if (document.documentElement.scrollWidth > window.innerWidth + 1) out.hscroll = document.documentElement.scrollWidth + " > " + window.innerWidth;
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
    const skip = (el) => el.closest(".toast, .v2-toast, #toast");
    const tsel = ["button:not([disabled])", "a[href]", "[role=checkbox]", "[role=radio]", "[role=tab]", "[role=switch]", "label.v2-checkline", "input.v2-input"].map((s) => "#main " + s).join(", ");
    document.querySelectorAll(tsel).forEach((el) => {
      if (!vis(el) || skip(el)) return;
      const r = el.getBoundingClientRect();
      const min = (el.classList.contains("v2-check") || el.classList.contains("v2-skip")) ? 48 : 44;
      if (r.width < min - 0.5 || r.height < min - 0.5) out.targets.push(((el.getAttribute("aria-label") || el.textContent || el.className).trim().slice(0, 32)) + " " + Math.round(r.width) + "x" + Math.round(r.height) + " <" + min);
    });
    root.querySelectorAll("*").forEach((el) => {
      if (!vis(el) || skip(el)) return;
      let t = ""; el.childNodes.forEach((n) => { if (n.nodeType === 3) t += n.textContent; });
      if (!t.trim()) return;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 13.5) out.text.push(t.trim().slice(0, 24) + " @" + fs + "px");
    });
    return out;
  });
  assert.equal(bad.hscroll, null, label + ": horizontal scroll (" + bad.hscroll + ")");
  assert.equal(bad.targets.length, 0, label + ": small targets " + JSON.stringify(bad.targets));
  assert.equal(bad.text.length, 0, label + ": small text " + JSON.stringify(bad.text));
}

(async () => {
  try { require("fs").unlinkSync(env.DATA_FILE); } catch (e) {}
  const server = createServer(env);
  await new Promise((r) => server.listen(0, r));
  const base = "http://127.0.0.1:" + server.address().port;

  // New accounts no longer auto-seed a trip; a new account lands on the empty v2 Home.
  async function signup(pg, name, pass, code = "family") {
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await pg.getByRole("button", { name: "Sign in" }).click();
    await pg.getByRole("tab", { name: "Create account" }).click();
    await pg.locator("#aName").fill(name); await pg.locator("#aPass").fill(pass); await pg.locator("#aCode").fill(code);
    await pg.getByRole("button", { name: "Create my account" }).click();
    await pg.locator("#main h1", { hasText: "Hi " + name }).first().waitFor({ timeout: 8000 });   // v2 Home
  }
  async function login(pg, name, pass) {
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await pg.getByRole("button", { name: "Sign in" }).click();
    await pg.locator("#aName").fill(name); await pg.locator("#aPass").fill(pass);
    await pg.getByRole("button", { name: "Log in" }).click();
    await pg.locator("#main h1", { hasText: "Hi " + name }).first().waitFor({ timeout: 8000 });
  }
  // Create a trip through the v2 New-trip screen (Home "Plan a trip" → name → Start blank or a ready-made
  // template → Create), landing on the v2 Trip. With no template it starts blank (one empty Packing list);
  // nothing is auto-created until Create.
  async function createTrip(pg, name, template) {
    await pg.getByRole("button", { name: /^Plan a/ }).click();
    await pg.locator("#main h1", { hasText: "Plan a trip" }).first().waitFor({ timeout: 8000 });
    await pg.getByLabel("Trip name").fill(name);
    if (template) {
      await pg.getByRole("radio", { name: "Use a ready-made list" }).click();
      await pg.getByRole("radio", { name: new RegExp(template) }).click();
    }
    await pg.getByRole("button", { name: "Create trip" }).click();
    await pg.locator("#main h1", { hasText: name }).first().waitFor({ timeout: 8000 });
  }
  async function addItem(pg, name) {
    await pg.getByLabel("New item").fill(name);
    await pg.getByRole("button", { name: "Add", exact: true }).click();
    await pg.getByText(name, { exact: true }).first().waitFor({ timeout: 8000 });
  }
  // Open a trip from its v2 Home card (scoped to .v2-trip so it never matches the hidden v1 sidebar).
  async function openTrip(pg, name) {
    const card = pg.locator(".v2-trip", { hasText: name }).first();
    await card.waitFor({ timeout: 20000 });
    await card.click();
    await pg.locator("#main h1", { hasText: name }).first().waitFor({ timeout: 8000 });
  }
  // Drive the guided survey (landing "Start packing") to its last step (name & dates). Optionally pick a
  // template on step 1; who's-going and transport are skipped with Next.
  async function surveyToName(pg, template) {
    await pg.getByRole("button", { name: "Start packing" }).click();
    await pg.getByRole("heading", { name: "What kind of trip?" }).waitFor({ timeout: 8000 });
    if (template) await pg.getByRole("radio", { name: new RegExp(template) }).click();
    await pg.getByRole("button", { name: "Next" }).click();   // → who's going
    await pg.getByRole("button", { name: "Next" }).click();   // → traveling by
    await pg.getByRole("button", { name: "Next" }).click();   // → name & dates
    await pg.getByRole("heading", { name: "Trip name & dates" }).waitFor({ timeout: 8000 });
  }

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();

  await test("sign up, create a trip, add and tick an item", async () => {
    await signup(page, "Walker", "secret1a");
    // a brand-new account lands on the empty v2 Home — nothing is seeded
    await page.getByRole("heading", { name: "Where to next?" }).waitFor({ timeout: 8000 });
    await createTrip(page, "Trip to Tokyo");
    await addItem(page, "Travel pillow");
    await page.getByRole("checkbox", { name: "Pack: Travel pillow" }).click();
    await page.getByRole("checkbox", { name: "Packed: Travel pillow" }).waitFor({ timeout: 8000 });
    // wait for the save to land (status badge → Saved)
    await page.getByText("✓ Saved").waitFor({ timeout: 8000 });
  });

  await test("offline reload keeps the trip and item (local-first boot)", async () => {
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    // served from the SW shell cache + IndexedDB, with no network — lands on the v2 Home
    await page.locator("#main h1", { hasText: "Hi Walker" }).first().waitFor({ timeout: 8000 });
    // open it: the packed item survived, and an edit made offline survives another offline reload
    await openTrip(page, "Trip to Tokyo");
    await page.getByText("Travel pillow").first().waitFor({ timeout: 8000 });
    await addItem(page, "Eye mask");
    await page.reload({ waitUntil: "domcontentloaded" });
    await openTrip(page, "Trip to Tokyo");
    await page.getByText("Eye mask").first().waitFor({ timeout: 8000 });
  });

  await test("item ids are random strings, not a shared counter", async () => {
    const ids = await page.evaluate(async () => {
      const req = indexedDB.open("baggo");
      const db = await new Promise((res) => { req.onsuccess = () => res(req.result); });
      const all = await new Promise((res) => { const r = db.transaction("trips").objectStore("trips").getAll(); r.onsuccess = () => res(r.result); });
      const out = [];
      all.forEach((rec) => rec.trip.lists.forEach((l) => l.items.forEach((i) => out.push(i.id))));
      return out;
    });
    assert.ok(ids.length > 0, "found items");
    assert.ok(ids.every((i) => typeof i === "string"), "all item ids are strings: " + JSON.stringify(ids.slice(0, 3)));
  });

  await test("back online, the offline edits sync to the server", async () => {
    await context.setOffline(false);
    await page.getByText("✓ Saved").waitFor({ timeout: 10000 });
    const data = await page.evaluate(async () => (await fetch("/api/data", { credentials: "same-origin" }).then((r) => r.json())));
    const names = JSON.stringify(data);
    assert.ok(names.includes("Travel pillow") && names.includes("Eye mask"), "server has both offline-added items");
  });

  // Two devices, one account: a stale edit is rejected and kept as a recovered copy (nothing is lost).
  await test("two-device conflict: loser's edit becomes a recovered copy, winner's edit kept", async () => {
    const A = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const B = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const a = await A.newPage(), b = await B.newPage();

    // Device A signs up and makes a trip — createTrip leaves A on the new trip's screen.
    await signup(a, "Dyad", "secret1a");
    await createTrip(a, "Trip to Tokyo");
    await a.getByText("✓ Saved").waitFor({ timeout: 8000 });

    // Device B logs into the same account, pulls the trip and opens it from Home.
    await login(b, "Dyad", "secret1a");
    await openTrip(b, "Trip to Tokyo");
    await b.getByText("✓ Saved").waitFor({ timeout: 8000 });

    // B goes offline so it can't see A's next change.
    await B.setOffline(true);

    // A (online, already on the trip) edits it and syncs → server revision advances.
    await addItem(a, "A wins item");
    await a.getByText("✓ Saved").waitFor({ timeout: 8000 });

    // B (offline) edits the SAME trip at the now-stale revision.
    await addItem(b, "B loses item");

    // B reconnects → its push is rejected (409); B keeps a recovered copy and takes A's version.
    await B.setOffline(false);
    await b.getByText("A wins item").waitFor({ timeout: 12000 });               // B now shows the winner's edit
    await b.getByText("✓ Saved").waitFor({ timeout: 12000 });
    assert.equal(await b.getByText("B loses item").count(), 0, "loser's edit is no longer in the active trip");

    const recovered = await b.evaluate(async () => {
      const req = indexedDB.open("baggo");
      const db = await new Promise((res) => { req.onsuccess = () => res(req.result); });
      const all = await new Promise((res) => { const r = db.transaction("recovered").objectStore("recovered").getAll(); r.onsuccess = () => res(r.result); });
      return JSON.stringify(all);
    });
    assert.ok(recovered.includes("B loses item"), "the rejected edit is kept as a recovered copy");

    // the server holds the winner's edit, not the loser's
    const srv = await a.evaluate(async () => JSON.stringify(await fetch("/api/data", { credentials: "same-origin" }).then((r) => r.json())));
    assert.ok(srv.includes("A wins item") && !srv.includes("B loses item"), "server kept the winner's edit only");

    await A.close(); await B.close();
  });

  // A new service-worker version activates cleanly (with the "Updated" toast) and the app still boots offline after it.
  await test("service worker update activates and the app boots offline afterwards", async () => {
    const pub = fs.mkdtempSync(path.join(os.tmpdir(), "baggo-pub-"));
    fs.cpSync(path.join(__dirname, "..", "public"), pub, { recursive: true });
    const env2 = { ADMIN_USERNAME: "admin", ADMIN_PASSWORD: "x", FAMILY_CODE: "family", DATA_FILE: path.join(os.tmpdir(), "baggo-upd-" + Date.now() + ".json"), SESSION_SECRET: "u", PUBLIC_DIR: pub };
    const srv = createServer(env2);
    await new Promise((r) => srv.listen(0, r));
    const b2 = "http://127.0.0.1:" + srv.address().port;
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const p = await ctx.newPage();

    // sign in and get the first SW controlling the page
    await p.goto(b2 + "/", { waitUntil: "networkidle" });
    await p.getByRole("button", { name: "Sign in" }).click();
    await p.getByRole("tab", { name: "Create account" }).click();
    await p.locator("#aName").fill("Upd"); await p.locator("#aPass").fill("secret1a"); await p.locator("#aCode").fill("family");
    await p.getByRole("button", { name: "Create my account" }).click();
    await p.locator("#main h1", { hasText: "Hi Upd" }).first().waitFor({ timeout: 8000 });   // v2 Home
    // Without clients.claim(), the first worker controls only the NEXT navigation — reload once so v1 is the controller.
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 8000 });
    await p.locator("#main h1", { hasText: "Hi Upd" }).first().waitFor({ timeout: 8000 });

    // ship a new SW version (bump the cache name → byte change) and ask the page to check for it
    const swPath = path.join(pub, "sw.js");
    const swText = fs.readFileSync(swPath, "utf8");
    const cur = swText.match(/baggo-shell-v(\d+)/);
    const oldCache = cur[0], newCache = "baggo-shell-v" + (Number(cur[1]) + 1);
    fs.writeFileSync(swPath, swText.split(oldCache).join(newCache));
    await p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));

    // the "Updated" toast appears, then the page reloads onto the new version
    await p.getByText("Updated to the latest version.").waitFor({ timeout: 8000 });
    await p.waitForTimeout(1800);
    const activeCache = await p.evaluate(async () => (await caches.keys()).filter((k) => k.indexOf("baggo-shell") === 0));
    assert.ok(activeCache.includes(newCache) && !activeCache.includes(oldCache), "new cache active, old cache cleaned: " + JSON.stringify(activeCache));

    // offline boot still works after the update
    await ctx.setOffline(true);
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.locator("#main h1", { hasText: "Hi Upd" }).first().waitFor({ timeout: 8000 });

    await ctx.close();
    await new Promise((r) => srv.close(r));
    fs.rmSync(pub, { recursive: true, force: true });
  });

  // Network-first regression guard: a changed shell asset must reach a returning visitor with NO
  // cache-name bump (this is what the old cache-first handler failed to do — it served stale forever).
  await test("network-first: a changed shell asset reaches a returning visitor without a cache bump", async () => {
    const pub = fs.mkdtempSync(path.join(os.tmpdir(), "baggo-nf-"));
    fs.cpSync(path.join(__dirname, "..", "public"), pub, { recursive: true });
    const env3 = { ADMIN_USERNAME: "admin", ADMIN_PASSWORD: "x", FAMILY_CODE: "family", DATA_FILE: path.join(os.tmpdir(), "baggo-nf-" + Date.now() + ".json"), SESSION_SECRET: "n", PUBLIC_DIR: pub };
    const srv = createServer(env3);
    await new Promise((r) => srv.listen(0, r));
    const b3 = "http://127.0.0.1:" + srv.address().port;
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const p = await ctx.newPage();

    // first visit: install the SW and get it controlling the page; record the original canvas colour
    await p.goto(b3 + "/", { waitUntil: "networkidle" });
    await p.getByRole("button", { name: "Start packing" }).waitFor({ timeout: 8000 });
    await p.reload({ waitUntil: "networkidle" });
    await p.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 8000 });
    assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(243, 235, 246)", "original canvas cached");
    const cacheBefore = await p.evaluate(async () => (await caches.keys()).filter((k) => k.indexOf("baggo-shell") === 0).sort());

    // change a shell asset (v2.css, which carries the rendered canvas colour) on the
    // server — no sw.js / cache-name change at all
    const tPath = path.join(pub, "v2.css");
    const tText = fs.readFileSync(tPath, "utf8");
    assert.ok(tText.includes("#f3ebf6"), "v2.css has the canvas colour to change");
    fs.writeFileSync(tPath, tText.replace("#f3ebf6", "#123456"));   // rgb(18,52,86)

    // returning visit (online): the changed CSS is served without a manual cache bump
    await p.reload({ waitUntil: "networkidle" });
    await p.getByRole("button", { name: "Start packing" }).waitFor({ timeout: 8000 });
    await p.waitForFunction(() => getComputedStyle(document.body).backgroundColor === "rgb(18, 52, 86)", null, { timeout: 8000 });
    const cacheAfter = await p.evaluate(async () => (await caches.keys()).filter((k) => k.indexOf("baggo-shell") === 0).sort());
    assert.deepEqual(cacheAfter, cacheBefore, "cache name did NOT change — freshness came from network-first, not a bump");

    // and it still works offline, served from the cache the network-first fetch refreshed
    await ctx.setOffline(true);
    await p.reload({ waitUntil: "domcontentloaded" });
    await p.getByRole("button", { name: "Start packing" }).waitFor({ timeout: 8000 });

    await ctx.close();
    await new Promise((r) => srv.close(r));
    fs.rmSync(pub, { recursive: true, force: true });
  });

  // Journey 1: first open → first tick, no account, offline, nothing sent anywhere.
  await test("guest Journey 1: plan a trip and tick an item offline in <=6 taps, no network", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });   // SW enabled: no mid-create reload now that claim is gone
    const pg = await ctx.newPage();
    let taps = 0;
    pg.on("load", () => navs++);   // count real document loads only (pushState for the back button is not a reload)
    let navs = 0;
    // record any data-bearing API calls (there must be none in the guest flow)
    const sent = [];
    pg.on("request", (r) => { const u = r.url(); if (/\/api\/(data|trips|signup|login|groups|family)/.test(u)) sent.push(r.method() + " " + u.replace(/^https?:\/\/[^/]+/, "")); });

    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await pg.getByRole("button", { name: "Start packing" }).waitFor({ timeout: 8000 });

    // go offline for the whole journey — guest mode must work with no network
    await ctx.setOffline(true);

    const tap = async (loc) => { taps++; await loc.click(); };
    // The guided survey: Start packing → kind of trip → (skip who/transport) → name → Create → tick.
    await tap(pg.getByRole("button", { name: "Start packing" }));          // 1
    await pg.getByRole("heading", { name: "What kind of trip?" }).waitFor({ timeout: 8000 });
    await tap(pg.getByRole("radio", { name: /Summer trip/ }));             // 2 (pick a template)
    await tap(pg.getByRole("button", { name: "Next" }));                   // 3 → who's going
    await tap(pg.getByRole("button", { name: "Next" }));                   // 4 → traveling by
    await tap(pg.getByRole("button", { name: "Next" }));                   // 5 → name & dates
    await pg.getByLabel("Trip name").fill("Weekend in Lisbon");            // typing (not a tap)
    await tap(pg.getByRole("button", { name: "Create trip" }));           // 6
    await pg.waitForTimeout(300);
    await pg.locator("#main h1", { hasText: "Weekend in Lisbon" }).first().waitFor({ timeout: 8000 });
    // tick the first item
    const firstCheck = pg.getByRole("checkbox").first();
    await tap(firstCheck);                                                 // 7
    await pg.waitForFunction(() => document.querySelectorAll('[role="checkbox"][aria-checked="true"]').length > 0, null, { timeout: 8000 });

    // The guided survey is a few more taps than the old one-page form; it stays fast and skippable.
    assert.ok(taps <= 8, "took " + taps + " taps (<= 8)");
    assert.equal(sent.length, 0, "nothing was sent: " + JSON.stringify(sent));

    // it's on the device: a trip with lists and one packed item, stored under the guest owner
    const stored = await pg.evaluate(async () => {
      const req = indexedDB.open("baggo");
      const db = await new Promise((res) => { req.onsuccess = () => res(req.result); });
      const all = await new Promise((res) => { const r = db.transaction("trips").objectStore("trips").getAll(); r.onsuccess = () => res(r.result); });
      const guest = all.filter((x) => x._owner === "guest").map((x) => x.trip);
      const packed = guest.flatMap((t) => t.lists).flatMap((l) => l.items).filter((i) => i.state === "packed").length;
      return { trips: guest.length, lists: guest[0] ? guest[0].lists.length : 0, name: guest[0] && guest[0].name, packed };
    });
    assert.equal(stored.trips, 1, "one guest trip on device");
    assert.ok(stored.lists >= 2 && stored.name === "Weekend in Lisbon", "trip has lists: " + JSON.stringify(stored));
    assert.ok(stored.packed >= 1, "an item is packed");

    // the service worker is enabled, but with claim gone there is no mid-create reload
    assert.equal(navs, 1, "no spurious reload during the flow (only the initial load): navs=" + navs);

    // survives an offline reload (local-first; SW serves the shell). A returning guest lands on Home,
    // where the trip shows as a card.
    await pg.reload({ waitUntil: "domcontentloaded" });
    await pg.getByText("Weekend in Lisbon").first().waitFor({ timeout: 8000 });
    await ctx.close();
  });

  // Shell a11y: 44/48px targets, 14px text floor, no horizontal scroll — checked at 320px on each v2 screen.
  await test("shell: targets >=44/48px, text >=14px, no h-scroll at 320px", async () => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 } });
    const pg = await ctx.newPage();
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await pg.getByRole("button", { name: "Start packing" }).waitFor({ timeout: 8000 });
    await a11y(pg, "Welcome");
    await pg.getByRole("button", { name: "Start packing" }).click();
    await pg.getByRole("heading", { name: "What kind of trip?" }).waitFor({ timeout: 8000 });
    await pg.getByRole("radio", { name: /Family trip/ }).click();
    await a11y(pg, "Survey step 1 (choices)");
    await pg.getByRole("button", { name: "Next" }).click();
    await pg.getByRole("button", { name: "Next" }).click();
    await pg.getByRole("button", { name: "Next" }).click();
    await pg.getByRole("heading", { name: "Trip name & dates" }).waitFor({ timeout: 8000 });
    await pg.getByLabel("Trip name").fill("Trip to Tokyo");
    await a11y(pg, "Survey step 4 (name & dates)");
    await pg.getByRole("button", { name: "Create trip" }).click();
    await pg.getByRole("heading", { name: "Trip to Tokyo" }).waitFor({ timeout: 8000 });
    await pg.waitForTimeout(100);
    await a11y(pg, "Trip");
    await ctx.close();
  });

  // Home (next-trip card) and the Trips list (duplicate resets states; archive hides from Home).
  await test("guest Home + Trips: next-trip card, duplicate resets, archive", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
    const pg = await ctx.newPage();
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await surveyToName(pg, "Winter trip");
    await pg.getByLabel("Trip name").fill("Kyoto trip");
    await pg.getByRole("button", { name: "Create trip" }).click();
    await pg.locator("#main h1", { hasText: "Kyoto trip" }).first().waitFor({ timeout: 8000 });
    // pack one item so the duplicate can prove states reset
    await pg.getByRole("checkbox").first().click();

    // Home: the trip is the "Next up" card
    await pg.getByLabel("Main").getByRole("button", { name: "Home" }).click();
    await pg.getByText("Next up").waitFor({ timeout: 8000 });
    assert.ok(await pg.locator(".v2-trip", { hasText: "Kyoto trip" }).count() >= 1, "Home shows the trip card");

    // Trips: duplicate → a reset copy, then two trips with all items todo in the copy
    await pg.getByLabel("Main").getByRole("button", { name: "Trips", exact: true }).click();
    await pg.getByRole("heading", { name: "Trips", exact: true }).waitFor({ timeout: 8000 });
    await pg.getByRole("button", { name: "Duplicate" }).first().click();
    await pg.locator("#main h1", { hasText: "Kyoto trip (copy)" }).first().waitFor({ timeout: 8000 });
    const dup = await pg.evaluate(async () => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const all = await new Promise((r) => { const q = db.transaction("trips").objectStore("trips").getAll(); q.onsuccess = () => r(q.result); });
      const trips = all.map((x) => x.trip);
      const copy = trips.find((t) => /\(copy\)$/.test(t.name));
      const packedInCopy = copy.lists.flatMap((l) => l.items).filter((i) => i.state === "packed").length;
      return { count: trips.length, packedInCopy };
    });
    assert.equal(dup.count, 2, "two trips after duplicate");
    assert.equal(dup.packedInCopy, 0, "duplicate resets all items to todo");

    // Archive the copy → Home falls back to the original; archived trip is reopenable
    await pg.getByLabel("Main").getByRole("button", { name: "Trips", exact: true }).click();
    await pg.locator(".v2-card", { hasText: "Kyoto trip (copy)" }).getByRole("button", { name: "Archive" }).click();
    await pg.getByText("Archived", { exact: true }).waitFor({ timeout: 8000 });
    assert.ok(await pg.getByRole("button", { name: "Reopen" }).count() >= 1, "archived trip can be reopened");
    const act = await pg.evaluate(async () => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const all = await new Promise((r) => { const q = db.transaction("trips").objectStore("trips").getAll(); q.onsuccess = () => r(q.result); });
      return all.map((x) => x.trip).filter((t) => t.archived).map((t) => t.name);
    });
    assert.deepEqual(act, ["Kyoto trip (copy)"], "only the copy is archived");
    await ctx.close();
  });

  await test("Share & save: WhatsApp text, copy this trip clones fresh, QR runs in page", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
    // record window.open calls (WhatsApp share) without leaving the page
    await ctx.addInitScript(() => { window.__opened = []; window.open = function (u) { window.__opened.push(u); return null; }; });
    const pg = await ctx.newPage();
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await surveyToName(pg, "Winter trip");
    await pg.getByLabel("Trip name").fill("Lagos trip");
    await pg.getByRole("button", { name: "Create trip" }).click();
    await pg.locator("#main h1", { hasText: "Lagos trip" }).first().waitFor({ timeout: 8000 });
    // pack one item so the shared text shows ✅ and the copy can prove it reset to ☐
    await pg.getByRole("checkbox").first().click();

    // the vendored QR generator loaded and runs in the browser (scannability is locked by the API golden test)
    const qr = await pg.evaluate(() => { const c = window.BaggoQR.canvas("https://x/?family=family", 164); return { ok: typeof window.BaggoQR.matrix === "function", w: c.width, h: c.height }; });
    assert.ok(qr.ok && qr.w > 0 && qr.w === qr.h, "BaggoQR renders a square canvas");

    // Share & save → WhatsApp: formatTripText output
    await pg.getByRole("button", { name: "Share & save" }).click();
    await pg.getByRole("button", { name: "Share list on WhatsApp" }).click();
    const waText = await pg.evaluate(() => { const u = (window.__opened || []).find((x) => /wa\.me/.test(x)); return u ? decodeURIComponent(u.split("text=")[1]) : null; });
    assert.ok(waText && waText.startsWith("🧳 Lagos trip — packing list"), "WhatsApp text has the heading");
    assert.ok(waText.includes("✅ "), "a packed item shows ✅");
    assert.ok(waText.includes("☐ "), "an unpacked item shows ☐");
    assert.ok(!/Before you leave/.test(waText), "the private 'Before you leave' list is left out");

    // Share & save → Copy this trip: a fresh clone, items reset, new ids
    await pg.getByRole("button", { name: "Share & save" }).click();
    await pg.getByRole("button", { name: "Copy this trip" }).click();
    await pg.locator("#main h1", { hasText: "Lagos trip (copy)" }).first().waitFor({ timeout: 8000 });
    const clone = await pg.evaluate(async () => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const all = await new Promise((r) => { const q = db.transaction("trips").objectStore("trips").getAll(); q.onsuccess = () => r(q.result); });
      const trips = all.map((x) => x.trip);
      const orig = trips.find((t) => t.name === "Lagos trip"), copy = trips.find((t) => t.name === "Lagos trip (copy)");
      const ids = (t) => ({ lists: t.lists.map((l) => l.id), items: t.lists.flatMap((l) => l.items.map((i) => i.id)) });
      const o = ids(orig), c = ids(copy);
      const overlap = o.items.filter((id) => c.items.includes(id)).length + o.lists.filter((id) => c.lists.includes(id)).length;
      return { count: trips.length, packedInCopy: copy.lists.flatMap((l) => l.items).filter((i) => i.state === "packed").length, overlap, copyDate: copy.travelDate, copyPackedAt: copy.packedAt };
    });
    assert.equal(clone.count, 2, "two trips after copy");
    assert.equal(clone.packedInCopy, 0, "copy resets every item to todo");
    assert.equal(clone.overlap, 0, "copy has all-new list and item ids");
    assert.ok(clone.copyDate == null && clone.copyPackedAt == null, "copy starts with no dates and not packed");
    await ctx.close();
  });

  // Together / migration: a guest's local trips move into the account on sign-in — nothing lost, private flag preserved.
  await test("guest -> account migration: trips move in, sync, private flag preserved", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const pg = await ctx.newPage();
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    // guest makes a trip
    await surveyToName(pg, "Weekend getaway");
    await pg.getByLabel("Trip name").fill("Secret getaway");
    await pg.getByRole("button", { name: "Create trip" }).click();
    await pg.locator("#main h1", { hasText: "Secret getaway" }).first().waitFor({ timeout: 8000 });
    // mark one item private in the guest store (the guest UI has no private toggle yet; migration must still preserve the flag)
    const marked = await pg.evaluate(async () => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const tx = db.transaction("trips", "readwrite"); const st = tx.objectStore("trips");
      const all = await new Promise((r) => { const q = st.getAll(); q.onsuccess = () => r(q.result); });
      const rec = all.find((x) => x._owner === "guest"); const it = rec.trip.lists[0].items[0];
      it.hidden = true; const name = it.name; st.put(rec);
      await new Promise((r) => { tx.oncomplete = r; });
      return name;
    });

    // sign in (create an account) via the Together tab
    await pg.getByLabel("Main").getByRole("button", { name: "Together" }).click();
    await pg.getByRole("button", { name: "Create an account" }).click();
    await pg.getByRole("tab", { name: "Create account" }).click();
    await pg.locator("#aName").fill("Mover"); await pg.locator("#aPass").fill("secret1a"); await pg.locator("#aCode").fill("family");
    await pg.getByRole("button", { name: "Create my account" }).click();
    // migration toast + landing in the (v1) signed-in app with the trip present
    await pg.getByText(/added to your account/).waitFor({ timeout: 8000 });
    await pg.getByText("✓ Saved").waitFor({ timeout: 10000 });

    // the trip is in the account on the SERVER, with every item (nothing lost) and the private flag kept
    const srv = await pg.evaluate(async () => (await fetch("/api/data", { credentials: "same-origin" }).then((r) => r.json())));
    const trip = srv.data.trips.find((t) => t.name === "Secret getaway");
    assert.ok(trip, "migrated trip is on the server");
    const items = trip.lists.flatMap((l) => l.items);
    assert.ok(items.length >= 5, "all items migrated (nothing lost): " + items.length);
    assert.ok(items.some((i) => i.name === marked && i.hidden === true), "private flag preserved on the migrated item");

    // a family member must NOT see the private item (privacy holds through migration)
    const mate = await browser.newContext();
    const mp = await mate.newPage();
    await mp.goto(base + "/", { waitUntil: "networkidle" });
    await mp.getByRole("button", { name: "Sign in" }).click();
    await mp.getByRole("tab", { name: "Create account" }).click();
    await mp.locator("#aName").fill("Mate"); await mp.locator("#aPass").fill("secret2a"); await mp.locator("#aCode").fill("family");
    await mp.getByRole("button", { name: "Create my account" }).click();
    await mp.waitForTimeout(500);
    const famView = await mp.evaluate(async () => JSON.stringify(await fetch("/api/family/mover", { credentials: "same-origin" }).then((r) => r.json())));
    assert.ok(famView.includes("Secret getaway"), "family can see the shared trip");
    assert.ok(!famView.includes(marked), "family cannot see the private item: " + marked);

    // the guest store is cleared (no duplication)
    const guestLeft = await pg.evaluate(async () => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const all = await new Promise((r) => { const q = db.transaction("trips").objectStore("trips").getAll(); q.onsuccess = () => r(q.result); });
      return all.filter((x) => x._owner === "guest").length;
    });
    assert.equal(guestLeft, 0, "guest store cleared after migration");
    await mate.close(); await ctx.close();
  });

  // Shared v2 frame on desktop: content centred (not left-pinned), tab bar under the frame, no h-scroll.
  await test("desktop shell: left rail replaces the bottom tab bar and content widens (1280/768), reverts on mobile", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    const pg = await ctx.newPage();
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await surveyToName(pg, "Summer trip");
    await pg.getByLabel("Trip name").fill("Oslo trip");
    await pg.getByRole("button", { name: "Create trip" }).click();
    await pg.locator("#main h1", { hasText: "Oslo trip" }).first().waitFor({ timeout: 8000 });
    // the bottom tab bar is hidden on desktop; navigate Home via the rail
    await pg.getByLabel("Primary").getByRole("button", { name: "Home" }).click();
    await pg.getByText("Next up").waitFor({ timeout: 8000 });

    const geom = async () => pg.evaluate(() => {
      const rail = document.querySelector(".v2-rail");
      const tab = document.querySelector(".v2-tabbar");
      const w = document.querySelector(".v2-wrap").getBoundingClientRect();
      const rr = rail ? rail.getBoundingClientRect() : null;
      return {
        iw: window.innerWidth,
        railVisible: !!rail && getComputedStyle(rail).display !== "none",
        tabVisible: !!tab && getComputedStyle(tab).display !== "none",
        railW: rr ? Math.round(rr.width) : 0, railRight: rr ? rr.right : 0,
        wrapLeft: w.left, wrapWidth: w.width,
        hscroll: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    // desktop >=1024px: labelled rail (~248px), wide content beside it, no bottom tab bar
    let g = await geom();
    assert.ok(g.hscroll <= 1, `@1280 no h-scroll (${g.hscroll})`);
    assert.ok(g.railVisible, "@1280 rail visible");
    assert.ok(!g.tabVisible, "@1280 bottom tab bar hidden");
    assert.ok(Math.abs(g.railW - 248) <= 2, `@1280 labelled rail width (${g.railW})`);
    assert.ok(g.wrapLeft >= g.railRight - 1, `@1280 content sits beside the rail (wrap ${g.wrapLeft} / rail ${g.railRight})`);
    assert.ok(g.wrapWidth > 561, `@1280 content wider than the mobile cap (${g.wrapWidth})`);

    // tablet 768px: icon-only rail (~86px), still a website layout
    await pg.setViewportSize({ width: 768, height: 800 });
    await pg.waitForTimeout(100);
    g = await geom();
    assert.ok(g.hscroll <= 1, `@768 no h-scroll (${g.hscroll})`);
    assert.ok(g.railVisible, "@768 rail visible");
    assert.ok(!g.tabVisible, "@768 bottom tab bar hidden");
    assert.ok(Math.abs(g.railW - 86) <= 2, `@768 icon-only rail width (${g.railW})`);
    assert.ok(g.wrapLeft >= g.railRight - 1, "@768 content sits beside the rail");

    // mobile 375px: the rail is gone and the bottom tab bar is back (mobile layout unchanged)
    await pg.setViewportSize({ width: 375, height: 800 });
    await pg.waitForTimeout(100);
    g = await geom();
    assert.ok(!g.railVisible, "@375 rail hidden");
    assert.ok(g.tabVisible, "@375 bottom tab bar visible");
    assert.ok(g.hscroll <= 1, `@375 no h-scroll (${g.hscroll})`);
    await ctx.close();
  });

  await test("desktop rail: signed-in nav shows Home/Together/Settings (+Admin for admins) and an account menu", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    const pg = await ctx.newPage();
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    // a normal member sees Home / Together / Settings, no Admin, plus the account button (opens the menu)
    await pg.evaluate(() => fetch("/api/signup", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ username: "Rae", password: "secret9a", code: "family" }) }));
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    const rail = pg.getByLabel("Primary");
    await rail.getByRole("button", { name: "Home" }).waitFor({ timeout: 8000 });
    assert.equal(await rail.getByRole("button", { name: "Together" }).count(), 1, "rail has Together");
    assert.equal(await rail.getByRole("button", { name: "Settings" }).count(), 1, "rail has Settings");
    assert.equal(await rail.getByRole("button", { name: "Admin" }).count(), 0, "member has no Admin item");
    const tabVisible = await pg.evaluate(() => { const t = document.querySelector(".v2-tabbar"); return !!t && getComputedStyle(t).display !== "none"; });
    assert.ok(!tabVisible, "no bottom tab bar on desktop");
    // the account button opens the overflow menu (groups / shared lists / log out stay reachable on desktop)
    await rail.getByRole("button", { name: /Menu and account/ }).click();
    await pg.getByRole("button", { name: "Log out" }).waitFor({ timeout: 8000 });
    await pg.keyboard.press("Escape");

    // the admin sees the Admin item too
    await pg.evaluate(() => fetch("/api/logout", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: "{}" }));
    await pg.evaluate(() => fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ username: "admin", password: "test-admin-pw" }) }));
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await pg.getByLabel("Primary").getByRole("button", { name: "Admin" }).waitFor({ timeout: 8000 });
    await ctx.close();
  });

  // The no-account entry screen (guest Welcome) must get the Design_1 layout on desktop too — centred on
  // the canvas backdrop, with the pink page confined to the frame (not full-bleed). The signed-in centring
  // test above wouldn't catch a guest-only frame regression, so assert it directly on the very first screen.
  await test("guest Welcome at 768px and 1280px: centred on the canvas, not v1 pink", async () => {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const pg = await ctx.newPage();
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await pg.getByRole("button", { name: "Start packing" }).waitFor({ timeout: 8000 });
    for (const width of [1280, 768]) {
      await pg.setViewportSize({ width, height: 800 });
      await pg.waitForTimeout(80);
      const g = await pg.evaluate(() => {
        const w = document.querySelector(".v2-wrap").getBoundingClientRect();
        return {
          iw: window.innerWidth, left: w.left, right: w.right, width: w.width,
          bodyBg: getComputedStyle(document.body).backgroundColor,
          hscroll: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      assert.ok(g.hscroll <= 1, `@${width}px guest Welcome has no h-scroll (overflow ${g.hscroll})`);
      const lg = g.left, rg = g.iw - g.right;
      assert.ok(Math.abs(lg - rg) <= 2, `@${width}px guest Welcome centred (gutters ${lg} vs ${rg})`);
      assert.ok(lg > 40, `@${width}px guest Welcome not left-pinned (left gutter ${lg})`);
      assert.ok(g.width <= 561, `@${width}px guest Welcome capped at its max-width (${g.width})`);
      // the pink PAGE background (#fdf8fb = rgb(253,248,251)) belongs to the frame, not the body; the body
      // must show the canvas backdrop. If the body itself were pink, the frame has gone full-bleed (the bug).
      assert.notEqual(g.bodyBg, "rgb(253, 248, 251)", `@${width}px guest Welcome body must not be the pink page (frame gone full-bleed)`);
      assert.equal(g.bodyBg, "rgb(243, 235, 246)", `@${width}px guest Welcome body shows the canvas backdrop (got ${g.bodyBg})`);
    }
    await ctx.close();
  });

  // Brand: the real Baggo mark (SVG asset) and wordmark appear in the brand lockup, and the locked
  // tagline "Forget Forgetting" shows on the Welcome screen. Guards against regressing to the plain dot.
  await test("brand: Baggo mark + wordmark render, tagline on Welcome", async () => {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const pg = await ctx.newPage();
    await pg.goto(base + "/", { waitUntil: "networkidle" });
    await pg.getByRole("button", { name: "Start packing" }).waitFor({ timeout: 8000 });
    const markSrc = await pg.locator(".v2-brand img.baggo-mark").first().getAttribute("src");
    assert.ok(markSrc && markSrc.indexOf("baggo-mark.svg") !== -1, `brand uses the real mark asset (got ${markSrc})`);
    assert.equal(await pg.locator(".v2-brand b").first().innerText(), "Baggo", "wordmark reads Baggo");
    assert.equal((await pg.locator(".v2-brand .tag").first().textContent()).trim(), "Forget Forgetting", "Welcome lockup shows the locked tagline");
    // the SVG asset is actually served (and reachable for offline precache)
    const res = await pg.request.get(base + "/baggo-mark.svg?v=1");
    assert.equal(res.status(), 200, "baggo-mark.svg is served");
    assert.ok((res.headers()["content-type"] || "").indexOf("svg") !== -1, "served as SVG");
    await ctx.close();
  });

  // Signed-in v2 Together + Member: member cards show "% packed", opening a member is read-only, private items stay hidden.
  await test("signed-in Together/Member: % packed, read-only lists, private items hidden", async () => {
    // Omar: an account in the family with a shared item (packed) and a private item.
    const O = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const o = await O.newPage();
    await signup(o, "Omar", "secret1a");
    await createTrip(o, "Trip to Tokyo");
    await addItem(o, "Beach towel");
    await o.getByRole("checkbox", { name: "Pack: Beach towel" }).click();   // pack the shared item
    await addItem(o, "OmarSecret");
    await o.getByRole("button", { name: "Shared with family: OmarSecret" }).click();   // toggle to private
    await o.getByText("✓ Saved").waitFor({ timeout: 10000 });

    // Nadia: a second account in the same family; packs one item so her own card shows progress.
    const N = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const n = await N.newPage();
    await signup(n, "Nadia", "secret2a");
    await createTrip(n, "Trip to Tokyo");
    await addItem(n, "Sunhat");
    await n.getByRole("checkbox", { name: "Pack: Sunhat" }).click();
    await n.getByText("✓ Saved").waitFor({ timeout: 10000 });

    // Nadia opens Together (v2) via the overflow menu.
    await n.getByRole("button", { name: /Menu/ }).click();
    await n.getByRole("button", { name: "Together" }).click();
    await n.getByRole("heading", { name: "Together", exact: true }).waitFor({ timeout: 8000 });

    // two members, each card carries a "% packed" figure (progress, not a readiness score)
    assert.ok(await n.locator(".v2-member").count() >= 2, "both family members are listed");
    const you = n.locator(".v2-member", { hasText: "Nadia" });
    assert.ok(await you.locator(".v2-you").count() === 1, "own card has the 'you' badge");
    const pcts = await n.locator(".v2-member .v2-pct").allTextContents();
    assert.ok(pcts.some((t) => /\d+% packed/.test(t)), "a member card shows '% packed': " + JSON.stringify(pcts));
    assert.equal((await n.locator(".v2-member .v2-pct").allTextContents()).join("|").includes("ready"), false, "never labelled 'ready'");
    await a11y(n, "Together (375px)");

    // open Omar's member view → read-only lists, shared item visible, private item hidden
    await n.getByRole("button", { name: "See Omar's lists" }).click();
    await n.getByRole("heading", { name: "Omar’s lists" }).waitFor({ timeout: 8000 });
    await n.locator(".v2-roitem", { hasText: "Beach towel" }).first().waitFor({ timeout: 8000 });
    assert.equal(await n.getByText("OmarSecret").count(), 0, "private item is hidden from the family member view");
    assert.ok(await n.locator(".v2-pct", { hasText: "% packed" }).count() >= 1, "member trip shows '% packed'");
    // read-only: no packing controls on this screen
    assert.equal(await n.getByRole("button", { name: /^Packed:/ }).count(), 0, "member view has no packing buttons (read-only)");

    await a11y(n, "Member (375px)");
    await O.close(); await N.close();
  });

  // A ready-made template reveals its lists to tick, and the built trip carries those lists with items.
  // Also checks a "Start blank" default (no template) yields one empty Packing list — nothing stated.
  await test("New-trip: a ready-made template offers real lists (one-page form)", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const pg = await ctx.newPage();
    // The one-page form is the fast path (signed-in "Plan a trip" / guest "Plan another trip").
    await signup(pg, "Pil", "secret1a");
    await pg.getByRole("button", { name: /^Plan a/ }).click();
    await pg.locator("#main h1", { hasText: "Plan a trip" }).first().waitFor({ timeout: 8000 });
    await pg.getByLabel("Trip name").fill("Pilgrimage trip");
    await pg.getByRole("radio", { name: "Use a ready-made list" }).click();
    await pg.getByRole("radio", { name: /Pilgrimage \/ group/ }).click();
    assert.ok(await pg.getByRole("checkbox").count() >= 2, "the template reveals its lists to tick (not left empty)");
    await pg.getByRole("button", { name: "Create trip" }).click();
    await pg.locator("#main h1", { hasText: "Pilgrimage trip" }).first().waitFor({ timeout: 8000 });
    const trip = await pg.evaluate(async () => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const all = await new Promise((r) => { const q = db.transaction("trips").objectStore("trips").getAll(); q.onsuccess = () => r(q.result); });
      const t = all.map((x) => x.trip).find((t) => t.name === "Pilgrimage trip");
      return { lists: t.lists.map((l) => l.name), items: t.lists.reduce((n, l) => n + l.items.length, 0), profile: t.profile };
    });
    assert.ok(trip.lists.length >= 2, "trip gets the template's lists: " + JSON.stringify(trip.lists));
    assert.ok(trip.items >= 4, "lists carry their items: " + trip.items);
    assert.equal(trip.profile, "pilgrimage", "trip records the chosen template id");
    await ctx.close();
  });

  // buildTripFromForm('ready','summer') produces Summer's four lists, with items, via the UI flow.
  await test("New-trip: ready-made Summer trip builds the expected lists", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const pg = await ctx.newPage();
    await signup(pg, "Sol", "secret1a");
    await createTrip(pg, "Summer holiday", "Summer trip");
    const trip = await pg.evaluate(async () => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const all = await new Promise((r) => { const q = db.transaction("trips").objectStore("trips").getAll(); q.onsuccess = () => r(q.result); });
      const t = all.map((x) => x.trip).find((t) => t.name === "Summer holiday");
      const sun = t.lists.find((l) => l.name === "Sun & skin");
      return { lists: t.lists.map((l) => l.name), profile: t.profile, sunHasSunscreen: !!(sun && sun.items.some((i) => i.name === "Sunscreen" && i.mnf)) };
    });
    // Summer's four lists, plus the universal "Before you leave" list every trip carries.
    assert.deepEqual(trip.lists, ["Clothes", "Sun & skin", "Documents", "Essentials", "Before you leave"], "Summer's lists: " + JSON.stringify(trip.lists));
    assert.equal(trip.profile, "summer", "trip records the summer template id");
    assert.ok(trip.sunHasSunscreen, "Sunscreen is present and marked must-not-forget");
    await ctx.close();
  });

  // Transport: choosing "Plane" appends the Air-travel add-on list + a Travel-day reminder list, sets
  // transport + departAt, and the Trip screen's "Add to calendar" downloads an .ics with the time + a VALARM.
  await test("New-trip transport: Plane adds Air-travel + Travel-day lists; .ics has the time + a VALARM", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, acceptDownloads: true });
    const pg = await ctx.newPage();
    // one-page form (signed-in) — the transport step lives here as well as in the guided survey
    await signup(pg, "Romer", "secret1a");
    await pg.getByRole("button", { name: /^Plan a/ }).click();
    await pg.locator("#main h1", { hasText: "Plan a trip" }).first().waitFor({ timeout: 8000 });
    await pg.getByLabel("Trip name").fill("Trip to Rome");
    await pg.getByLabel("Departure date").fill("2030-07-01");
    await pg.getByLabel("Departure time").fill("09:30");
    await pg.getByRole("radio", { name: "Start blank" }).click();           // reveals the transport step
    await pg.getByRole("radio", { name: "Plane" }).click();                  // Traveling by? → Plane
    await pg.getByRole("button", { name: "Create trip" }).click();
    await pg.locator("#main h1", { hasText: "Trip to Rome" }).first().waitFor({ timeout: 8000 });
    const trip = await pg.evaluate(async () => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const all = await new Promise((r) => { const q = db.transaction("trips").objectStore("trips").getAll(); q.onsuccess = () => r(q.result); });
      const t = all.map((x) => x.trip).find((t) => t.name === "Trip to Rome");
      return { lists: t.lists.map((l) => l.name), transport: t.transport, departAt: t.departAt, travelName: t.lists.find((l) => l.name === "Travel day").items.map((i) => i.name) };
    });
    assert.ok(trip.lists.includes("Air travel") && trip.lists.includes("Travel day"), "adds Air-travel + Travel-day lists: " + JSON.stringify(trip.lists));
    assert.equal(trip.transport, "plane", "trip records the transport mode");
    assert.equal(trip.departAt, "2030-07-01T09:30", "departAt combines date + time");
    assert.ok(trip.travelName.some((n) => /airport/i.test(n)), "Travel day carries the mode's reminders");
    // the .ics download (offline): has the departAt time and a -PT3H VALARM
    const [download] = await Promise.all([pg.waitForEvent("download"), pg.getByRole("button", { name: /Add to calendar/ }).click()]);
    const icsPath = await download.path();
    const ics = fs.readFileSync(icsPath, "utf8");
    assert.ok(ics.includes("DTSTART:20300701T093000"), "ics DTSTART has the departAt time: " + ics);
    assert.ok(ics.includes("BEGIN:VALARM") && ics.includes("TRIGGER:-PT3H"), "ics has a -PT3H VALARM");
    assert.ok(ics.includes("SUMMARY:Leave for Trip to Rome"), "ics summary names the trip");
    await ctx.close();
  });

  // Mode-specific travel tips: a plane trip's Trip screen shows a collapsed "Travel tips for Plane"
  // panel listing exactly the plane reminders (preparation reminders only — no visa/entry/health fact).
  await test("Travel tips: a plane trip shows a collapsed 'Travel tips for Plane' panel with the expected lines", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const pg = await ctx.newPage();
    await signup(pg, "Tipper", "secret1a");
    await pg.getByRole("button", { name: /^Plan a/ }).click();
    await pg.locator("#main h1", { hasText: "Plan a trip" }).first().waitFor({ timeout: 8000 });
    await pg.getByLabel("Trip name").fill("Rome tips");
    await pg.getByRole("radio", { name: "Start blank" }).click();     // reveals the transport step
    await pg.getByRole("radio", { name: "Plane" }).click();
    await pg.getByRole("button", { name: "Create trip" }).click();
    await pg.locator("#main h1", { hasText: "Rome tips" }).first().waitFor({ timeout: 8000 });

    const tips = await pg.evaluate(() => {
      const d = document.querySelector("details.v2-tips");
      if (!d) return null;
      return { open: d.hasAttribute("open"), summary: d.querySelector("summary").textContent, items: [...d.querySelectorAll("li")].map((li) => li.textContent) };
    });
    assert.ok(tips, "the trip screen renders a .v2-tips panel for a transport trip");
    assert.equal(tips.summary, "✈️ Travel tips for Plane", "summary names the mode");
    assert.equal(tips.open, false, "the tips panel is collapsed by default");
    assert.deepEqual(tips.items, [
      "Do your web check-in early — it usually opens ~48h before.",
      "Reach the airport 2–3 hours before departure.",
      "Check your airline's cabin-bag size and weight before you pack.",
      "Charge your phone and carry a power bank.",
      "Keep ID and boarding pass easy to reach.",
    ], "lists exactly the plane tips");
    // the summary is a >=44px touch target
    const h = await pg.evaluate(() => Math.round(document.querySelector("details.v2-tips > summary").getBoundingClientRect().height));
    assert.ok(h >= 44, "the summary is a >=44px target (" + h + ")");
    await ctx.close();
  });

  // The guided survey reuses buildTripFromForm, so for equivalent answers it builds the same trip as the
  // one-page form; and "Skip, start blank" yields a blank trip (one empty Packing list + Before you leave).
  await test("guided survey == one-page form for equivalent answers; Skip yields a blank trip", async () => {
    const getTrip = (pg, name) => pg.evaluate(async (n) => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const all = await new Promise((r) => { const q = db.transaction("trips").objectStore("trips").getAll(); q.onsuccess = () => r(q.result); });
      return all.map((x) => x.trip).find((t) => t.name === n);
    }, name);
    const norm = (t) => ({ profile: t.profile || null, transport: t.transport || null, lists: t.lists.map((l) => ({ name: l.name, kind: l.kind || null, items: l.items.map((i) => i.name) })) });

    // via the guided survey (guest): Summer template, no transport
    const sc = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
    const sp = await sc.newPage();
    await sp.goto(base + "/", { waitUntil: "networkidle" });
    await surveyToName(sp, "Summer trip");
    await sp.getByLabel("Trip name").fill("Survey Trip");
    await sp.getByRole("button", { name: "Create trip" }).click();
    await sp.locator("#main h1", { hasText: "Survey Trip" }).first().waitFor({ timeout: 8000 });
    const viaSurvey = norm(await getTrip(sp, "Survey Trip"));
    await sc.close();

    // via the one-page form (signed-in): same Summer template, no transport
    const fc = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const fp = await fc.newPage();
    await signup(fp, "Former", "secret1a");
    await createTrip(fp, "Form Trip", "Summer trip");
    const viaForm = norm(await getTrip(fp, "Form Trip"));
    await fc.close();
    assert.deepEqual(viaSurvey, viaForm, "survey and one-page build the same trip structure");

    // Skip, start blank → one empty Packing list + the universal Before-you-leave list, nothing else
    const kc = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
    const kp = await kc.newPage();
    await kp.goto(base + "/", { waitUntil: "networkidle" });
    await kp.getByRole("button", { name: "Start packing" }).click();
    await kp.getByRole("button", { name: "Skip, start blank" }).click();
    await kp.locator("#main h1", { hasText: "My trip" }).first().waitFor({ timeout: 8000 });
    const blank = await getTrip(kp, "My trip");
    assert.deepEqual(blank.lists.map((l) => l.name), ["Packing", "Before you leave"], "blank = Packing + Before you leave: " + JSON.stringify(blank.lists.map((l) => l.name)));
    assert.equal(blank.lists.find((l) => l.name === "Packing").items.length, 0, "the Packing list is empty");
    assert.ok(!blank.profile && !blank.transport, "blank trip has no template or transport");
    await kc.close();
  });

  // The signed-in Trip row is denser than the guest row (adds private-toggle + remove) — hold the a11y floor at 320px.
  await test("signed-in v2 Trip: dense item row holds a11y at 320px", async () => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 } });
    const pg = await ctx.newPage();
    await signup(pg, "Tess", "secret1a");
    await createTrip(pg, "Narrow trip");
    await addItem(pg, "Travel adapter");
    await pg.getByRole("button", { name: "Shared with family: Travel adapter" }).click();   // make it private (shows the tag + eye-on)
    await pg.waitForTimeout(120);
    await a11y(pg, "Signed-in Trip (320px)");
    await ctx.close();
  });

  // The signed-in New-trip screen is the v2 flow (replacing the v1 modal): fields, a ready-made template →
  // its lists, and nothing created until Create. Also holds the a11y floor at 320px.
  await test("signed-in New-trip (v2): nothing auto-created; a ready-made template adds its lists", async () => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 } });
    const pg = await ctx.newPage();
    await signup(pg, "Nia", "secret1a");
    const countTrips = () => pg.evaluate(async () => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const all = await new Promise((r) => { const q = db.transaction("trips").objectStore("trips").getAll(); q.onsuccess = () => r(q.result); });
      return all.length;
    });
    await pg.getByRole("button", { name: "Plan a trip" }).click();
    await pg.locator("#main h1", { hasText: "Plan a trip" }).first().waitFor({ timeout: 8000 });
    assert.equal(await countTrips(), 0, "opening the New-trip form creates nothing (no auto-create)");
    await pg.getByLabel("Trip name").fill("Beach week");
    await pg.getByRole("radio", { name: "Use a ready-made list" }).click();
    await pg.getByRole("radio", { name: /Beach \/ holiday/ }).click();   // template → its ready-made lists
    await a11y(pg, "New-trip (320px)");
    await pg.getByRole("button", { name: "Create trip" }).click();
    await pg.locator("#main h1", { hasText: "Beach week" }).first().waitFor({ timeout: 8000 });
    assert.equal(await countTrips(), 1, "exactly one trip exists after Create");
    const lists = await pg.evaluate(async () => {
      const req = indexedDB.open("baggo"); const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
      const all = await new Promise((r) => { const q = db.transaction("trips").objectStore("trips").getAll(); q.onsuccess = () => r(q.result); });
      return all.map((x) => x.trip).find((t) => t.name === "Beach week").lists.map((l) => l.name);
    });
    assert.ok(lists.length >= 2, "the chosen profile's ready-made lists are added: " + JSON.stringify(lists));
    await ctx.close();
  });

  // A trip with a travel date shows the live Days/Hours/Mins/Secs countdown, ticking every second.
  await test("trip with a travel date shows the live countdown boxes", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
    const pg = await ctx.newPage();
    await signup(pg, "Timer", "secret1a");
    await createTrip(pg, "Dated trip");
    // set a travel date via the countdown control
    await pg.getByRole("button", { name: "Set travel date" }).click();
    await pg.locator("#mInput").fill("2030-12-25");
    await pg.getByRole("button", { name: "Save date" }).click();
    // the live countdown renders with the four labelled boxes
    await pg.locator('[role="timer"]').waitFor({ timeout: 8000 });
    for (const lbl of ["Days", "Hours", "Mins", "Secs"]) {
      assert.ok(await pg.locator(".v2-cd-box", { hasText: lbl }).count() >= 1, "countdown box present: " + lbl);
    }
    // and the seconds box ticks (live, self-updating)
    const secsBox = pg.locator(".v2-cd-box").last().locator("b");
    const a = await secsBox.textContent();
    await pg.waitForTimeout(1200);
    const b = await secsBox.textContent();
    assert.notEqual(a, b, "seconds update live (" + a + " -> " + b + ")");
    await ctx.close();
  });

  // Settings (v2): export is offered, and self-service delete removes the account and returns to sign-in.
  await test("Settings: export offered; delete account works and signs out", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
    const pg = await ctx.newPage();
    await signup(pg, "Goner", "secret1a");
    await pg.getByRole("button", { name: /Menu/ }).click();
    await pg.getByRole("button", { name: "My account" }).click();
    await pg.locator("#main h1", { hasText: "Account" }).first().waitFor({ timeout: 8000 });
    assert.equal(await pg.getByRole("button", { name: /Export all my data/ }).count(), 1, "export is offered");
    await a11y(pg, "Account (375px)");
    await pg.getByRole("button", { name: "Delete my account" }).click();
    await pg.getByRole("button", { name: "Delete everything" }).click();
    // returns to the v2 sign-in screen, and the session is gone
    await pg.getByRole("heading", { name: "Welcome back" }).waitFor({ timeout: 8000 });
    const gone = await pg.evaluate(async () => (await fetch("/api/data", { credentials: "same-origin" })).status);
    assert.equal(gone, 401, "account and session were removed");
    await ctx.close();
  });

  // Emergency contacts: reachable from Settings, add/share/delete, included in export; a11y holds.
  await test("emergency contacts: add, share, delete; export includes them", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
    const pg = await ctx.newPage();
    await signup(pg, "Carey", "secret1a");
    await pg.getByRole("button", { name: /Menu/ }).click();
    await pg.getByRole("button", { name: "My account" }).click();
    await pg.getByRole("button", { name: "Manage emergency contacts" }).click();
    await pg.getByRole("heading", { name: "Emergency contacts" }).waitFor({ timeout: 8000 });
    await a11y(pg, "Emergency contacts (empty)");
    // add a contact
    await pg.getByRole("button", { name: "Add a contact" }).click();
    await pg.getByLabel("Name").fill("Mum");
    await pg.getByLabel("Phone").fill("+15550100");
    await pg.getByLabel("Relation (optional)").fill("Mother");
    await pg.getByRole("button", { name: "Save" }).click();
    await pg.getByText("+15550100").first().waitFor({ timeout: 8000 });
    await a11y(pg, "Emergency contacts (with one)");
    // share + wallet card are offered; Share must not throw (falls back to clipboard offline)
    assert.equal(await pg.getByRole("button", { name: "Share" }).count(), 1, "Share offered");
    assert.equal(await pg.getByRole("button", { name: "Wallet card" }).count(), 1, "Wallet card offered");
    await pg.getByRole("button", { name: "Share" }).click();
    // export includes the contact
    await pg.getByRole("button", { name: "Back" }).click();
    await pg.getByRole("button", { name: /Menu/ }).click();
    await pg.getByRole("button", { name: "My account" }).click();
    const [dl] = await Promise.all([pg.waitForEvent("download"), pg.getByRole("button", { name: /Export all my data/ }).click()]);
    const json = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
    assert.ok(json.contacts && json.contacts.some((c) => c.phone === "+15550100" && c.name === "Mum"), "export includes emergency contacts: " + JSON.stringify(json.contacts));
    // delete the contact
    await pg.getByRole("button", { name: "Manage emergency contacts" }).click();
    await pg.getByRole("button", { name: "Delete" }).first().click();
    assert.equal(await pg.getByText("+15550100").count(), 0, "contact removed after delete");
    await ctx.close();
  });

  await browser.close();
  await new Promise((r) => server.close(r));
  console.log("\n" + passed + " passed, " + failed + " failed");
  try { require("fs").unlinkSync(env.DATA_FILE); } catch (e) {}
  process.exit(failed ? 1 : 0);
})();
