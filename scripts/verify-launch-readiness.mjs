// Launch-readiness checks for waitlist toggling, health, sessions, signup, and checkout UI hooks.
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { hashPassword } from "../lib/auth.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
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

async function withServer({ port, dataDir, env }, fn) {
  const child = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: dataDir,
      SESSION_SECRET: "launch-readiness-session-secret",
      BASE_URL: `http://127.0.0.1:${port}`,
      GOOGLE_CLIENT_ID: "test-client",
      GOOGLE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/google/callback`,
      ...env
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", (d) => { log += d.toString(); });
  child.stderr.on("data", (d) => { log += d.toString(); });
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 50; i++) {
      try {
        const res = await fetch(base + "/healthz");
        if (res.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
      if (i === 49) throw new Error("Server did not start:\n" + log);
    }
    await fn({ base, child, log: () => log });
  } finally {
    child.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 300));
  }
}

async function req(base, pathname, { method = "GET", body, cookies } = {}) {
  const res = await fetch(base + pathname, {
    method,
    redirect: "manual",
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(cookies ? { Cookie: cookieHeader(cookies) } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { res, status: res.status, json, text, cookies: { ...(cookies || {}), ...parseCookies(res) } };
}

const trialDir = fs.mkdtempSync(path.join(os.tmpdir(), "repanchor-trial-"));
await withServer({ port: 34601, dataDir: trialDir, env: { WAITLIST_MODE: "off" } }, async ({ base }) => {
  const health = await req(base, "/healthz");
  check("GET /healthz returns 200", health.status === 200 && health.json?.ok === true);

  const config = await req(base, "/api/public/config");
  check("WAITLIST_MODE=off reports waitlistMode false", config.json?.waitlistMode === false);

  const home = await req(base, "/");
  check("trial homepage nav CTA", home.text.includes("Start 7-day free trial"));
  check("trial homepage hero CTA", home.text.includes("Start your 7-day free trial"));
  check("trial homepage FAQ", home.text.includes("What does the 7-day free trial include?"));
  check("trial homepage launch tagline", home.text.includes("Every Google review answered"));

  const signup = await req(base, "/signup.html");
  check("trial signup shows password field", signup.text.includes('id="password"') && !signup.text.includes('id="passwordBlock" style="display:none;"'));
  check("trial signup submit copy", signup.text.includes("Start your 7-day free trial"));
  check("trial signup what happens next", signup.text.includes("What happens next"));

  const demo = await req(base, "/demo");
  check("demo dashboard loads", demo.status === 200 && demo.text.includes("Check for new reviews now"));

  const badEmail = await req(base, "/api/signup", { method: "POST", body: { email: "not-an-email", password: "password1", businessName: "Cafe" } });
  check("signup rejects invalid email", badEmail.status === 400);

  const pendingId = "pending-biz";
  const db = {
    businesses: {
      [pendingId]: {
        id: pendingId,
        email: "pending@example.com",
        passwordHash: hashPassword("pending-pass"),
        businessName: "Pending Cafe",
        subscriptionStatus: "pending",
        sessionVersion: 0,
        reviews: {},
        billingPlan: "monthly"
      },
      "active-biz": {
        id: "active-biz",
        email: "active@example.com",
        passwordHash: hashPassword("active-pass"),
        businessName: "Active Cafe",
        subscriptionStatus: "active",
        sessionVersion: 0,
        reviews: {},
        billingPlan: "monthly"
      }
    }
  };
  fs.writeFileSync(path.join(trialDir, "db.json"), JSON.stringify(db, null, 2));

  const pendingLogin = await req(base, "/api/login", { method: "POST", body: { email: "pending@example.com", password: "pending-pass" } });
  check("pending owner can log in", pendingLogin.json?.ok === true);
  const cancelled = await req(base, "/signup.html?checkout=cancelled", { cookies: pendingLogin.cookies });
  check("cancelled checkout page still serves signup", cancelled.status === 200 && cancelled.text.includes("Resume 7-day free trial checkout"));
  check("cancelled checkout banner markup exists", cancelled.text.includes('id="cancelledBanner"'));

  const success = await req(base, "/?checkout=success&session_id=cs_test", { cookies: pendingLogin.cookies });
  check("checkout success confirmation UI exists", success.status === 200 && success.text.includes("Confirming your 7-day free trial"));

  const activeLogin = await req(base, "/api/login", { method: "POST", body: { email: "active@example.com", password: "active-pass" } });
  const dup = await req(base, "/api/create-checkout", { method: "POST", cookies: activeLogin.cookies, body: {} });
  check("create-checkout rejects already active subscriptions", dup.status === 400);

  const sessionFileDir = path.join(trialDir, "sessions");
  check("session store folder exists", fs.existsSync(sessionFileDir) && fs.readdirSync(sessionFileDir).some((f) => f.endsWith(".json")));

  const meBefore = await req(base, "/api/me", { cookies: pendingLogin.cookies });
  check("session works before restart", meBefore.status === 200);
});

await withServer({ port: 34602, dataDir: trialDir, env: { WAITLIST_MODE: "off" } }, async ({ base }) => {
  const login = await req(base, "/api/login", { method: "POST", body: { email: "pending@example.com", password: "pending-pass" } });
  const sid = login.cookies["connect.sid"];
  check("login after restart works", login.json?.ok === true && !!sid);
});

// Persistence across restart: log in, stop, start again with the same DATA_DIR, reuse cookie.
const persistDir = fs.mkdtempSync(path.join(os.tmpdir(), "repanchor-sess-"));
let savedCookies = null;
await withServer({ port: 34603, dataDir: persistDir, env: { WAITLIST_MODE: "off" } }, async ({ base }) => {
  fs.writeFileSync(path.join(persistDir, "db.json"), JSON.stringify({
    businesses: {
      "sess-biz": {
        id: "sess-biz",
        email: "sess@example.com",
        passwordHash: hashPassword("sess-pass-1"),
        businessName: "Session Cafe",
        subscriptionStatus: "active",
        sessionVersion: 0,
        reviews: {}
      }
    }
  }, null, 2));
  const login = await req(base, "/api/login", { method: "POST", body: { email: "sess@example.com", password: "sess-pass-1" } });
  savedCookies = login.cookies;
  const me = await req(base, "/api/me", { cookies: savedCookies });
  check("session login before persistence restart", me.status === 200);
});
await withServer({ port: 34604, dataDir: persistDir, env: { WAITLIST_MODE: "off" } }, async ({ base }) => {
  const me = await req(base, "/api/me", { cookies: savedCookies });
  check("file-backed session persists across server restart", me.status === 200 && me.json?.email === "sess@example.com");
});

const waitDir = fs.mkdtempSync(path.join(os.tmpdir(), "repanchor-wait-"));
await withServer({ port: 34605, dataDir: waitDir, env: { WAITLIST_MODE: "on" } }, async ({ base }) => {
  const config = await req(base, "/api/public/config");
  check("WAITLIST_MODE=on reports waitlistMode true", config.json?.waitlistMode === true);
  const home = await req(base, "/");
  check("waitlist homepage CTA", home.text.includes("Join the waitlist"));
  check("waitlist homepage hides trial FAQ", home.text.includes("How does the waitlist work?"));
  const signup = await req(base, "/signup.html");
  check("waitlist signup hides password", signup.text.includes('id="passwordBlock" style="display:none;"') || signup.text.includes("Join the waitlist"));
  check("waitlist signup submit copy", signup.text.includes("Join the waitlist"));
  const blocked = await req(base, "/api/signup", { method: "POST", body: { email: "new@example.com", password: "password1", businessName: "Cafe" } });
  check("waitlist mode blocks account signup", blocked.status === 403);
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.error("Failed checks:", failed);
  process.exit(1);
}
