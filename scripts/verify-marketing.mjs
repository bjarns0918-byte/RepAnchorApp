// Verifies the free marketing pages, audit API, partner form, referrals, and viral-loop links.
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { hashPassword } from "../lib/auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const PORT = 34568;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "repanchor-marketing-"));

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

async function req(pathname, { method = "GET", body, cookies, headers } = {}) {
  const res = await fetch(BASE + pathname, {
    method,
    redirect: "manual",
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(cookies ? { Cookie: cookieHeader(cookies) } : {}),
      "X-Forwarded-For": headers?.["X-Forwarded-For"] || "203.0.113.40",
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { res, status: res.status, json, text, cookies: { ...(cookies || {}), ...parseCookies(res) } };
}

const ownerId = "biz-referrer-1";
const ownerPass = "owner-pass-1";
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, "db.json"), JSON.stringify({
  businesses: {
    [ownerId]: {
      id: ownerId,
      email: "owner@example.com",
      passwordHash: hashPassword(ownerPass),
      businessName: "Referrer Cafe",
      isAdmin: false,
      subscriptionStatus: "active",
      billingPlan: "monthly",
      reviews: {},
      ratingHistory: [],
      themeHistory: [],
      teamMembers: [],
      sessionVersion: 0,
      referralCode: "CAFE1234"
    }
  },
  settings: { waitlistMode: false }
}, null, 2));

const child = spawn(process.execPath, ["server.js"], {
  cwd: ROOT,
  env: {
    ...process.env,
    PORT: String(PORT),
    DATA_DIR,
    SESSION_SECRET: "test-session-secret-value-for-marketing",
    WAITLIST_MODE: "off",
    BASE_URL: BASE,
    SITE_URL: BASE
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

  const landing = await req("/");
  check("landing links to free audit", landing.text.includes('href="/audit"'));
  check("landing footer links to compare and partners", landing.text.includes('href="/compare"') && landing.text.includes('href="/partners"'));

  const auditPage = await req("/audit");
  check("audit page loads", auditPage.status === 200 && auditPage.text.includes("Run free audit"));
  check("audit page has FAQ markup", auditPage.text.includes('class="faq-item"'));
  check("audit page injects FAQ JSON-LD", auditPage.text.includes("FAQPage"));

  const grader = await req("/grader");
  check("grader redirects to audit", grader.status === 301 && (grader.res.headers.get("location") || "").endsWith("/audit"));

  const sample = await req("/api/public/audit", { method: "POST", body: { sample: true } });
  check("sample audit succeeds without API keys", sample.json?.ok === true);
  check("sample audit includes auto-post reply", !!sample.json?.replies?.autoPosted?.reply);
  check("sample audit includes two approval drafts", (sample.json?.replies?.approvalDrafts || []).length === 2);

  const named = await req("/api/public/audit", { method: "POST", body: { restaurantName: "Luna Pasta", city: "Oak Park, IL" } });
  check("named audit uses restaurant name", named.json?.ok === true && /Luna Pasta/.test(JSON.stringify(named.json)));

  const badAudit = await req("/api/public/audit", { method: "POST", body: { restaurantName: "A" } });
  check("audit rejects incomplete input", badAudit.status === 400);

  for (const pathName of ["/compare", "/compare/podium", "/compare/birdeye", "/compare/marqii", "/compare/owner", "/compare/toast", "/referrals", "/partners"]) {
    const page = await req(pathName);
    check(`${pathName} loads`, page.status === 200 && page.text.includes("RepAnchor"));
  }
  const podium = await req("/compare/podium");
  check("Podium page labels third-party pricing", /third-party reports/i.test(podium.text) && podium.text.includes("$399"));
  const toast = await req("/compare/toast");
  check("Toast page mentions IQ Grow and POS", toast.text.includes("Toast IQ Grow") && toast.text.includes("Toast POS"));
  const missing = await req("/compare/unknown");
  check("unknown compare slug is 404", missing.status === 404);

  const referralsPage = await req("/referrals");
  check("referrals page uses 25% off one month terms", /25% off one month/.test(referralsPage.text) && /\$10 off/.test(referralsPage.text));
  check("referrals page does not offer give-a-month terms", !/Give a month, get a month/i.test(referralsPage.text));
  check("referrals page says discount is not annual", /not an annual plan/i.test(referralsPage.text));

  const sitemap = await req("/sitemap.xml");
  check("sitemap includes audit and compare pages", sitemap.text.includes("/audit") && sitemap.text.includes("/compare/marqii") && sitemap.text.includes("/partners"));

  const robots = await req("/robots.txt");
  check("robots still points at sitemap", robots.text.includes("Sitemap:"));

  const partner = await req("/api/partners", {
    method: "POST",
    body: { name: "Pat Partner", email: "pat@example.com", company: "Pat Consulting", role: "Restaurant consultant", message: "I work with independent restaurants in Oak Park." }
  });
  check("partner inquiry saves", partner.json?.ok === true);
  const dbAfterPartner = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "db.json"), "utf8"));
  check("partner inquiry stored", (dbAfterPartner.partnerInquiries || []).some((p) => p.email === "pat@example.com"));

  const badge = await req("/badge-widget.html");
  check("badge attribution points at audit with utm", badge.text.includes("/audit?utm_source=badge"));

  const login = await req("/api/login", { method: "POST", body: { email: "owner@example.com", password: ownerPass } });
  check("referrer can log in", login.json?.ok === true);
  const refs = await req("/api/referrals", { cookies: login.cookies });
  check("referral API returns share link", refs.json?.ok === true && String(refs.json.link || "").includes("ref=CAFE1234"));

  const signup = await req("/api/signup", {
    method: "POST",
    body: {
      email: "new-owner@example.com",
      password: "password1",
      businessName: "New Owner Diner",
      plan: "monthly",
      referralCode: "CAFE1234"
    },
    headers: { "X-Forwarded-For": "203.0.113.41" }
  });
  check("referred signup creates an account", signup.json?.accountCreated === true || signup.json?.ok === true || signup.status === 502);
  const dbAfterSignup = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "db.json"), "utf8"));
  const referred = Object.values(dbAfterSignup.businesses).find((b) => b.email === "new-owner@example.com");
  check("referred signup stores referrer code", referred?.referredByCode === "CAFE1234");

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
