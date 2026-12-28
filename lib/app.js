const { createStore } = require("./store");
const S = require("./security");

const DAY = 86400000;
const DEFAULT_SESSION_DAYS = 14;
const COOKIE = "tc_session";
const MAX_DATA_BYTES = 900000;
const USER_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.\-]{1,23}$/u;

function normName(raw) {
  if (typeof raw !== "string") return null;
  const name = raw.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!USER_RE.test(name)) return null;
  return { key: name.toLowerCase(), name };
}
const { sanitizeData, sanitizeTrip, visible, summarize, diffEvents, existingIds } = require("./shared");

function createApp(env = process.env, injectedStore) {
  const store = injectedStore || createStore(env);
  const ADMIN_KEY = (normName(env.ADMIN_USERNAME || "admin") || { key: "admin" }).key;
  const ADMIN_NAME = (normName(env.ADMIN_USERNAME || "admin") || { name: "admin" }).name;
  const FAMILY_CODE = (env.FAMILY_CODE || "").trim();
  // Public signup is open by default; set SIGNUP_OPEN="false" to close it. No longer gated on FAMILY_CODE,
  // which now acts only as an optional join code for the admin's family.
  const SIGNUP_OPEN = env.SIGNUP_OPEN !== "false";
  const SESSION_DAYS = Math.max(1, Number(env.SESSION_DAYS || DEFAULT_SESSION_DAYS));
  // In production an explicit SESSION_SECRET is mandatory. Falling back to a token derived from the
  // storage credential is unsafe (it ties session-signing to a value that can rotate or leak separately),
  // so we refuse to run instead: the server logs loudly and every request returns 503 until it is set.
  const PROD = !!(env.VERCEL || env.NODE_ENV === "production");
  if (PROD && !env.SESSION_SECRET) console.error("FATAL: SESSION_SECRET is not set. Set it in the environment and redeploy — the server will not sign sessions until then.");
  const SECRET = env.SESSION_SECRET || (PROD ? null : S.crypto.createHmac("sha256", store.secretSeed || "none").update("session-v1").digest("hex"));
  const MAX_FAILS = Number(env.LOGIN_MAX_FAILS || 8);
  const IP_MAX_FAILS = Number(env.RATE_LIMIT_IP_MAX || 60);
  const WINDOW = Number(env.LOGIN_WINDOW_SECONDS || 900);
  // Google sign-in (optional): enabled only when both the client id and secret are present in the
  // environment. The token/auth URLs are overridable so tests can point at a local stub.
  const GOOGLE_CLIENT_ID = (env.GOOGLE_CLIENT_ID || "").trim();
  const GOOGLE_CLIENT_SECRET = (env.GOOGLE_CLIENT_SECRET || "").trim();
  const GOOGLE_ENABLED = !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);
  const GOOGLE_TOKEN_URL = env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
  const GOOGLE_AUTH_URL = env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth";
  const OAUTH_COOKIE = "tc_oauth";
  // Email password reset (optional): enabled only when a Resend API key is present. Emails are sent from
  // RESEND_FROM (an address on the verified arusa.app domain). The URL is overridable so tests can stub it.
  const RESEND_API_KEY = (env.RESEND_API_KEY || "").trim();
  const RESEND_FROM = env.RESEND_FROM || "Baggo <noreply@arusa.app>";
  const RESEND_URL = env.RESEND_URL || "https://api.resend.com/emails";
  const EMAIL_ENABLED = !!RESEND_API_KEY;
  let adminReady = null;

  /* ---------- helpers ---------- */
  function send(res, status, obj, headers) {
    const body = JSON.stringify(obj);
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (status === 413) res.setHeader("Connection", "close");
    if (headers) for (const k in headers) res.setHeader(k, headers[k]);
    res.end(body);
  }
  class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
  const fail = (s, m, e) => { throw new HttpError(s, m, e); };

  async function readJson(req) {
    let v;
    if (req.body !== undefined && req.body !== null) {
      if (Buffer.isBuffer(req.body)) v = JSON.parse(req.body.toString("utf8") || "{}");
      else if (typeof req.body === "string") v = JSON.parse(req.body || "{}");
      else v = req.body;
    } else {
      const chunks = []; let size = 0, tooBig = false;
      for await (const c of req) {
        size += c.length;
        if (size > 25000000) { req.destroy(); break; }       // never swallow unlimited data
        if (size > 1100000) tooBig = true; else chunks.push(c);
      }
      if (tooBig) fail(413, "Too much data.");
      const txt = Buffer.concat(chunks).toString("utf8");
      v = txt ? JSON.parse(txt) : {};
    }
    if (!v || typeof v !== "object" || Array.isArray(v)) fail(400, "Bad request.");
    return v;
  }
  function cookies(req) {
    const out = {};
    String(req.headers.cookie || "").split(";").forEach((p) => { const i = p.indexOf("="); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
    return out;
  }
  const isHttps = (req) => (req.headers["x-forwarded-proto"] || "").split(",")[0] === "https" || !!(req.socket && req.socket.encrypted);
  function sessionCookie(req, token, maxAge) {
    return COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + maxAge + (isHttps(req) ? "; Secure" : "");
  }
  function redirect(res, location, headers) {
    res.statusCode = 302;
    res.setHeader("Location", location);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (headers) for (const k in headers) res.setHeader(k, headers[k]);
    res.end();
  }
  // The origin to build the OAuth redirect URI from. Derived from the request host so it matches whichever
  // domain the user is on (baggo.arusa.app in production); APP_ORIGIN can pin it if ever needed.
  function appOrigin(req) {
    if (env.APP_ORIGIN) return String(env.APP_ORIGIN).replace(/\/+$/, "");
    const host = req.headers["x-forwarded-host"] || req.headers.host || "baggo.arusa.app";
    return (isHttps(req) ? "https" : "http") + "://" + host;
  }
  const googleRedirectUri = (req) => appOrigin(req) + "/api/auth/google/callback";
  function oauthCookie(req, token, maxAge) {
    return OAUTH_COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + maxAge + (isHttps(req) ? "; Secure" : "");
  }
  // X-Forwarded-For / -Proto / -Host are trusted here because on Vercel the platform sets them and strips
  // any client-supplied copy. Behind a different proxy (or none), a client can spoof these, which would let
  // it dodge the per-IP rate limit and fake https. If this is ever deployed off Vercel, put it behind a
  // proxy that overwrites these headers, or derive the IP from the real socket instead.
  function clientIp(req) {
    return String(req.headers["x-forwarded-for"] || (req.socket && req.socket.remoteAddress) || "?").split(",")[0].trim();
  }
  // CSRF defence: a state-changing request must prove it came from our own origin. We require an Origin
  // header matching our host (browsers always send it on cross-origin and same-origin writes); if a client
  // omits Origin we fall back to a same-host Referer. A request with neither is rejected — no silent pass.
  function sameOrigin(req) {
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const o = req.headers.origin;
    if (o) { try { return new URL(o).host === host; } catch (e) { return false; } }
    const ref = req.headers.referer;
    if (ref) { try { return new URL(ref).host === host; } catch (e) { return false; } }
    return false;
  }
  const pub = (u) => ({ username: u.name, key: u.key, role: u.role, mustChange: !!u.mustChange, hasEmail: !!u.email });
  const getUser = async (key) => { const v = await store.get("user:" + key); return v ? JSON.parse(v) : null; };

  async function ensureAdmin() {
    if (adminReady) return adminReady;
    adminReady = (async () => {
      const pw = env.ADMIN_PASSWORD;
      if (!pw) return;
      const fp = S.crypto.createHash("sha256").update(pw).digest("hex");
      const cur = await getUser(ADMIN_KEY);
      if (!cur) {
        const u = { key: ADMIN_KEY, name: ADMIN_NAME, hash: await S.hashPassword(pw), role: "admin", pwv: 1, mustChange: false, createdAt: Date.now(), bootFp: fp, circle: FAMILY_CODE ? circleOf(FAMILY_CODE) : null };
        if (await store.setnx("user:" + ADMIN_KEY, JSON.stringify(u))) { await store.sadd("users", ADMIN_KEY); if (FAMILY_CODE) await addToCircle(ADMIN_KEY, FAMILY_CODE); }
      } else if (!cur.circle && FAMILY_CODE) {
        cur.circle = circleOf(FAMILY_CODE); await store.set("user:" + ADMIN_KEY, JSON.stringify(cur)); await addToCircle(ADMIN_KEY, FAMILY_CODE);
      }
      if (cur && cur.bootFp !== fp) {
        // ADMIN_PASSWORD was changed in the environment: this is the recovery path if the admin forgets theirs
        cur.hash = await S.hashPassword(pw); cur.pwv = (cur.pwv || 1) + 1; cur.bootFp = fp; cur.role = "admin"; cur.mustChange = false;
        await store.set("user:" + ADMIN_KEY, JSON.stringify(cur));
      }
    })().catch((e) => { adminReady = null; throw e; });
    return adminReady;
  }

  async function auth(req) {
    const tok = cookies(req)[COOKIE];
    const p = S.verify(tok, SECRET);
    if (!p) return null;
    const u = await getUser(p.u);
    if (!u || u.pwv !== p.pv) return null;
    return u;
  }
  const issue = (req, res, u) => ({ "Set-Cookie": sessionCookie(req, S.sign({ u: u.key, pv: u.pwv, exp: Date.now() + SESSION_DAYS * DAY }, SECRET), SESSION_DAYS * 86400) });
  const need = async (req) => { const u = await auth(req); if (!u) fail(401, "Please log in."); return u; };
  const needAdmin = async (req) => { const u = await need(req); if (u.role !== "admin") fail(403, "Admin only."); return u; };

  function checkPassword(pw) {
    if (typeof pw !== "string" || pw.length < 8) fail(400, "Password must be at least 8 characters.");
    if (pw.length > 128) fail(400, "Password is too long.");
    if (S.weakPassword(pw)) fail(400, "That password is too common — please choose a less predictable one.");
  }

  async function tooManyFails(req, key) {
    const [a, b] = await Promise.all([store.count("fail:u:" + key), store.count("fail:ip:" + clientIp(req))]);
    return a >= MAX_FAILS || b >= IP_MAX_FAILS;
  }
  async function noteFail(req, key) {
    await Promise.all([key ? store.hit("fail:u:" + key, WINDOW) : null, store.hit("fail:ip:" + clientIp(req), WINDOW)]);
  }

  async function createUser(name, key, password, role, mustChange, circleCode, email) {
    const u = { key, name, hash: await S.hashPassword(password), role: role || "user", pwv: 1, mustChange: !!mustChange, createdAt: Date.now(), circle: circleCode ? circleOf(circleCode) : null, email: email || null };
    if (!(await store.setnx("user:" + key, JSON.stringify(u)))) return null;
    await store.sadd("users", key);
    if (circleCode) await addToCircle(key, circleCode);
    if (email) await store.set("rmail:" + email, key);
    return u;
  }

  const circleOf = (code) => S.crypto.createHash("sha256").update("circle:" + String(code).trim().toLowerCase()).digest("hex").slice(0, 24);
  async function addToCircle(key, code) {
    const id = circleOf(code);
    await store.sadd("circle:" + id, key);
    await store.setnx("circlename:" + id, String(code).trim());
    return id;
  }

  /* ---------- Recovery email + password reset ---------- */
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const normEmail = (e) => (typeof e === "string" && EMAIL_RE.test(e.trim()) ? e.trim().toLowerCase() : null);
  const rmailKey = (email) => "rmail:" + email;
  // Point a recovery email at an account key, clearing any previous owner's reverse pointer. One email maps
  // to at most one account; re-using an email moves it. Google sign-in emails are not indexed here.
  async function setRecoveryEmail(u, email) {
    if (u.email && u.email !== email) await store.del(rmailKey(u.email));
    u.email = email || null;
    if (email) await store.set(rmailKey(email), u.key);
    await store.set("user:" + u.key, JSON.stringify(u));
  }
  async function findByRecoveryEmail(email) {
    const key = await store.get(rmailKey(email));
    return key ? getUser(key) : null;
  }
  // Send a transactional email through Resend's HTTP API (no SDK/dependency — plain fetch). In production
  // the Vercel function reaches api.resend.com directly; tests point RESEND_URL at a local stub.
  async function sendEmail(to, subject, html, text) {
    const r = await fetch(RESEND_URL, {
      method: "POST",
      headers: { Authorization: "Bearer " + RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: RESEND_FROM, to: [to], subject, html, text }),
    });
    if (!r.ok) { let m = ""; try { m = JSON.stringify(await r.json()); } catch (e) {} throw new Error("Email send failed: " + r.status + " " + m); }
    return true;
  }
  function resetEmailHtml(name, link) {
    const safe = String(name || "there").replace(/[<>&]/g, "");
    return '<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;color:#171A1F">'
      + '<h2 style="color:#D83A4E">Reset your Baggo password</h2>'
      + '<p>Hi ' + safe + ',</p>'
      + '<p>We received a request to reset your Baggo password. Click the button below to choose a new one. This link expires in 1 hour and can be used once.</p>'
      + '<p style="margin:24px 0"><a href="' + link + '" style="background:#D83A4E;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:700">Set a new password</a></p>'
      + '<p style="color:#5B6370;font-size:13px">If you didn’t ask for this, you can ignore this email — your password stays the same. Link not working? Paste this into your browser:<br>' + link + '</p>'
      + '</div>';
  }

  /* ---------- Google sign-in ---------- */
  function decodeJwtPayload(jwt) {
    const parts = String(jwt || "").split(".");
    if (parts.length !== 3) return null;
    try { return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")); } catch (e) { return null; }
  }
  // Exchange the one-time code for tokens by calling Google's token endpoint directly, server-to-server
  // over TLS. Because the ID token arrives straight from Google on that trusted channel (never via the
  // browser), its RSA signature doesn't need separate local verification — we still check iss/aud/exp.
  // See docs/DECISIONS.md.
  async function exchangeGoogleCode(code, redirectUri) {
    const body = new URLSearchParams({
      code, client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri, grant_type: "authorization_code",
    });
    const r = await fetch(GOOGLE_TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: body.toString() });
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (!r.ok || !j.id_token) throw new Error("Google token exchange failed");
    const claims = decodeJwtPayload(j.id_token);
    const issOk = claims && (claims.iss === "accounts.google.com" || claims.iss === "https://accounts.google.com");
    if (!claims || !issOk || !(typeof claims.exp === "number" && claims.exp * 1000 > Date.now())) throw new Error("Invalid ID token");
    return claims;
  }
  // Map a verified Google identity to a Baggo account by the stable Google subject id. A returning user
  // always resolves to the same account; a first-time user gets a new password-less account whose display
  // name is derived from their Google name/email and made unique. The email is stored only to run and
  // secure the account — it is never exposed in any family, group, admin, share or feed response.
  async function upsertGoogleUser(claims) {
    const subKey = "googlesub:" + claims.sub;
    const mappedKey = await store.get(subKey);
    if (mappedKey) {
      const existing = await getUser(mappedKey);
      if (existing) { await store.set("seen:" + existing.key, String(Date.now())); return existing; }
    }
    const base = normName(claims.name) || normName(String(claims.email || "").split("@")[0]) || { key: "traveler", name: "Traveler" };
    let key = base.key, name = base.name, n = 1;
    while (await store.get("user:" + key)) {
      n += 1;
      if (n > 50) { key = ("traveler" + S.randomCode(6)).toLowerCase(); name = base.name; break; }
      const suffix = String(n);
      key = base.key.slice(0, 24 - suffix.length) + suffix;
      name = base.name + " " + suffix;
    }
    const u = { key, name, hash: null, google: true, googleSub: claims.sub, email: claims.email || null, role: "user", pwv: 1, mustChange: false, createdAt: Date.now(), circle: null };
    await store.set("user:" + key, JSON.stringify(u));
    await store.sadd("users", key);
    await store.set(subKey, key);
    await store.set("seen:" + key, String(Date.now()));
    return u;
  }
  const safeParse = (x) => { try { return JSON.parse(x); } catch (e) { return null; } };
  async function loadVisible(key) {
    const raw = await store.get("data:" + key);
    const rec = raw ? JSON.parse(raw) : null;
    return { rec, vis: rec ? visible(rec.data) : null };
  }
  async function memberSummary(k) {
    const [u, ld, seen] = await Promise.all([getUser(k), loadVisible(k), store.get("seen:" + k)]);
    if (!u) return null;
    return Object.assign({ username: u.name, key: k, role: u.role, lastSaved: ld.rec ? ld.rec.updatedAt : null, lastLogin: seen ? Number(seen) : null }, summarize(ld.vis));
  }
  async function familyView(u) {
    if (!u.circle) return { circle: null, unread: 0 };
    const keys = (await store.smembers("circle:" + u.circle)).slice(0, 100);
    const members = (await Promise.all(keys.map(memberSummary))).filter(Boolean).sort((a, b) => a.username.localeCompare(b.username));
    const feed = (await store.lrange("act:c:" + u.circle, 60)).map(safeParse).filter(Boolean);
    const seen = Number((await store.get("feedseen:" + u.key)) || 0);
    // The circle's plaintext join code, so a member can display and share it. (Private items/lists/trips
    // are filtered out of every member summary below; the code is the family's own shared invite code.)
    const code = (await store.get("circlename:" + u.circle)) || null;
    return { circle: { members: members.length }, code, members: members.map((m) => Object.assign({ you: m.key === u.key }, m)), feed, unread: feed.filter((e) => e.u !== u.key && e.t > seen).length };
  }

  // Activity feed: only what is public (private items never show up). Shared by /api/data and /api/trips.
  async function logActivity(u, prevData, newData) {
    try {
      const events = diffEvents(prevData ? visible(prevData) : null, visible(newData), existingIds(newData)).map((e) => JSON.stringify(Object.assign({ t: Date.now(), u: u.key, n: u.name }, e)));
      if (events.length) {
        await store.lpush("act:all", events, 500);
        if (u.circle) await store.lpush("act:c:" + u.circle, events, 300);
      }
    } catch (e) { console.error("activity log failed", e.message); }
  }

  const groupsApi = require("./groups")({ store, S, send, fail, readJson, need, needAdmin, getUser, loadVisible, clientIp, WINDOW });
  const tripsApi = require("./trips")({ store, send, fail, readJson, need, sanitizeTrip, logActivity });

  /* ---------- routes ---------- */
  async function route(req, res, path, method) {
    if (path === "/api/health" && method === "GET") return send(res, 200, { ok: true, storage: store.name, adminConfigured: !!env.ADMIN_PASSWORD, signupOpen: SIGNUP_OPEN });
    if (path === "/api/config" && method === "GET") return send(res, 200, { signupEnabled: SIGNUP_OPEN, googleEnabled: GOOGLE_ENABLED, emailEnabled: EMAIL_ENABLED });

    // Google sign-in: /api/auth/google starts the flow (redirect to Google with a signed CSRF state in a
    // short-lived cookie); the callback verifies the state, exchanges the code, and logs the person in.
    if (path === "/api/auth/google" && method === "GET") {
      if (!GOOGLE_ENABLED) fail(503, "Google sign-in isn't set up yet.");
      const state = S.randomCode(24);
      const stateTok = S.sign({ s: state, exp: Date.now() + 10 * 60000 }, SECRET);
      const params = new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID,
        redirect_uri: googleRedirectUri(req),
        response_type: "code",
        scope: "openid email profile",
        state,
        prompt: "select_account",
        access_type: "online",
      });
      return redirect(res, GOOGLE_AUTH_URL + "?" + params.toString(), { "Set-Cookie": oauthCookie(req, stateTok, 600) });
    }
    if (path === "/api/auth/google/callback" && method === "GET") {
      if (!GOOGLE_ENABLED) fail(503, "Google sign-in isn't set up yet.");
      const q = new URL(req.url, "http://x").searchParams;
      const clearOauth = oauthCookie(req, "", 0);
      if (q.get("error")) return redirect(res, "/?auth=google_cancelled", { "Set-Cookie": clearOauth });
      const code = q.get("code"), state = q.get("state");
      const sc = S.verify(cookies(req)[OAUTH_COOKIE], SECRET);
      if (!code || !state || !sc || sc.s !== state) return redirect(res, "/?auth=google_failed", { "Set-Cookie": clearOauth });
      let claims = null;
      try { claims = await exchangeGoogleCode(code, googleRedirectUri(req)); } catch (e) { claims = null; }
      if (!claims || claims.aud !== GOOGLE_CLIENT_ID || !claims.sub || claims.email_verified !== true) {
        return redirect(res, "/?auth=google_failed", { "Set-Cookie": clearOauth });
      }
      const u = await upsertGoogleUser(claims);
      const sess = issue(req, res, u)["Set-Cookie"];
      return redirect(res, "/?auth=google_ok", { "Set-Cookie": [clearOauth, sess] });
    }

    if (method !== "GET" && !sameOrigin(req)) fail(403, "Blocked: wrong origin.");
    await ensureAdmin();
    if (await groupsApi.route(req, res, path, method)) return;
    if (await tripsApi.route(req, res, path, method)) return;

    if (path === "/api/signup" && method === "POST") {
      const b = await readJson(req);
      if (!SIGNUP_OPEN) fail(403, "Sign-ups are closed. Ask the admin to create your account.");
      const n = normName(b.username);
      if (!n) fail(400, "Name must be 2–24 letters or numbers (spaces, . - _ are okay).");
      checkPassword(b.password);
      if (await tooManyFails(req, null)) fail(429, "Too many attempts. Try again in a few minutes.");
      // Code is optional. Blank → a solo account (no circle). A non-empty code must name an existing
      // family (the admin's FAMILY_CODE or one a user generated) — a wrong code never silently drops them.
      const code = typeof b.code === "string" ? b.code.trim() : "";
      if (code) {
        const known = await store.get("circlename:" + circleOf(code));
        if (!known) { await noteFail(req, null); fail(400, "That family code isn't right — leave it blank to sign up without one."); }
      }
      // Optional recovery email: lets the person reset their password later without an admin. A malformed
      // address is simply ignored (the account is still created) rather than blocking signup.
      const email = normEmail(b.email);
      const u = await createUser(n.name, n.key, b.password, "user", false, code || null, email);
      if (!u) fail(409, "That name is already taken. Try another or log in.");
      return send(res, 201, { user: pub(u) }, issue(req, res, u));
    }

    if (path === "/api/login" && method === "POST") {
      const b = await readJson(req);
      const n = normName(b.username);
      const pw = typeof b.password === "string" ? b.password.slice(0, 128) : "";
      const key = n ? n.key : "invalid";
      const tries = await store.hit("fail:u:" + key, WINDOW);
      if (tries > MAX_FAILS || (await store.count("fail:ip:" + clientIp(req))) >= IP_MAX_FAILS) fail(429, "Too many wrong tries. Please wait 15 minutes, or ask the admin to reset your password.");
      const u = n ? await getUser(n.key) : null;
      const ok = u ? await S.verifyPassword(pw, u.hash) : (await S.fakeVerify(pw), false);
      if (!ok) { await store.hit("fail:ip:" + clientIp(req), WINDOW); fail(401, "Wrong name or password."); }
      await store.del("fail:u:" + key);
      await store.set("seen:" + u.key, String(Date.now()));
      return send(res, 200, { user: pub(u) }, issue(req, res, u));
    }

    if (path === "/api/logout" && method === "POST") {
      return send(res, 200, { ok: true }, { "Set-Cookie": sessionCookie(req, "", 0) });
    }

    if (path === "/api/me" && method === "GET") {
      const u = await auth(req);
      return send(res, 200, { user: u ? pub(u) : null, signupEnabled: SIGNUP_OPEN, googleEnabled: GOOGLE_ENABLED, emailEnabled: EMAIL_ENABLED });
    }

    if (path === "/api/password" && method === "POST") {
      const u = await need(req);
      const b = await readJson(req);
      checkPassword(b.newPassword);
      const tries = await store.hit("fail:u:" + u.key, WINDOW);
      if (tries > MAX_FAILS) fail(429, "Too many attempts. Try again later.");
      if (!(await S.verifyPassword(String(b.current || "").slice(0, 128), u.hash))) fail(403, "Your current password is not right.");
      await store.del("fail:u:" + u.key);
      const fresh = await getUser(u.key);
      fresh.hash = await S.hashPassword(b.newPassword); fresh.pwv = (fresh.pwv || 1) + 1; fresh.mustChange = false;
      await store.set("user:" + u.key, JSON.stringify(fresh));
      return send(res, 200, { ok: true, user: pub(fresh) }, issue(req, res, fresh));
    }

    // "Sign out all devices": bump the password version so every existing session token (and any
    // outstanding reset link) stops verifying, then re-issue a fresh cookie for the device that asked —
    // so the person stays signed in here but is logged out everywhere else. No password change needed.
    if (path === "/api/account/signout-all" && method === "POST") {
      const u = await need(req);
      const fresh = await getUser(u.key);
      fresh.pwv = (fresh.pwv || 1) + 1;
      await store.set("user:" + u.key, JSON.stringify(fresh));
      return send(res, 200, { ok: true, user: pub(fresh) }, issue(req, res, fresh));
    }

    // Set or clear the recovery email on the signed-in account (used only for password reset).
    if (path === "/api/account/email" && method === "POST") {
      const u = await need(req);
      const b = await readJson(req);
      const email = (b.email === null || b.email === "") ? null : normEmail(b.email);
      if (b.email && !email) fail(400, "That doesn't look like an email address.");
      const fresh = await getUser(u.key);
      await setRecoveryEmail(fresh, email);
      return send(res, 200, { ok: true, user: pub(fresh), hasEmail: !!fresh.email });
    }

    // Forgot password: email a one-time, 1-hour reset link to the account's recovery email. Always returns
    // ok — it never reveals whether an account or email exists. A no-op when email sending isn't configured.
    if (path === "/api/password/forgot" && method === "POST") {
      const b = await readJson(req);
      // Dedicated throttle so reset requests never count toward the login-failure lockout.
      if ((await store.hit("forgot:ip:" + clientIp(req), WINDOW)) > 20) fail(429, "Too many reset requests. Try again in a few minutes.");
      if (EMAIL_ENABLED) {
        const who = typeof b.account === "string" ? b.account.trim() : "";
        const n = normName(who), asEmail = normEmail(who);
        let u = n ? await getUser(n.key) : null;
        if (!u && asEmail) u = await findByRecoveryEmail(asEmail);
        if (u && u.email && u.role !== "admin") {
          const token = S.sign({ u: u.key, pv: u.pwv, k: "reset", exp: Date.now() + 60 * 60000 }, SECRET);
          const link = appOrigin(req) + "/reset?token=" + encodeURIComponent(token);
          try { await sendEmail(u.email, "Reset your Baggo password", resetEmailHtml(u.name, link), "Reset your Baggo password: " + link); }
          catch (e) { console.error("reset email failed", e.message); }
        }
      }
      return send(res, 200, { ok: true });
    }

    // Complete a reset with the emailed token. The token carries the account's password version, so it stops
    // working the moment the password changes — i.e. it is single-use — and S.verify enforces the 1h expiry.
    if (path === "/api/password/reset" && method === "POST") {
      const b = await readJson(req);
      const p = S.verify(typeof b.token === "string" ? b.token : "", SECRET);
      if (!p || p.k !== "reset") fail(400, "This reset link is invalid or has expired. Please request a new one.");
      checkPassword(b.password);
      const u = await getUser(p.u);
      if (!u || u.pwv !== p.pv) fail(400, "This reset link has already been used or has expired. Please request a new one.");
      u.hash = await S.hashPassword(b.password); u.pwv = (u.pwv || 1) + 1; u.mustChange = false;
      await store.set("user:" + u.key, JSON.stringify(u));
      return send(res, 200, { ok: true, user: pub(u) }, issue(req, res, u));
    }

    // Self-service account deletion (required for a public launch). Removes the person's record, their
    // trips, feed-seen marker, circle membership and group membership — the same cleanup as admin delete
    // — then clears the session cookie. The config-based admin account can't be deleted here.
    if (path === "/api/account" && method === "DELETE") {
      const u = await need(req);
      if (u.role === "admin") fail(400, "The admin account can't be deleted here. Change ADMIN_PASSWORD in Vercel to retire it.");
      await Promise.all([
        store.del("user:" + u.key), store.del("data:" + u.key), store.del("seen:" + u.key),
        store.del("feedseen:" + u.key), store.del("fail:u:" + u.key), store.srem("users", u.key),
        u.email ? store.del("rmail:" + u.email) : null,
        u.circle ? store.srem("circle:" + u.circle, u.key) : null, groupsApi.removeUser(u.key),
      ]);
      return send(res, 200, { ok: true }, { "Set-Cookie": sessionCookie(req, "", 0) });
    }

    if (path === "/api/data" && method === "GET") {
      const u = await need(req);
      const raw = await store.get("data:" + u.key);
      const rec = raw ? JSON.parse(raw) : { rev: 0, data: null };
      const since = Number(new URL(req.url, "http://x").searchParams.get("rev"));
      if (Number.isFinite(since) && since === rec.rev && raw) return send(res, 200, { unchanged: true, rev: rec.rev });
      return send(res, 200, { rev: rec.rev, data: rec.data });
    }
    if (path === "/api/data" && method === "PUT") {
      const u = await need(req);
      const b = await readJson(req);
      const clean = sanitizeData(b.data);
      if (!clean) fail(400, "That data doesn't look right.");
      if (JSON.stringify(clean).length > MAX_DATA_BYTES) fail(413, "Too much data.");
      const raw = await store.get("data:" + u.key);
      const prevRec = raw ? JSON.parse(raw) : null;
      const prev = prevRec ? prevRec.rev : 0;
      const rec = { rev: prev + 1, updatedAt: Date.now(), data: clean };
      await store.set("data:" + u.key, JSON.stringify(rec));
      await logActivity(u, prevRec ? prevRec.data : null, clean);
      return send(res, 200, { ok: true, rev: rec.rev });
    }

    /* ----- family circle ----- */
    if (path === "/api/family" && method === "GET") { const u = await need(req); return send(res, 200, await familyView(u)); }
    if (path === "/api/family/unread" && method === "GET") {
      const u = await need(req);
      if (!u.circle) return send(res, 200, { unread: 0 });
      const feed = (await store.lrange("act:c:" + u.circle, 60)).map(safeParse).filter(Boolean);
      const seen = Number((await store.get("feedseen:" + u.key)) || 0);
      return send(res, 200, { unread: feed.filter((e) => e.u !== u.key && e.t > seen).length });
    }
    if (path === "/api/family/seen" && method === "POST") { const u = await need(req); await store.set("feedseen:" + u.key, String(Date.now())); return send(res, 200, { ok: true }); }
    if (path === "/api/family/create" && method === "POST") {
      const u = await need(req);
      // Generate a guaranteed-unique code: setnx on the circle name reserves it (fails if taken).
      let code = null;
      for (let i = 0; i < 6 && !code; i++) {
        const cand = S.randomCode(6);
        if (await store.setnx("circlename:" + circleOf(cand), cand)) code = cand;
      }
      if (!code) fail(500, "Couldn't make a family code just now — please try again.");
      const fresh = await getUser(u.key);
      if (fresh.circle && fresh.circle !== circleOf(code)) await store.srem("circle:" + fresh.circle, u.key);
      fresh.circle = circleOf(code);
      await store.set("user:" + u.key, JSON.stringify(fresh));
      await addToCircle(u.key, code);
      await store.set("feedseen:" + u.key, String(Date.now()));
      return send(res, 200, Object.assign(await familyView(fresh), { code }));
    }
    if (path === "/api/family/join" && method === "POST") {
      const u = await need(req);
      const b = await readJson(req);
      const code = typeof b.code === "string" ? b.code.trim() : "";
      if (code.length < 4 || code.length > 40) fail(400, "The family code must be 4–40 characters.");
      if ((await store.hit("fail:join:" + u.key, WINDOW)) > 20) fail(429, "Too many tries. Please wait a few minutes.");
      const fresh = await getUser(u.key);
      const id = circleOf(code);
      if (fresh.circle && fresh.circle !== id) await store.srem("circle:" + fresh.circle, u.key);
      fresh.circle = id;
      await store.set("user:" + u.key, JSON.stringify(fresh));
      await addToCircle(u.key, code);
      await store.set("feedseen:" + u.key, String(Date.now()));
      return send(res, 200, await familyView(fresh));
    }
    if (path === "/api/family/leave" && method === "POST") {
      const u = await need(req);
      const fresh = await getUser(u.key);
      if (fresh.circle) await store.srem("circle:" + fresh.circle, u.key);
      fresh.circle = null;
      await store.set("user:" + u.key, JSON.stringify(fresh));
      return send(res, 200, { circle: null, unread: 0 });
    }
    const fm = path.match(/^\/api\/family\/([^/]+)$/);
    if (fm && method === "GET") {
      const u = await need(req);
      const key = decodeURIComponent(fm[1]).toLowerCase();
      const target = await getUser(key);
      if (!target) fail(404, "No such person.");
      if (key !== u.key && (!u.circle || target.circle !== u.circle)) fail(403, "That person isn't in your family.");
      const ld = await loadVisible(key);
      return send(res, 200, { username: target.name, data: ld.vis ? { trips: ld.vis.trips } : null, updatedAt: ld.rec ? ld.rec.updatedAt : null, you: key === u.key });
    }

    /* ----- admin ----- */
    if (path === "/api/admin/users" && method === "GET") {
      await needAdmin(req);
      const keys = (await store.smembers("users")).slice(0, 300);
      const rows = await Promise.all(keys.map(async (k) => {
        const [u, ld, seen] = await Promise.all([getUser(k), loadVisible(k), store.get("seen:" + k)]);
        if (!u) return null;
        const sm = summarize(ld.vis);
        const circleName = u.circle ? await store.get("circlename:" + u.circle) : null;
        return { username: u.name, key: u.key, role: u.role, createdAt: u.createdAt, lastLogin: seen ? Number(seen) : null, lastSaved: ld.rec ? ld.rec.updatedAt : null, trips: sm.tripCount, items: sm.items, privateItems: ld.vis ? ld.vis.privateItems : 0, circle: circleName, mustChange: !!u.mustChange };
      }));
      return send(res, 200, { users: rows.filter(Boolean).sort((x, y) => x.createdAt - y.createdAt) });
    }
    if (path === "/api/admin/feed" && method === "GET") {
      await needAdmin(req);
      return send(res, 200, { events: (await store.lrange("act:all", 150)).map(safeParse).filter(Boolean) });
    }
    if (path === "/api/admin/overview" && method === "GET") {
      await needAdmin(req);
      const keys = (await store.smembers("users")).slice(0, 300);
      const rows = [];
      await Promise.all(keys.map(async (k) => {
        const [u, ld] = await Promise.all([getUser(k), loadVisible(k)]);
        if (!u || !ld.vis) return;
        summarize(ld.vis).trips.forEach((t) => rows.push({ username: u.name, key: k, trip: t.name, travelDate: t.travelDate, packedAt: t.packedAt, packed: t.packed, need: t.need }));
      }));
      rows.sort((x, y) => (x.travelDate || "9999").localeCompare(y.travelDate || "9999") || x.username.localeCompare(y.username));
      return send(res, 200, { trips: rows });
    }
    if (path === "/api/admin/users" && method === "POST") {
      await needAdmin(req);
      const b = await readJson(req);
      const n = normName(b.username);
      if (!n) fail(400, "Name must be 2–24 letters or numbers (spaces, . - _ are okay).");
      const password = b.password ? b.password : S.randomPassword();
      checkPassword(password);
      const u = await createUser(n.name, n.key, password, "user", true, FAMILY_CODE || null);
      if (!u) fail(409, "That name is already taken.");
      return send(res, 201, { user: pub(u), password });
    }
    const dm = path.match(/^\/api\/admin\/users\/([^/]+)\/data$/);
    if (dm && method === "GET") {
      await needAdmin(req);
      const key = decodeURIComponent(dm[1]).toLowerCase();
      const u = await getUser(key);
      if (!u) fail(404, "No such user.");
      const ld = await loadVisible(key);
      return send(res, 200, { username: u.name, data: ld.vis ? { trips: ld.vis.trips } : null, privateItems: ld.vis ? ld.vis.privateItems : 0, updatedAt: ld.rec ? ld.rec.updatedAt : null });
    }
    const m = path.match(/^\/api\/admin\/users\/([^/]+)(\/reset)?$/);
    if (m) {
      const admin = await needAdmin(req);
      const key = decodeURIComponent(m[1]).toLowerCase();
      if (m[2] && method === "POST") {
        const u = await getUser(key);
        if (!u) fail(404, "No such user.");
        if (u.role === "admin") fail(400, "Change the admin password from Account, or set ADMIN_PASSWORD in Vercel.");
        const b = await readJson(req).catch(() => ({}));
        const password = b.password ? b.password : S.randomPassword();
        checkPassword(password);
        u.hash = await S.hashPassword(password); u.pwv = (u.pwv || 1) + 1; u.mustChange = true;
        await store.set("user:" + key, JSON.stringify(u));
        await store.del("fail:u:" + key);
        return send(res, 200, { ok: true, password });
      }
      if (!m[2] && method === "DELETE") {
        const u = await getUser(key);
        if (!u) fail(404, "No such user.");
        if (u.role === "admin" || key === admin.key) fail(400, "The admin account can't be deleted.");
        await Promise.all([store.del("user:" + key), store.del("data:" + key), store.del("seen:" + key), store.del("feedseen:" + key), store.del("fail:u:" + key), store.srem("users", key), u.circle ? store.srem("circle:" + u.circle, key) : null, groupsApi.removeUser(key)]);
        return send(res, 200, { ok: true });
      }
    }

    fail(404, "Not found.");
  }

  return async function handler(req, res) {
    if (!SECRET) return send(res, 503, { error: "Server misconfigured: SESSION_SECRET is not set. Ask the admin to set it and redeploy." });
    try {
      const url = new URL(req.url, "http://x");
      await route(req, res, url.pathname.replace(/\/+$/, "") || "/", req.method);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      if (e instanceof SyntaxError) return send(res, 400, { error: "Bad request." });
      if (e && e.message === "NO_STORAGE") return send(res, 503, { error: "Database is not connected yet. In Vercel, connect an Upstash Redis store to this project and redeploy." });
      console.error(e);
      return send(res, 500, { error: "Something went wrong. Please try again." });
    }
  };
}

module.exports = { createApp, sanitizeData, normName };
