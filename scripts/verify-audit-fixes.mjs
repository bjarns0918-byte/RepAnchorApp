// Focused verification for the audit fixes. Starts the app against a throwaway
// data directory and exercises each repaired behavior over HTTP.
import { spawn } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { hashPassword, hashConfirmationCode, hashResetToken } from "../lib/auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const PORT = 34567;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "repanchor-audit-"));

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

function parseCookies(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const jar = {};
  for (const line of raw) {
    const [pair] = line.split(";");
    const idx = pair.indexOf("=");
    jar[pair.slice(0, idx)] = pair.slice(idx + 1);
  }
  return jar;
}

function cookieHeader(jar) {
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
}

async function req(pathname, { method = "GET", body, cookies, headers, rawBody } = {}) {
  const res = await fetch(BASE + pathname, {
    method,
    redirect: "manual",
    headers: {
      ...(body !== undefined || rawBody !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(cookies ? { Cookie: cookieHeader(cookies) } : {}),
      "X-Forwarded-For": headers?.["X-Forwarded-For"] || "203.0.113.10",
      ...headers
    },
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined
  });
  const set = parseCookies(res);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { res, status: res.status, json, text, cookies: { ...(cookies || {}), ...set }, set };
}

function writeDb(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "db.json"), JSON.stringify(data, null, 2));
}

function readDb() {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, "db.json"), "utf-8"));
}

const ownerPass = "owner-pass-1";
const staffPass = "staff-pass-1";
const adminPass = "admin-pass-1";
const staffId = "staff-member-1";
const ownerId = "biz-owner-1";
const adminId = "biz-admin-1";

const seed = {
  businesses: {
    [adminId]: {
      id: adminId,
      email: "admin@example.com",
      passwordHash: hashPassword(adminPass),
      businessName: "Admin Test Account",
      isAdmin: true,
      subscriptionStatus: "active",
      sessionVersion: 0,
      reviews: {},
      ratingHistory: [],
      themeHistory: [],
      teamMembers: [{
        id: "admin-staff-1",
        email: "admin-staff@example.com",
        passwordHash: hashPassword(staffPass),
        invitedAt: new Date().toISOString(),
        sessionVersion: 0
      }]
    },
    [ownerId]: {
      id: ownerId,
      email: "owner@example.com",
      passwordHash: hashPassword(ownerPass),
      businessName: "Owner Cafe",
      isAdmin: false,
      subscriptionStatus: "active",
      sessionVersion: 0,
      stripeCustomerId: "cus_test",
      stripeSubscriptionId: "sub_test",
      reviews: {
        "real-1": {
          reviewId: "real-1",
          reviewer: "<img src=x onerror=alert(1)>",
          comment: "=HYPERLINK(\"http://evil\")",
          starRating: "FIVE",
          createTime: new Date().toISOString(),
          status: "posted",
          postedReply: "Thanks",
          isDemo: false
        },
        "demo-1": {
          reviewId: "demo-1",
          reviewer: "Preview Guest",
          comment: "Sample review",
          starRating: "TWO",
          createTime: new Date().toISOString(),
          status: "pending_approval",
          draftReplies: ["Sorry about that"],
          isDemo: true
        }
      },
      ratingHistory: [
        { label: "Dec 2026", avgRating: 4.8, reviewCount: 12, date: new Date().toISOString() },
        { label: "Preview 1", avgRating: 3.1, reviewCount: 8, date: new Date().toISOString(), isDemo: true }
      ],
      themeHistory: [
        { label: "Dec 2026", themes: [{ theme: "coffee", sentiment: "positive", mentions: 3 }], date: new Date().toISOString() },
        { label: "Preview 1", themes: [{ theme: "<script>alert(1)</script>", sentiment: "negative", mentions: 2 }], date: new Date().toISOString(), isDemo: true }
      ],
      teamMembers: [{
        id: staffId,
        email: "staff@example.com",
        passwordHash: hashPassword(staffPass),
        invitedAt: new Date().toISOString(),
        sessionVersion: 0
      }],
      cancelCodeHash: hashConfirmationCode("123456"),
      cancelCodeExpiry: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      cancelCodeAttempts: 0,
      competitorPlaceIds: []
    }
  }
};

