// API tests against the real server with the file store. Run: npm test
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const { createServer } = require("../server");

const DATA = path.join(__dirname, "..", ".data", "test-db.json");
try { fs.unlinkSync(DATA); } catch (e) {}
const env = { ADMIN_USERNAME: "admin", ADMIN_PASSWORD: "test-admin-pw", FAMILY_CODE: "family", DATA_FILE: DATA, SESSION_SECRET: "t", GOOGLE_CLIENT_ID: "test-google-client", GOOGLE_CLIENT_SECRET: "test-google-secret", RESEND_API_KEY: "test-resend-key" };

// Stub for Resend's email API: captures every email the server sends so tests can read the reset link/token.
const sentEmails = [];
const resendSrv = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => { body += c; }); req.on("end", () => {
    try { sentEmails.push(JSON.parse(body)); } catch (e) {}
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ id: "email_" + sentEmails.length }));
  });
});
function lastResetToken() {
  const e = sentEmails[sentEmails.length - 1]; if (!e) return null;
  const m = String(e.text || e.html || "").match(/reset\?token=([^"&\s<]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

// Stub for Google's token endpoint: maps the one-time `code` we sent to a crafted ID token. The payload
// is whatever the test registered for that code (plus iss/aud/exp), so we exercise the real callback
// without reaching Google. Signature is a placeholder — the server doesn't verify it (token came over TLS).
const googleClaimsByCode = {};
const tokenSrv = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => { body += c; }); req.on("end", () => {
    const code = new URLSearchParams(body).get("code") || "";
    const claims = googleClaimsByCode[code];
    if (!claims) { res.statusCode = 400; res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ error: "invalid_grant" })); }
    const now = Math.floor(Date.now() / 1000);
    const payload = Object.assign({ iss: "https://accounts.google.com", aud: env.GOOGLE_CLIENT_ID, iat: now, exp: now + 3600 }, claims);
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const idToken = b64({ alg: "RS256", typ: "JWT" }) + "." + b64(payload) + "." + "testsig";
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ id_token: idToken, access_token: "x", token_type: "Bearer", expires_in: 3600 }));
  });
});

let base, server, passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n      " + (e.stack || e).toString().split("\n").slice(0, 3).join("\n      ")); }
}
function client() {
  let cookie = "";
  return async function call(method, p, body, headers) {
    const r = await fetch(base + p, { method, headers: Object.assign({ "Content-Type": "application/json", Cookie: cookie, Origin: base }, headers || {}), body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body)) });
    const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    let j = null; try { j = await r.json(); } catch (e) {}
    return { status: r.status, body: j };
  };
}
const sampleTrip = (name) => ({ next: 10, curTrip: 1, curList: 2, trips: [{ id: 1, name: name || "Trip to Tokyo", created: 1, packedAt: null, travelDate: "2026-12-25", lists: [{ id: 2, name: "Clothing", emoji: "🧥", items: [{ id: 3, emoji: "🧥", name: "Jacket", state: "todo" }, { id: 4, emoji: "🧣", name: "Secret scarf", state: "todo", hidden: true }] }] }] });

// Helper cookie-jar fetch that does NOT follow redirects, for the Google OAuth flow (302s to Google and
// back). Returns status, Location, and all Set-Cookie headers.
function setCookies(r) { return r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get("set-cookie")].filter(Boolean); }
function pickCookie(list, name) { const c = (list || []).find((x) => x && x.indexOf(name + "=") === 0); return c ? c.split(";")[0] : ""; }
async function googleFlow(claims, opts) {
  opts = opts || {};
  const code = "code-" + Math.random().toString(36).slice(2);
  googleClaimsByCode[code] = claims;
  const start = await fetch(base + "/api/auth/google", { redirect: "manual", headers: { Origin: base } });
  const loc = start.headers.get("location") || "";
  const state = (() => { try { return new URL(loc).searchParams.get("state"); } catch (e) { return null; } })();
  const oauthCookie = pickCookie(setCookies(start), "tc_oauth");
  const useState = "state" in opts ? opts.state : state;
  const useCookie = "cookie" in opts ? opts.cookie : oauthCookie;
  const cb = await fetch(base + "/api/auth/google/callback?code=" + encodeURIComponent(code) + "&state=" + encodeURIComponent(useState || ""), { redirect: "manual", headers: { Cookie: useCookie } });
  return { startStatus: start.status, startLoc: loc, state, oauthCookie, cbStatus: cb.status, cbLoc: cb.headers.get("location") || "", session: pickCookie(setCookies(cb), "tc_session") };
}
async function meWith(sessionCookie) { const r = await fetch(base + "/api/me", { headers: { Cookie: sessionCookie } }); let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, body: j }; }