writeDb(seed);

const child = spawn(process.execPath, ["server.js"], {
  cwd: ROOT,
  env: {
    ...process.env,
    PORT: String(PORT),
    DATA_DIR,
    SESSION_SECRET: "test-session-secret-value-for-audit",
    DASHBOARD_USERNAME: "admin@example.com",
    DASHBOARD_PASSWORD: adminPass,
    WAITLIST_MODE: "off",
    BASE_URL: BASE,
    GOOGLE_CLIENT_ID: "test-client",
    GOOGLE_REDIRECT_URI: `${BASE}/auth/google/callback`
  },
  stdio: ["ignore", "pipe", "pipe"]
});

let serverLog = "";
child.stdout.on("data", (d) => { serverLog += d.toString(); });
child.stderr.on("data", (d) => { serverLog += d.toString(); });

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(BASE + "/api/public/config");
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Server did not start:\n" + serverLog);
}

try {
  await waitForServer();

  // --- Headers / JSON errors ---
  const home = await req("/");
  check("x-powered-by disabled", !home.res.headers.get("x-powered-by"));
  check("nosniff header", home.res.headers.get("x-content-type-options") === "nosniff");
  check("frame deny on dashboard shell", home.res.headers.get("x-frame-options") === "DENY");
  check("CSP frame-ancestors none", /frame-ancestors 'none'/.test(home.res.headers.get("content-security-policy") || ""));
  const badge = await req("/badge-widget.html");
  check("badge widget can be framed", !badge.res.headers.get("x-frame-options") && /frame-ancestors \*/.test(badge.res.headers.get("content-security-policy") || ""));

  const badJson = await req("/api/login", { method: "POST", rawBody: "{not json" });
  check("malformed JSON returns 400", badJson.status === 400, `status ${badJson.status}`);
  const huge = await req("/api/login", { method: "POST", rawBody: JSON.stringify({ email: "a".repeat(200000), password: "x" }) });
  check("oversized JSON returns 413", huge.status === 413, `status ${huge.status}`);
  const nullBody = await req("/api/login", { method: "POST", rawBody: "null" });
  check("null JSON body is not 500", nullBody.status !== 500, `status ${nullBody.status}`);

  const demoLink = await req("/r/demo");
  check("/r/demo redirects to /demo", demoLink.status === 302 && (demoLink.res.headers.get("location") || "").endsWith("/demo"));

  // --- Admin staff isolation ---
  const adminStaffLogin = await req("/api/login", { method: "POST", body: { email: "admin-staff@example.com", password: staffPass }, headers: { "X-Forwarded-For": "203.0.113.11" } });
  check("admin staff can log in", adminStaffLogin.json?.ok === true);
  const adminStaffMe = await req("/api/me", { cookies: adminStaffLogin.cookies });
  check("admin staff isStaff true", adminStaffMe.json?.isStaff === true);
  check("admin staff isAdmin false", adminStaffMe.json?.isAdmin === false);
  const adminStaffBiz = await req("/api/admin/businesses", { cookies: adminStaffLogin.cookies });
  check("admin staff blocked from /api/admin/businesses", adminStaffBiz.status === 403);
  const adminStaffWaitlist = await req("/api/admin/waitlist", { cookies: adminStaffLogin.cookies });
  check("admin staff blocked from /api/admin/waitlist", adminStaffWaitlist.status === 403);

  const adminLogin = await req("/api/login", { method: "POST", body: { email: "admin@example.com", password: adminPass }, headers: { "X-Forwarded-For": "203.0.113.12" } });
  const adminInvite = await req("/api/team/invite", { method: "POST", cookies: adminLogin.cookies, body: { email: "new-admin-staff@example.com", password: "password1" } });
  check("admin cannot invite team members", adminInvite.status === 400);

  // --- Owner + staff sessions ---
  const ownerLogin = await req("/api/login", { method: "POST", body: { email: "owner@example.com", password: ownerPass }, headers: { "X-Forwarded-For": "203.0.113.13" } });
  check("owner login works", ownerLogin.json?.ok === true);
  const firstSid = ownerLogin.cookies["connect.sid"];
  const ownerLogin2 = await req("/api/login", { method: "POST", body: { email: "owner@example.com", password: ownerPass }, cookies: ownerLogin.cookies, headers: { "X-Forwarded-For": "203.0.113.13" } });
  check("login regenerates session id", !!ownerLogin2.cookies["connect.sid"] && ownerLogin2.cookies["connect.sid"] !== firstSid);

  const staffLogin = await req("/api/login", { method: "POST", body: { email: "staff@example.com", password: staffPass }, headers: { "X-Forwarded-For": "203.0.113.14" } });
  const staffMe = await req("/api/me", { cookies: staffLogin.cookies });
  check("staff login reports isStaff", staffMe.json?.isStaff === true && staffMe.json?.isAdmin === false);

  const staffReviews = await req("/api/reviews", { cookies: staffLogin.cookies });
  check("staff can load reviews before removal", staffReviews.status === 200);

  const remove = await req("/api/team/remove", { method: "POST", cookies: ownerLogin2.cookies, body: { teamMemberId: staffId } });
  check("owner can remove staff", remove.json?.ok === true);
  const staffAfter = await req("/api/me", { cookies: staffLogin.cookies });
  check("removed staff session is 401", staffAfter.status === 401);

  // Re-add staff for later password-reset coverage
  const reinvite = await req("/api/team/invite", { method: "POST", cookies: ownerLogin2.cookies, body: { email: "staff@example.com", password: staffPass } });
  check("owner can invite staff", reinvite.json?.ok === true);

  // --- Demo isolation ---
  const overwriteReal = await req("/api/demo-post-reply", { method: "POST", cookies: ownerLogin2.cookies, body: { reviewId: "real-1", replyText: "hacked" } });
  check("demo-post-reply rejects real reviews", overwriteReal.status === 400);
  const overwriteMissing = await req("/api/demo-post-reply", { method: "POST", cookies: ownerLogin2.cookies, body: { reviewId: "no-such", replyText: "hacked" } });
  check("demo-post-reply rejects unknown ids", overwriteMissing.status === 400);
  const demoReply = await req("/api/demo-post-reply", { method: "POST", cookies: ownerLogin2.cookies, body: { reviewId: "demo-1", replyText: "Thanks for the preview" } });
  check("demo-post-reply updates demo reviews", demoReply.json?.ok === true);
  const afterDemoReply = readDb().businesses[ownerId];
  check("real review unchanged after demo reply", afterDemoReply.reviews["real-1"].postedReply === "Thanks" && afterDemoReply.reviews["real-1"].isDemo === false);

  const cleared = await req("/api/demo-clear", { method: "POST", cookies: ownerLogin2.cookies });
  check("demo-clear succeeds", cleared.json?.ok === true);
  const afterClear = readDb().businesses[ownerId];
  check("demo-clear keeps real reviews", !!afterClear.reviews["real-1"] && !afterClear.reviews["demo-1"]);
  check("demo-clear keeps real rating history", (afterClear.ratingHistory || []).some((h) => h.label === "Dec 2026" && !h.isDemo));
  check("demo-clear removes preview rating history", !(afterClear.ratingHistory || []).some((h) => h.isDemo));
  check("demo-clear keeps real theme history", (afterClear.themeHistory || []).some((h) => h.label === "Dec 2026" && !h.isDemo));

  // --- Password change invalidates other sessions ---
  const sessionA = await req("/api/login", { method: "POST", body: { email: "owner@example.com", password: ownerPass }, headers: { "X-Forwarded-For": "203.0.113.15" } });
  const sessionB = await req("/api/login", { method: "POST", body: { email: "owner@example.com", password: ownerPass }, headers: { "X-Forwarded-For": "203.0.113.16" } });
  const changed = await req("/api/change-password", { method: "POST", cookies: sessionA.cookies, body: { currentPassword: ownerPass, newPassword: "owner-pass-2" } });
  check("password change succeeds", changed.json?.ok === true);
  const sessionAMe = await req("/api/me", { cookies: sessionA.cookies });
  const sessionBMe = await req("/api/me", { cookies: sessionB.cookies });
  check("password change keeps current session", sessionAMe.status === 200);
  check("password change invalidates other sessions", sessionBMe.status === 401);

  // restore password for later logins
  const dbAfterPw = readDb();
  dbAfterPw.businesses[ownerId].passwordHash = hashPassword(ownerPass);
  dbAfterPw.businesses[ownerId].sessionVersion = 0;
  writeDb(dbAfterPw);

  // --- Staff password reset ---
  const staffResetToken = "staff-reset-token-value";
  const dbReset = readDb();
  const staffMember = dbReset.businesses[ownerId].teamMembers.find((t) => t.email === "staff@example.com");
  staffMember.resetTokenHash = hashResetToken(staffResetToken);
  staffMember.resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  writeDb(dbReset);
  const staffReset = await req("/api/reset-password", { method: "POST", body: { token: staffResetToken, newPassword: "staff-pass-2" }, headers: { "X-Forwarded-For": "203.0.113.17" } });
  check("staff password reset works", staffReset.json?.ok === true);
  const staffLoginNew = await req("/api/login", { method: "POST", body: { email: "staff@example.com", password: "staff-pass-2" }, headers: { "X-Forwarded-For": "203.0.113.18" } });
  check("staff can log in with reset password", staffLoginNew.json?.ok === true);

  const badTypes = await req("/api/reset-password", { method: "POST", body: { token: { nested: true }, newPassword: 12345678 }, headers: { "X-Forwarded-For": "203.0.113.19" } });
  check("reset-password rejects non-string input", badTypes.status === 400);

  // --- Cancel code brute force ---
  const ownerAgain = await req("/api/login", { method: "POST", body: { email: "owner@example.com", password: ownerPass }, headers: { "X-Forwarded-For": "203.0.113.20" } });
  let lastCancel;
  for (let i = 0; i < 5; i++) {
    lastCancel = await req("/api/confirm-cancel", { method: "POST", cookies: ownerAgain.cookies, body: { code: "000000" }, headers: { "X-Forwarded-For": "203.0.113.21" } });
  }
  const dbCancel = readDb().businesses[ownerId];
  check("cancel code invalidated after 5 failures", !dbCancel.cancelCodeHash, lastCancel.json?.error || "");
  const afterLock = await req("/api/confirm-cancel", { method: "POST", cookies: ownerAgain.cookies, body: { code: "123456" }, headers: { "X-Forwarded-For": "203.0.113.21" } });
  check("correct cancel code rejected after lockout", afterLock.status === 400 || afterLock.status === 429, `status ${afterLock.status}`);

  // --- OAuth state ---
  const oauthStart = await req("/auth/google", { cookies: ownerAgain.cookies });
  const location = oauthStart.res.headers.get("location") || "";
  check("Google OAuth redirect includes state", oauthStart.status === 302 && /[?&]state=/.test(location));
  const oauthBad = await req("/auth/google/callback?code=abc&state=wrong", { cookies: ownerAgain.cookies });
  const oauthBadLocation = oauthBad.res.headers.get("location") || "";
  check("Google OAuth callback rejects bad state", oauthBad.status === 302 && /google=expired/.test(oauthBadLocation), `status ${oauthBad.status} location ${oauthBadLocation}`);

  // --- Local 2FA QR ---
  const twoFa = await req("/api/2fa/setup", { method: "POST", cookies: ownerAgain.cookies });
  check("2FA setup returns local QR data URL", typeof twoFa.json?.qrDataUrl === "string" && twoFa.json.qrDataUrl.startsWith("data:image"));
  check("2FA setup does not require third-party QR URL", !JSON.stringify(twoFa.json || {}).includes("qrserver.com"));

  // --- CSV formula prefix ---
  const csv = await req("/api/reviews-csv", { cookies: ownerAgain.cookies });
  check("reviews CSV prefixes formula cells", csv.text.includes("'=HYPERLINK") || csv.text.includes("\"'=HYPERLINK"));

  // --- XSS source checks ---
  const indexHtml = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
  const badgeHtml = fs.readFileSync(path.join(ROOT, "public/badge-widget.html"), "utf8");
  check("dashboard escapes reviewer names", indexHtml.includes("escapeHtml(reviewerName)"));
  check("dashboard escapes chart labels", indexHtml.includes("escapeHtml(p.label)"));
  check("dashboard escapes theme names", indexHtml.includes("escapeHtml(t.theme)"));
  check("badge widget escapes businessName", badgeHtml.includes("escapeHtml(res.businessName)"));
  check("dashboard cache keys are namespaced", indexHtml.includes("cacheKey('cached_reviews')") && indexHtml.includes("clearDashboardCache()"));

  // --- Atomic write + backup fallback ---
  const storeProbe = spawn(process.execPath, ["--input-type=module", "-e", `
    process.env.DATA_DIR = ${JSON.stringify(DATA_DIR)};
    const fs = await import("fs");
    const path = await import("path");
    const store = await import(${JSON.stringify(path.join(ROOT, "lib/store.js"))});
    const dbPath = path.join(process.env.DATA_DIR, "db.json");
    const backupDir = path.join(process.env.DATA_DIR, "backups");
    fs.mkdirSync(backupDir, { recursive: true });
    store.updateBusiness(${JSON.stringify(ownerId)}, { businessName: "Owner Cafe" });
    fs.copyFileSync(dbPath, path.join(backupDir, "db-backup.json"));
    fs.writeFileSync(dbPath, "{ this is not json");
    const restored = store.getBusinessById(${JSON.stringify(ownerId)});
    if (!restored || restored.businessName !== "Owner Cafe") {
      console.error("restore failed", restored);
      process.exit(1);
    }
    JSON.parse(fs.readFileSync(dbPath, "utf8"));
    console.log("store-ok");
  `], { cwd: ROOT, env: { ...process.env, DATA_DIR } });
  const storeOut = await new Promise((resolve) => {
    let out = "";
    storeProbe.stdout.on("data", (d) => { out += d.toString(); });
    storeProbe.stderr.on("data", (d) => { out += d.toString(); });
    storeProbe.on("close", (code) => resolve({ code, out }));
  });
  check("corrupt db.json falls back to backup", storeOut.code === 0 && storeOut.out.includes("store-ok"), storeOut.out.trim());

  const leftoverTmp = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith(".tmp"));
  check("atomic writes leave no temp files", leftoverTmp.length === 0);

  // --- Stripe past_due mapping ---
  const { mapStripeSubscriptionStatus, hasActiveAccess } = await import("../lib/stripeBilling.js");
  check("past_due is preserved", mapStripeSubscriptionStatus("past_due") === "past_due");
  check("past_due still has access", hasActiveAccess({ subscriptionStatus: "past_due" }) === true);
  check("canceled has no access", hasActiveAccess({ subscriptionStatus: "canceled" }) === false);

  // --- Unused Math.random generator removed ---
  const authSrc = fs.readFileSync(path.join(ROOT, "lib/auth.js"), "utf8");
  check("Math.random code generator removed", !authSrc.includes("Math.random"));

  // --- Contact form escaping ---
  const serverSrc = fs.readFileSync(path.join(ROOT, "server.js"), "utf8");
  check("contact form escapes ampersands", serverSrc.includes('name.replace(/&/g, "&amp;")'));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.error("Failed checks:", failed);
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err);
  console.error(serverLog);
  process.exitCode = 1;
} finally {
  child.kill("SIGTERM");
}