(async () => {
  await new Promise((r) => tokenSrv.listen(0, r));
  env.GOOGLE_TOKEN_URL = "http://127.0.0.1:" + tokenSrv.address().port + "/token";
  await new Promise((r) => resendSrv.listen(0, r));
  env.RESEND_URL = "http://127.0.0.1:" + resendSrv.address().port + "/emails";
  server = createServer(env); await new Promise((r) => server.listen(0, r)); base = "http://127.0.0.1:" + server.address().port;
  console.log("API tests on " + base);

  await test("health", async () => { const r = await client()("GET", "/api/health"); assert.equal(r.status, 200); assert.deepEqual(r.body, { ok: true, storage: "file", adminConfigured: true, signupOpen: true }); });
  const amina = client(), bilal = client(), admin = client(), stranger = client(), solo = client();
  await test("signup with no code creates a solo account", async () => {
    const r = await solo("POST", "/api/signup", { username: "Solo", password: "secret9a" });
    assert.equal(r.status, 201); assert.equal(r.body.user.username, "Solo");
    const fam = await solo("GET", "/api/family"); assert.equal(fam.status, 200); assert.equal(fam.body.circle, null);
  });
  await test("signup with a valid code joins that circle", async () => {
    const r = await amina("POST", "/api/signup", { username: "Amina", password: "secret1a", code: "FAMILY" });
    assert.equal(r.status, 201); assert.equal(r.body.user.username, "Amina");
    const fam = await amina("GET", "/api/family"); assert.notEqual(fam.body.circle, null); assert.equal(fam.body.code, "family");
  });
  await test("signup with a wrong code is refused", async () => { assert.equal((await client()("POST", "/api/signup", { username: "Nocode", password: "secret9a", code: "not-a-real-code" })).status, 400); });
  await test("duplicate name is rejected (case-insensitive)", async () => { assert.equal((await client()("POST", "/api/signup", { username: "amina", password: "secret1a", code: "family" })).status, 409); });
  await test("bad names and short passwords rejected", async () => { assert.equal((await client()("POST", "/api/signup", { username: "a", password: "secret1a", code: "family" })).status, 400); assert.equal((await client()("POST", "/api/signup", { username: "Okay", password: "123", code: "family" })).status, 400); });
  await test("me after signup", async () => { const r = await amina("GET", "/api/me"); assert.equal(r.body.user.username, "Amina"); });
  await test("login wrong password", async () => { assert.equal((await client()("POST", "/api/login", { username: "Amina", password: "nope00" })).status, 401); });
  await test("login right password", async () => { const r = await bilal("POST", "/api/signup", { username: "Bilal", password: "secret2a", code: "family" }); assert.equal(r.status, 201); const l = await client()("POST", "/api/login", { username: "bilal", password: "secret2a" }); assert.equal(l.status, 200); });
  await test("admin login from env password", async () => { const r = await admin("POST", "/api/login", { username: "admin", password: "test-admin-pw" }); assert.equal(r.status, 200); assert.equal(r.body.user.role, "admin"); });

  await test("config reports google enabled", async () => { const r = await client()("GET", "/api/config"); assert.equal(r.status, 200); assert.equal(r.body.googleEnabled, true); });
  await test("google start redirects to Google with a signed state cookie", async () => {
    const f = await googleFlow({ sub: "probe", email: "probe@example.com", email_verified: true, name: "Probe" });
    assert.equal(f.startStatus, 302);
    assert.ok(f.startLoc.indexOf("accounts.google.com") > -1, "redirects to Google");
    const u = new URL(f.startLoc);
    assert.equal(u.searchParams.get("client_id"), "test-google-client");
    assert.ok(/\/api\/auth\/google\/callback$/.test(u.searchParams.get("redirect_uri") || ""), "registers our callback uri");
    assert.ok(f.state && f.state.length >= 16, "carries a state");
    assert.ok(f.oauthCookie.indexOf("tc_oauth=") === 0, "sets the oauth state cookie");
  });
  await test("google callback creates a password-less account and signs in", async () => {
    const f = await googleFlow({ sub: "g-baseer", email: "baseer@example.com", email_verified: true, name: "Baseer" });
    assert.equal(f.cbStatus, 302);
    assert.equal(f.cbLoc, "/?auth=google_ok");
    assert.ok(f.session.indexOf("tc_session=") === 0, "issues a session cookie");
    const me = await meWith(f.session);
    assert.equal(me.body.user.username, "Baseer");
    assert.ok(!JSON.stringify(me.body).includes("baseer@example.com"), "email is never exposed in /api/me");
    // a Google account has no password, so a password login against its name fails
    assert.equal((await client()("POST", "/api/login", { username: "Baseer", password: "whatever" })).status, 401);
  });
  await test("returning google user maps to the same account", async () => {
    const a = await googleFlow({ sub: "g-repeat", email: "rep@example.com", email_verified: true, name: "Rep Visitor" });
    const first = (await meWith(a.session)).body.user;
    const b = await googleFlow({ sub: "g-repeat", email: "rep@example.com", email_verified: true, name: "Rep Visitor" });
    const second = (await meWith(b.session)).body.user;
    assert.equal(second.key, first.key); assert.equal(second.username, first.username);
  });
  await test("google callback with a mismatched state is refused", async () => {
    const f = await googleFlow({ sub: "g-x", email: "x@example.com", email_verified: true, name: "X" }, { state: "not-the-real-state" });
    assert.equal(f.cbLoc, "/?auth=google_failed"); assert.equal(f.session, "");
  });
  await test("google callback without the oauth cookie is refused", async () => {
    const f = await googleFlow({ sub: "g-y", email: "y@example.com", email_verified: true, name: "Y" }, { cookie: "" });
    assert.equal(f.cbLoc, "/?auth=google_failed"); assert.equal(f.session, "");
  });
  await test("google callback with an unverified email is refused", async () => {
    const f = await googleFlow({ sub: "g-z", email: "z@example.com", email_verified: false, name: "Z" });
    assert.equal(f.cbLoc, "/?auth=google_failed"); assert.equal(f.session, "");
  });

  await test("config reports email enabled", async () => { const r = await client()("GET", "/api/config"); assert.equal(r.body.emailEnabled, true); });
  await test("signup takes an optional recovery email and reset works end to end", async () => {
    const c = client();
    const su = await c("POST", "/api/signup", { username: "Resetter", password: "firstpass", email: "reset.me@example.com" });
    assert.equal(su.status, 201); assert.equal(su.body.user.hasEmail, true);
    const before = sentEmails.length;
    const fr = await client()("POST", "/api/password/forgot", { account: "Resetter" });
    assert.equal(fr.status, 200); assert.equal(fr.body.ok, true);
    assert.equal(sentEmails.length, before + 1, "a reset email was sent");
    assert.deepEqual(sentEmails[sentEmails.length - 1].to, ["reset.me@example.com"]);
    const token = lastResetToken(); assert.ok(token, "reset email carries a token");
    const rs = await client()("POST", "/api/password/reset", { token, password: "secondpass" });
    assert.equal(rs.status, 200); assert.equal(rs.body.user.username, "Resetter");
    assert.equal((await client()("POST", "/api/login", { username: "Resetter", password: "secondpass" })).status, 200);
    assert.equal((await client()("POST", "/api/login", { username: "Resetter", password: "firstpass" })).status, 401);
    assert.equal((await client()("POST", "/api/password/reset", { token, password: "thirdpass" })).status, 400, "token is single-use");
  });
  await test("forgot by recovery email address also works", async () => {
    await client()("POST", "/api/signup", { username: "Emailee", password: "pw123456", email: "emailee@example.com" });
    const before = sentEmails.length;
    const fr = await client()("POST", "/api/password/forgot", { account: "emailee@example.com" });
    assert.equal(fr.status, 200); assert.equal(sentEmails.length, before + 1);
    assert.deepEqual(sentEmails[sentEmails.length - 1].to, ["emailee@example.com"]);
  });
  await test("forgot for an unknown account sends nothing but returns ok", async () => {
    const before = sentEmails.length;
    const r = await client()("POST", "/api/password/forgot", { account: "ghost-user" });
    assert.equal(r.status, 200); assert.equal(r.body.ok, true);
    assert.equal(sentEmails.length, before, "no email for a non-existent account");
  });
  await test("forgot for an account with no recovery email sends nothing", async () => {
    await client()("POST", "/api/signup", { username: "NoEmail", password: "pw123456" });
    const before = sentEmails.length;
    await client()("POST", "/api/password/forgot", { account: "NoEmail" });
    assert.equal(sentEmails.length, before);
  });
  await test("email is never exposed — only a hasEmail flag", async () => {
    const c = client();
    await c("POST", "/api/signup", { username: "Hidden", password: "pw123456", email: "hidden@example.com" });
    const me = await c("GET", "/api/me");
    assert.equal(me.body.user.hasEmail, true);
    assert.ok(!JSON.stringify(me.body).includes("hidden@example.com"), "the address itself is not returned");
  });
  await test("reset with an invalid token is refused", async () => {
    assert.equal((await client()("POST", "/api/password/reset", { token: "not-a-real-token", password: "whatever1" })).status, 400);
  });
  await test("account email endpoint sets and clears the recovery email", async () => {
    const c = client();
    await c("POST", "/api/signup", { username: "Setter", password: "pw123456" });
    assert.equal((await c("GET", "/api/me")).body.user.hasEmail, false);
    assert.equal((await c("POST", "/api/account/email", { email: "setter@example.com" })).body.user.hasEmail, true);
    const before = sentEmails.length;
    await client()("POST", "/api/password/forgot", { account: "Setter" });
    assert.equal(sentEmails.length, before + 1, "reset works once an email is added");
    assert.equal((await c("POST", "/api/account/email", { email: "" })).body.user.hasEmail, false);
  });
  await test("recovery email must be a valid address", async () => {
    const c = client();
    await c("POST", "/api/signup", { username: "Valid8", password: "pw123456" });
    assert.equal((await c("POST", "/api/account/email", { email: "not-an-email" })).status, 400);
  });
  await test("forged / tampered cookie is rejected", async () => { const r = await (async () => { const c = client(); return c("GET", "/api/data", undefined, { Cookie: "tc_session=eyJ1IjoiYWRtaW4iLCJwdiI6MSwiZXhwIjo5OTk5OTk5OTk5OTk5fQ.bad" }); })(); assert.equal(r.status, 401); });
  await test("unauthenticated data is 401", async () => { assert.equal((await stranger("GET", "/api/data")).status, 401); });
  await test("cross-origin POST blocked", async () => { assert.equal((await amina("POST", "/api/logout", {}, { Origin: "https://evil.example" })).status, 403); });
  await test("save and reload data", async () => { const s = await amina("PUT", "/api/data", { data: sampleTrip() }); assert.equal(s.status, 200); assert.equal(s.body.rev, 1); const g = await amina("GET", "/api/data"); assert.equal(g.body.rev, 1); assert.equal(g.body.data.trips[0].lists[0].items.length, 2); assert.equal((await amina("GET", "/api/data?rev=1")).body.unchanged, true); });
  await test("junk data rejected", async () => { assert.equal((await amina("PUT", "/api/data", { data: { trips: "x" } })).status, 400); assert.equal((await amina("PUT", "/api/data", "{bad json")).status, 400); });
  await test("oversized data rejected", async () => { const d = sampleTrip(); d.trips[0].lists[0].items = Array.from({ length: 500 }, (_, i) => ({ id: 100 + i, emoji: "x", name: "y".repeat(80), state: "todo" })); d.trips = Array.from({ length: 30 }, (_, i) => Object.assign({}, d.trips[0], { id: i + 1 })); const r = await amina("PUT", "/api/data", { data: d }); assert.equal(r.status, 413); });
  await test("users are isolated", async () => { const r = await bilal("GET", "/api/data"); assert.equal(r.body.data, null); });
  await test("family view shows members, hides private items", async () => { const r = await bilal("GET", "/api/family"); assert.equal(r.status, 200); const names = r.body.members.map((m) => m.username).sort(); assert.deepEqual(names, ["Amina", "Bilal", "admin"]); const am = r.body.members.find((m) => m.username === "Amina"); assert.equal(am.items, 1); const txt = JSON.stringify(r.body); assert.ok(!txt.includes("Secret scarf")); });
  await test("member detail hides private items", async () => { const r = await bilal("GET", "/api/family/amina"); assert.equal(r.status, 200); assert.ok(!JSON.stringify(r.body).includes("Secret scarf")); assert.ok(JSON.stringify(r.body).includes("Jacket")); });
  await test("activity feed reports packing, never private items", async () => { const d = sampleTrip(); d.trips[0].lists[0].items[0].state = "packed"; d.trips[0].lists[0].items[1].state = "packed"; await amina("PUT", "/api/data", { data: d }); const r = await bilal("GET", "/api/family"); const txt = JSON.stringify(r.body.feed); assert.ok(txt.includes("Jacket")); assert.ok(!txt.includes("Secret scarf")); assert.ok(r.body.unread >= 1); await bilal("POST", "/api/family/seen", {}); assert.equal((await bilal("GET", "/api/family/unread")).body.unread, 0); });
  await test("someone outside the family can't see a member", async () => { const c = client(); await c("POST", "/api/signup", { username: "Outsider", password: "secret3a", code: "family" }); await c("POST", "/api/family/join", { code: "otherfam" }); assert.equal((await c("GET", "/api/family/amina")).status, 403); });
  await test("admin users list has counts, no private names", async () => { const r = await admin("GET", "/api/admin/users"); assert.equal(r.status, 200); const am = r.body.users.find((u) => u.username === "Amina"); assert.equal(am.privateItems, 1); assert.ok(!JSON.stringify(r.body).includes("Secret scarf")); });
  await test("admin overview and feed", async () => { const o = await admin("GET", "/api/admin/overview"); assert.ok(o.body.trips.some((t) => t.username === "Amina" && t.trip === "Trip to Tokyo")); const f = await admin("GET", "/api/admin/feed"); assert.ok(!JSON.stringify(f.body).includes("Secret scarf")); const d = await admin("GET", "/api/admin/users/amina/data"); assert.equal(d.body.privateItems, 1); assert.ok(!JSON.stringify(d.body).includes("Secret scarf")); });
  await test("non-admin cannot use admin routes", async () => { assert.equal((await amina("GET", "/api/admin/users")).status, 403); assert.equal((await amina("DELETE", "/api/admin/users/bilal")).status, 403); });
  let temp;
  await test("admin adds a member with a temporary password", async () => { const r = await admin("POST", "/api/admin/users", { username: "Dara" }); assert.equal(r.status, 201); temp = r.body.password; assert.ok(temp.length >= 6); assert.equal(r.body.user.mustChange, true); });
  await test("new member must change password, then is normal", async () => { const d = client(); const l = await d("POST", "/api/login", { username: "Dara", password: temp }); assert.equal(l.body.user.mustChange, true); assert.equal((await d("POST", "/api/password", { current: "wrong1", newPassword: "mine123a" })).status, 403); const ok = await d("POST", "/api/password", { current: temp, newPassword: "mine123a" }); assert.equal(ok.status, 200); assert.equal(ok.body.user.mustChange, false); assert.equal((await client()("POST", "/api/login", { username: "Dara", password: temp })).status, 401); });
  await test("changing password signs out other devices", async () => { const a2 = client(); await a2("POST", "/api/login", { username: "Amina", password: "secret1a" }); await amina("POST", "/api/password", { current: "secret1a", newPassword: "secret9a" }); assert.equal((await a2("GET", "/api/data")).status, 401); assert.equal((await amina("GET", "/api/data")).status, 200); });
  await test("lock-out after 8 wrong tries, admin reset unlocks", async () => { for (let i = 0; i < 8; i++) await client()("POST", "/api/login", { username: "Bilal", password: "wrong0" + i }); assert.equal((await client()("POST", "/api/login", { username: "Bilal", password: "secret2a" })).status, 429); const r = await admin("POST", "/api/admin/users/bilal/reset", { password: "fresh12a" }); assert.equal(r.status, 200); assert.equal((await client()("POST", "/api/login", { username: "Bilal", password: "fresh12a" })).status, 200); });
  await test("admin cannot delete self; can delete a member", async () => { assert.equal((await admin("DELETE", "/api/admin/users/admin")).status, 400); assert.equal((await admin("DELETE", "/api/admin/users/dara")).status, 200); assert.equal((await client()("POST", "/api/login", { username: "Dara", password: "mine123a" })).status, 401); });
  await test("sharing code: view only, private items hidden", async () => { const r = await amina("POST", "/api/share/1"); assert.equal(r.status, 200); const code = r.body.code; const v = await stranger("GET", "/api/shared/" + code); assert.equal(v.status, 200); assert.equal(v.body.ownerName, "Amina"); assert.ok(!JSON.stringify(v.body).includes("Secret scarf")); await amina("DELETE", "/api/share/1"); assert.equal((await stranger("GET", "/api/shared/" + code)).status, 404); });
  await test("admin reset signed Bilal out everywhere", async () => { assert.equal((await bilal("GET", "/api/data")).status, 401); assert.equal((await bilal("POST", "/api/login", { username: "Bilal", password: "fresh12a" })).status, 200); await bilal("POST", "/api/password", { current: "fresh12a", newPassword: "secret2a" }); });

  // --- Phase 2 hardening regression tests ---
  await test("sign out all devices: current session kept, others revoked", async () => {
    const other = client();
    assert.equal((await other("POST", "/api/login", { username: "Amina", password: "secret9a" })).status, 200);
    assert.equal((await other("GET", "/api/data")).status, 200);
    assert.equal((await amina("POST", "/api/account/signout-all", {})).status, 200);
    assert.equal((await other("GET", "/api/data")).status, 401, "the other device is signed out");
    assert.equal((await amina("GET", "/api/data")).status, 200, "the device that asked stays signed in");
  });
  await test("password policy: short and common passwords rejected, a strong one is accepted", async () => {
    const c = client();
    assert.equal((await c("POST", "/api/signup", { username: "Shorty", password: "short7" })).status, 400, "6 chars < min 8");
    assert.equal((await c("POST", "/api/signup", { username: "Commoner", password: "Password123" })).status, 400, "common password (case-insensitive)");
    assert.equal((await c("POST", "/api/signup", { username: "Strong", password: "paqu-river7" })).status, 201, "10+ chars, uncommon");
  });
  await test("CSRF: a write with neither Origin nor Referer is blocked", async () => {
    const lr = await fetch(base + "/api/login", { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ username: "Amina", password: "secret9a" }) });
    const cookie = (lr.headers.get("set-cookie") || "").split(";")[0];
    const noOrigin = await fetch(base + "/api/logout", { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie } });
    assert.equal(noOrigin.status, 403, "same cookie but no Origin/Referer is refused");
    const withOrigin = await fetch(base + "/api/logout", { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie, Origin: base } });
    assert.equal(withOrigin.status, 200, "same request with a matching Origin succeeds");
  });
  await test("production refuses to run without an explicit SESSION_SECRET (503)", async () => {
    const pf = DATA + ".prod";
    const s2 = createServer({ ADMIN_USERNAME: "admin", ADMIN_PASSWORD: "x", VERCEL: "1", ALLOW_FILE_STORE: "1", DATA_FILE: pf });
    await new Promise((r) => s2.listen(0, r));
    const r = await fetch("http://127.0.0.1:" + s2.address().port + "/api/health");
    await new Promise((r) => s2.close(r));
    try { fs.unlinkSync(pf); } catch (e) {}
    assert.equal(r.status, 503, "every request fails loudly until SESSION_SECRET is set");
  });
  await test("family isolation: cross-family and no-circle reads denied; same-family read is trips-only", async () => {
    const x = client(), y = client();
    await x("POST", "/api/signup", { username: "IsoX", password: "iso-pass8" });
    const code = (await x("POST", "/api/family/create", {})).body.code;
    await x("PUT", "/api/data", { data: sampleTrip("Iso trip") });
    await y("POST", "/api/signup", { username: "IsoY", password: "iso-pass8" });
    assert.equal((await y("GET", "/api/family/isox")).status, 403, "a user with no family is denied");
    await y("POST", "/api/family/create", {});
    assert.equal((await y("GET", "/api/family/isox")).status, 403, "a user in a different family is denied");
    assert.equal((await client()("GET", "/api/family/isox")).status, 401, "an anonymous caller is denied");
    await y("POST", "/api/family/join", { code });
    const ok = await y("GET", "/api/family/isox");
    assert.equal(ok.status, 200, "a same-family member is allowed");
    assert.ok(ok.body.data && Array.isArray(ok.body.data.trips), "the detail carries trips");
    assert.ok(!("contacts" in ok.body.data) && !("myTemplates" in ok.body.data), "no private collections are exposed");
    assert.ok(!JSON.stringify(ok.body).includes("Secret scarf"), "private items stay hidden across the family boundary");
  });
  await test("group checklist: create, join, pack together", async () => { const g = await amina("POST", "/api/groups", { name: "Packing crew" }); assert.equal(g.status, 201); const id = g.body.group.id, code = g.body.group.code; const j = await bilal("POST", "/api/groups/join", { code }); assert.equal(j.status, 200); assert.equal(j.body.members.length, 2); const op = await bilal("POST", "/api/groups/" + id + "/op", { op: "addItem", listId: g.body.lists[0].id, name: "Tent" }); assert.equal(op.status, 200); const item = op.body.lists[0].items[0]; const p = await amina("POST", "/api/groups/" + id + "/op", { op: "setState", itemId: item.id, state: "packed" }); assert.equal(p.body.lists[0].items[0].by, "Amina"); assert.equal((await stranger("GET", "/api/groups/" + id)).status, 401); const a = await admin("GET", "/api/admin/groups"); assert.equal(a.body.groups[0].members.length, 2); });
  await test("family/create returns a code, joins the creator, and familyView shows it", async () => {
    const c = client();
    assert.equal((await c("POST", "/api/signup", { username: "Fam1", password: "secret9a" })).status, 201);
    const r = await c("POST", "/api/family/create", {});
    assert.equal(r.status, 200);
    assert.ok(typeof r.body.code === "string" && r.body.code.length === 6, "a 6-char code: " + r.body.code);
    assert.notEqual(r.body.circle, null);
    const fam = await c("GET", "/api/family");
    assert.equal(fam.body.code, r.body.code, "familyView shows the same code");
    assert.ok(fam.body.members.some((m) => m.username === "Fam1" && m.you), "the creator is a member");
  });
  await test("two family creates return two different codes", async () => {
    const c1 = client(), c2 = client();
    await c1("POST", "/api/signup", { username: "FamA", password: "secret9a" });
    await c2("POST", "/api/signup", { username: "FamB", password: "secret9a" });
    const a = (await c1("POST", "/api/family/create", {})).body.code;
    const b = (await c2("POST", "/api/family/create", {})).body.code;
    assert.ok(a && b && a !== b, "distinct codes: " + a + " / " + b);
  });
  await test("a second user joins a generated family code and sees the creator", async () => {
    const c1 = client(), c2 = client();
    await c1("POST", "/api/signup", { username: "Hostie", password: "secret9a" });
    const code = (await c1("POST", "/api/family/create", {})).body.code;
    assert.equal((await c2("POST", "/api/signup", { username: "Guestie", password: "secret9a" })).status, 201);
    const j = await c2("POST", "/api/family/join", { code });
    assert.equal(j.status, 200);
    assert.deepEqual(j.body.members.map((m) => m.username).sort(), ["Guestie", "Hostie"]);
  });
  await test("per-trip: create, index, get, revision conflict, delete", async () => {
    const trip = { id: "pt1", name: "Weekend", created: 1, lists: [{ id: "l1", name: "Bag", emoji: "🎒", items: [{ id: "i1", name: "Socks", state: "todo", qty: 3, note: "wool" }] }] };
    let r = await amina("PUT", "/api/trips/pt1", { baseRev: 0, trip }); assert.equal(r.status, 200); assert.equal(r.body.rev, 1);
    r = await amina("GET", "/api/trips"); const row = r.body.trips.find((t) => t.id === "pt1"); assert.ok(row && row.rev === 1, "index lists the trip with its rev");
    r = await amina("GET", "/api/trips/pt1"); assert.equal(r.body.trip.id, "pt1"); assert.equal(r.body.trip.lists[0].items[0].qty, 3); assert.equal(r.body.trip.lists[0].items[0].note, "wool");
    r = await amina("PUT", "/api/trips/pt1", { baseRev: 0, trip: Object.assign({}, trip, { name: "Changed" }) }); assert.equal(r.status, 409); assert.equal(r.body.rev, 1); assert.equal(r.body.trip.name, "Weekend");
    r = await amina("PUT", "/api/trips/pt1", { baseRev: 1, trip: Object.assign({}, trip, { name: "Changed" }) }); assert.equal(r.status, 200); assert.equal(r.body.rev, 2);
    assert.equal((await amina("DELETE", "/api/trips/pt1", { baseRev: 1 })).status, 409);
    assert.equal((await amina("DELETE", "/api/trips/pt1", { baseRev: 2 })).status, 200);
    assert.equal((await amina("GET", "/api/trips/pt1")).status, 404);
  });
  await test("per-trip: private items never leak to family, admin or strangers", async () => {
    const trip = { id: "pt2", name: "Secret trip", created: 1, lists: [{ id: "l2", name: "Bag", emoji: "🎒", items: [{ id: "i2", name: "Shared socks", state: "todo" }, { id: "i3", name: "Hidden diary", state: "todo", hidden: true }] }] };
    assert.equal((await amina("PUT", "/api/trips/pt2", { baseRev: 0, trip })).status, 200);
    assert.ok(JSON.stringify((await amina("GET", "/api/trips/pt2")).body).includes("Hidden diary"), "owner sees their own private item");
    const fv = await bilal("GET", "/api/family/amina"); assert.ok(JSON.stringify(fv.body).includes("Shared socks")); assert.ok(!JSON.stringify(fv.body).includes("Hidden diary"), "family never sees a private item");
    assert.ok(!JSON.stringify((await admin("GET", "/api/admin/users/amina/data")).body).includes("Hidden diary"), "admin never sees a private item");
    assert.equal((await stranger("GET", "/api/trips/pt2")).status, 401);
    await amina("DELETE", "/api/trips/pt2", {});
  });
  await test("logout clears session", async () => { await bilal("POST", "/api/logout", {}); assert.equal((await bilal("GET", "/api/data")).status, 401); });
  await test("static files and PWA assets are served", async () => { for (const p of ["/", "/style.css", "/app.js", "/sw.js", "/manifest.webmanifest", "/icons/icon-192.png"]) { const r = await fetch(base + p); assert.equal(r.status, 200, p); } assert.equal((await fetch(base + "/../package.json")).status, 404); });
  await test("self-service delete removes the account + data; admin can't self-delete", async () => {
    const c = client();
    assert.equal((await c("POST", "/api/signup", { username: "Deleteme", password: "secret5a", code: "family" })).status, 201);
    const delData = sampleTrip("Delete trip"); delData.contacts = [{ id: "dc1", name: "ICE", phone: "+15559999", relation: "Partner" }];
    assert.equal((await c("PUT", "/api/data", { data: delData })).status, 200);
    assert.ok(JSON.stringify((await c("GET", "/api/data")).body).includes("+15559999"), "emergency contact saved before delete");
    assert.equal((await c("DELETE", "/api/account")).status, 200);
    // account + data (trips AND emergency contacts) are gone: the cleared session can't read data
    assert.equal((await c("GET", "/api/data")).status, 401);
    assert.equal((await client()("POST", "/api/login", { username: "deleteme", password: "secret5a" })).status, 401);
    // the config-based admin account can't be self-deleted here
    assert.equal((await admin("DELETE", "/api/account")).status, 400);
  });

  await test("emergency contacts are private: never visible to a family member or admin", async () => {
    const owner = client(), mate = client();
    assert.equal((await owner("POST", "/api/signup", { username: "Carer", password: "secret9a", code: "family" })).status, 201);
    assert.equal((await mate("POST", "/api/signup", { username: "Matey", password: "secret9a", code: "family" })).status, 201);
    const data = sampleTrip("Carer trip");
    data.contacts = [{ id: "ec1", name: "Mum", phone: "+15550100", relation: "Mother" }];
    assert.equal((await owner("PUT", "/api/data", { data })).status, 200);
    // the owner keeps their contacts (round-trips through sanitize)
    const own = await owner("GET", "/api/data");
    assert.ok(own.body.data.contacts && own.body.data.contacts[0].phone === "+15550100", "owner keeps their contacts");
    // a family member's view of the owner never includes them
    const fam = await mate("GET", "/api/family/carer");
    assert.equal(fam.status, 200);
    assert.ok(!JSON.stringify(fam.body).includes("+15550100") && !JSON.stringify(fam.body).includes("Mum"), "family cannot see emergency contacts");
    // and the family listing / feed don't either
    assert.ok(!JSON.stringify((await mate("GET", "/api/family")).body).includes("+15550100"), "family feed/list has no contacts");
    // nor does the admin's view
    assert.ok(!JSON.stringify((await admin("GET", "/api/admin/users/carer/data")).body).includes("+15550100"), "admin cannot see emergency contacts");
  });

  await test("saved templates round-trip through the data endpoint and never reach family or admin", async () => {
    const owner = client();
    assert.equal((await owner("POST", "/api/signup", { username: "Tmpler", password: "secret9a", code: "family" })).status, 201);
    const data = sampleTrip("Tmpler trip");
    data.myTemplates = [{ id: "my-abc", label: "Ski kit", emoji: "⭐", lists: [["Slopes", "⛷️", "packing", [["🧤", "Gloves", 2, true], ["🥽", "Goggles", null, null]]]] }];
    assert.equal((await owner("PUT", "/api/data", { data })).status, 200);
    // the owner's own templates survive the sanitize round-trip, with structure intact
    const own = await owner("GET", "/api/data");
    assert.ok(own.body.data.myTemplates && own.body.data.myTemplates.length === 1, "owner keeps their templates");
    const tpl = own.body.data.myTemplates[0];
    assert.equal(tpl.label, "Ski kit"); assert.equal(tpl.lists[0][0], "Slopes"); assert.equal(tpl.lists[0][3][0][1], "Gloves"); assert.equal(tpl.lists[0][3][0][2], 2); assert.equal(tpl.lists[0][3][0][3], true);
    // they are private: a family member and the admin never see them
    assert.ok(!JSON.stringify((await bilal("GET", "/api/family/tmpler")).body).includes("Ski kit"), "family cannot see saved templates");
    assert.ok(!JSON.stringify((await bilal("GET", "/api/family")).body).includes("Ski kit"), "family listing has no templates");
    assert.ok(!JSON.stringify((await admin("GET", "/api/admin/users/tmpler/data")).body).includes("Ski kit"), "admin cannot see saved templates");
  });

  await test("vendored QR generator produces the verified scannable matrices", async () => {
    // qr.js is a browser IIFE; run it under a minimal window/document shim and snapshot its output.
    // The golden hashes were generated from output confirmed scannable by an external decoder (jsQR);
    // locking them guards against regressions in encoding, masking or format-info placement.
    const crypto = require("crypto");
    const src = fs.readFileSync(path.join(__dirname, "..", "public", "vendor", "qr.js"), "utf8");
    const win = {}; new Function("window", "document", src)(win, { createElement: () => ({ getContext: () => ({}), setAttribute() {} }) });
    assert.ok(win.BaggoQR && typeof win.BaggoQR.matrix === "function", "BaggoQR.matrix is exposed");
    const golden = {
      "family": { v: 1, mask: 3, size: 21, sha: "dfc50af8425ad7d7" },
      "https://baggo.app/?family=family": { v: 2, mask: 2, size: 25, sha: "d87035557549cb42" },
      "https://baggo.example.com/?family=SUMMER2026": { v: 3, mask: 2, size: 29, sha: "8f280ee0adacb856" },
    };
    for (const text of Object.keys(golden)) {
      const q = win.BaggoQR.matrix(text), g = golden[text];
      assert.equal(q.version, g.v); assert.equal(q.mask, g.mask); assert.equal(q.size, g.size);
      // finder patterns present at the three corners (basic structural sanity)
      [[0, 0], [0, g.size - 7], [g.size - 7, 0]].forEach(([r0, c0]) => { assert.equal(q.modules[r0][c0], 1); assert.equal(q.modules[r0 + 1][c0 + 1], 0); assert.equal(q.modules[r0 + 3][c0 + 3], 1); });
      const sha = crypto.createHash("sha256").update(q.modules.map((row) => row.join("")).join("")).digest("hex").slice(0, 16);
      assert.equal(sha, g.sha, "QR matrix for " + JSON.stringify(text) + " matches the scannable golden");
    }
  });

  await test("data survives a server restart", async () => { await new Promise((r) => server.close(r)); await new Promise((r) => setTimeout(r, 150)); server = createServer(env); await new Promise((r) => server.listen(0, r)); base = "http://127.0.0.1:" + server.address().port; const c = client(); assert.equal((await c("POST", "/api/login", { username: "Amina", password: "secret9a" })).status, 200); const d = await c("GET", "/api/data"); assert.equal(d.body.data.trips[0].name, "Trip to Tokyo"); });

  server.close();
  tokenSrv.close();
  resendSrv.close();
  console.log("\n" + passed + " passed, " + failed + " failed");
  try { fs.unlinkSync(DATA); } catch (e) {}
  process.exit(failed ? 1 : 0);
})();
