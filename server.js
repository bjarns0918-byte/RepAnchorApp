import "dotenv/config";
import express from "express";
import session from "express-session";
import rateLimit from "express-rate-limit";
import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

import { hashPassword, verifyPassword, generateResetToken, hashResetToken, generateConfirmationCode, hashConfirmationCode, hashesEqual } from "./lib/auth.js";
import {
  createBusiness,
  getBusinessByEmail,
  getBusinessById,
  getBusinessByStripeCustomerId,
  getBusinessByResetTokenHash,
  findTeamMemberByResetTokenHash,
  setTeamMemberResetToken,
  clearTeamMemberResetToken,
  updateBusiness,
  ensureAdminAccount,
  getAllReviews,
  upsertReview,
  clearDemoReviews,
  appendRatingSnapshot,
  clearDemoRatingHistory,
  appendThemeSnapshot,
  clearDemoThemeHistory,
  setResetToken,
  clearResetToken,
  setCancelCode,
  clearCancelCode,
  recordCancelCodeFailure,
  bumpBusinessSessionVersion,
  bumpTeamMemberSessionVersion,
  deleteBusiness,
  addTeamMember,
  removeTeamMember,
  getTeamMembers,
  findTeamMemberByEmail,
  updateTeamMemberPassword,
  getAllBusinesses,
  getAiUsage,
  listBackups,
  logSupportExchange,
  listSupportChats,
  clearSupportChats,
  withBusinessLock,
  isWaitlistMode,
  setWaitlistMode,
  addToWaitlist,
  listWaitlist,
  removeFromWaitlist,
  hasProcessedStripeEvent,
  markStripeEventProcessed,
  DATA_DIR
} from "./lib/store.js";
import { createOrReuseCheckoutSession, verifyWebhookSignature, createPortalSession, cancelSubscriptionAtPeriodEnd, cancelSubscriptionImmediately, getRefundableCharge, refundLatestChargeAndCancel, mapStripeSubscriptionStatus, hasActiveAccess, retrieveCheckoutSession, checkoutSessionIsPaid, billingPlanFromPriceId, resolveCheckoutSubscription, evaluateCheckoutActivation, consumedCheckoutSessionIdsFor, subscriptionStatusAfterPaymentFailed } from "./lib/stripeBilling.js";
import { fetchWithTimeout } from "./lib/http.js";
import { sendEmail } from "./lib/emailer.js";
import { generateTotpSecret, verifyTotpCode, buildOtpauthUri } from "./lib/totp.js";
import { getGoogleAuthUrl, exchangeCodeForTokens, getValidAccessToken, isGoogleReconnectError } from "./lib/googleAuth.js";
import { listAllLocations } from "./lib/googleReviews.js";
import { getSyncLocations, locationForReview, isSafeReviewUrl, getReviewUrl } from "./lib/locations.js";
import { syncOneBusiness, runDigestForBusiness, postApprovedReply, startScheduler, stopScheduler, markGoogleReconnectRequired } from "./lib/scheduler.js";
import { FileSessionStore } from "./lib/sessionStore.js";
import { draftReply, draftAutoPostReply, buildDigest, generateSampleReviews, randomStarPlan, extractThemes, extractMentions } from "./lib/claude.js";
import { decideAutoPost, normalizeVoiceSettings } from "./lib/replyRules.js";
import { searchCompetitors, fetchPlace, isValidPlaceId, MAX_COMPETITORS } from "./lib/competitors.js";
import { sanitizeMessages, askSupport, underDailyBudget, mentionsBilling } from "./lib/supportChat.js";
import { buildResultsReport } from "./lib/report.js";
import { BENCHMARK_CACHE_MS, computeBenchmarkStats, compareToArea, fetchAreaPlaces } from "./lib/benchmark.js";
import {
  applySecurityHeaders,
  CONTENT_PAGES,
  getSiteUrl,
  llmsTxt,
  PUBLIC_PAGE_NAMES,
  renderPublicHtml,
  robotsTxt,
  sitemapXml
} from "./lib/seo.js";

const STAR_MAP = { 1: "ONE", 2: "TWO", 3: "THREE", 4: "FOUR", 5: "FIVE" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable("x-powered-by");

// Smaller downloads (faster first load on slow connections). Optional: skipped quietly if the package isn't installed.
try {
  const { default: compression } = await import("compression");
  app.use(compression());
} catch {
  console.warn("[server] 'compression' not installed - responses will be sent uncompressed.");
}

// Render sits behind a proxy, so this is required for rate limiting (and
// anything else relying on the real client IP) to work correctly.
app.set("trust proxy", 1);

const SAFE_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://challenges.cloudflare.com",
  "frame-src 'self' https://challenges.cloudflare.com",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'"
].join("; ");

function isBadgeWidgetRequest(req) {
  return req.path === "/badge-widget.html" || req.path === "/badge-widget";
}

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if (isBadgeWidgetRequest(req)) {
    // The rating badge is meant to be embedded on a customer's own website.
    res.setHeader("Content-Security-Policy", `${SAFE_CSP}; frame-ancestors *`);
  } else {
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Content-Security-Policy", `${SAFE_CSP}; frame-ancestors 'none'`);
  }
  next();
});

function rateLimitHandler(req, res) {
  res.status(429).json({ ok: false, error: "Too many attempts. Please wait a bit and try again." });
}

const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

const cancelCodeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

const refundLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

const supportChatLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) =>
    res.status(429).json({ ok: false, error: "You're sending messages quickly - please wait a few minutes, or email repanchorapp@gmail.com." })
});

const contactFormLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

const waitlistLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

const resetPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

const twoFactorConfirmLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

// Limits how often the "Run preview" demo feature can be used - keeps a
// hesitant/bad-faith signup from generating unlimited free AI content
// before connecting Google. Your admin account is exempt, so testing stays
// unlimited.
const previewLimiter = rateLimit({
  windowMs: 2 * 60 * 60 * 1000, // 2 hours
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  skip: (req) => !!(req.business && req.business.isAdmin && !req.isStaff)
});

// Settings "sample reply" button: one short AI call each, so keep it modest.
const replyPreviewLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
  skip: (req) => !!(req.business && req.business.isAdmin && !req.isStaff)
});

const competitorSearchLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, handler: rateLimitHandler,
  skip: (req) => !!(req.business && req.business.isAdmin && !req.isStaff)
});

// --- Stripe webhook needs the RAW request body to verify its signature, so ---
// --- this route must be registered before express.json() below. ---
function escapeEmailHtml(text) {
  return String(text == null ? "" : text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function welcomeEmailHtml(business) {
  const name = escapeEmailHtml(business.businessName);
  const dashboardUrl = `${process.env.BASE_URL || ""}/`;
  return `
    <p style="font-size:16px; font-weight:700; color:#14213D; margin:0 0 14px;">Welcome to RepAnchor, ${name}.</p>
    <p>Your 7-day free trial is ready. Here's the short path to getting reviews answered:</p>
    <ol style="padding-left:20px;">
      <li style="margin-bottom:8px;"><strong>Connect Google.</strong> Open your dashboard and link your Google Business Profile. It takes about 5 minutes.</li>
      <li style="margin-bottom:8px;"><strong>Check your reply tone.</strong> Open Settings and make sure the voice sounds like your restaurant.</li>
      <li style="margin-bottom:8px;"><strong>Let it run.</strong> 4- and 5-star reviews get a warm reply automatically. Tougher reviews wait for your approval.</li>
    </ol>
    <p style="margin-top:20px;"><a href="${dashboardUrl}" style="display:inline-block; background:#14213D; color:#fff; padding:10px 18px; border-radius:7px; text-decoration:none; font-size:14px;">Open your dashboard</a></p>
    <p style="margin-top:18px;">If you have questions, reply to this email or write to <a href="mailto:repanchorapp@gmail.com">repanchorapp@gmail.com</a>.</p>
    <p>— Ben, RepAnchor</p>
  `;
}

function trialCheckInEmailHtml(business) {
  const name = escapeEmailHtml(business.businessName);
  const dashboardUrl = `${process.env.BASE_URL || ""}/`;
  return `
    <p style="font-size:16px; font-weight:700; color:#14213D; margin:0 0 14px;">How are your RepAnchor replies sounding?</p>
    <p>Hi ${name},</p>
    <p>You're two days from the end of your free trial. This is a good moment to skim a few posted replies and make sure they sound like you.</p>
    <p>If a phrase feels off, open Settings and adjust your tone. 1- to 3-star reviews still wait for your approval before anything goes live.</p>
    <p style="margin-top:20px;"><a href="${dashboardUrl}" style="display:inline-block; background:#14213D; color:#fff; padding:10px 18px; border-radius:7px; text-decoration:none; font-size:14px;">Review your replies</a></p>
    <p style="margin-top:18px;">You can cancel in two clicks from Settings if RepAnchor isn't a fit. No charge if you cancel before the trial ends.</p>
    <p>— Ben, RepAnchor</p>
  `;
}

async function startCheckoutForBusiness(business) {
  return withBusinessLock(business.id, async () => {
    const fresh = getBusinessById(business.id) || business;
    const checkout = await createOrReuseCheckoutSession(fresh);
    if (!checkout.reused) {
      updateBusiness(fresh.id, {
        pendingCheckoutSessionId: checkout.id,
        pendingCheckoutSessionUrl: checkout.url,
        pendingCheckoutExpiresAt: checkout.expiresAt ? new Date(checkout.expiresAt * 1000).toISOString() : null,
        pendingCheckoutBillingPlan: fresh.billingPlan === "annual" ? "annual" : "monthly"
      });
    }
    return checkout.url;
  });
}

async function activateCheckoutForBusiness(businessId, session) {
  if (!businessId || !session) return null;
  if (!checkoutSessionIsPaid(session) && session.payment_status) return getBusinessById(businessId);
  const existing = getBusinessById(businessId);
  if (!existing) return null;
  let subscription = null;
  try {
    subscription = await resolveCheckoutSubscription(session);
  } catch (err) {
    console.error(`[stripe] Could not load subscription for checkout ${session.id}:`, err.message);
    return existing;
  }
  const decision = evaluateCheckoutActivation({ session, subscription, business: existing });
  if (!decision.activate) {
    console.log(`[stripe] Skipping checkout activation for ${businessId}: ${decision.reason}`);
    return existing;
  }
  const wasFirstTime = !existing.stripeCustomerId;
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
  const business = updateBusiness(businessId, {
    subscriptionStatus: "active",
    stripeCustomerId: session.customer || existing.stripeCustomerId,
    stripeSubscriptionId: subscriptionId || existing.stripeSubscriptionId,
    billingPlan: session.metadata?.billingPlan === "annual" ? "annual" : (existing.billingPlan || "monthly"),
    trialUsed: true,
    cancelAtPeriodEnd: false,
    consumedCheckoutSessionIds: consumedCheckoutSessionIdsFor(existing, session.id),
    lastActivatedCheckoutSessionId: session.id || existing.lastActivatedCheckoutSessionId || null,
    pendingCheckoutSessionId: null,
    pendingCheckoutSessionUrl: null,
    pendingCheckoutExpiresAt: null,
    pendingCheckoutBillingPlan: null
  });
  console.log(`[stripe] Subscription activated for business ${businessId}`);
  if (business && wasFirstTime && !existing.welcomeEmailSentAt) {
    sendEmail(business.email, "Welcome to RepAnchor — let's get your Google reviews connected", welcomeEmailHtml(business)).then(() => {
      updateBusiness(business.id, { welcomeEmailSentAt: new Date().toISOString() });
    }).catch((err) => {
      console.error(`[stripe] Failed to send welcome email to ${business.email}:`, err.message);
    });
  }
  return business;
}

app.post("/webhook/stripe", express.raw({ type: "application/json" }), async (req, res) => {
  let event;
  try {
    event = verifyWebhookSignature(req.body, req.headers["stripe-signature"]);
  } catch (err) {
    console.error("Stripe webhook signature check failed:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (hasProcessedStripeEvent(event.id)) {
    return res.json({ received: true, duplicate: true });
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const businessId = session.client_reference_id || session.metadata?.businessId;
      if (businessId && checkoutSessionIsPaid(session)) {
        await activateCheckoutForBusiness(businessId, session);
      } else if (businessId) {
        console.log(`[stripe] Ignoring checkout.session.completed for ${businessId} with payment_status=${session.payment_status}`);
      }
    } else if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
      const subscription = event.data.object;
      const business = getBusinessByStripeCustomerId(subscription.customer);
      if (business) {
        const status = mapStripeSubscriptionStatus(subscription.status);
        const priceId = subscription.items?.data?.[0]?.price?.id;
        const billingPlan = billingPlanFromPriceId(priceId) || business.billingPlan;
        updateBusiness(business.id, {
          subscriptionStatus: status,
          billingPlan,
          cancelAtPeriodEnd: !!subscription.cancel_at_period_end,
          stripeSubscriptionId: subscription.id || business.stripeSubscriptionId
        });
        console.log(`[stripe] ${business.businessName} subscription status -> ${status} (Stripe status: ${subscription.status})`);
      }
    } else if (event.type === "invoice.payment_failed") {
      const invoice = event.data.object;
      const business = getBusinessByStripeCustomerId(invoice.customer);
      if (business) {
        const nextStatus = subscriptionStatusAfterPaymentFailed(business.subscriptionStatus);
        if (nextStatus === business.subscriptionStatus) {
          console.log(`[stripe] Ignoring invoice.payment_failed for ${business.businessName}; status remains ${business.subscriptionStatus}`);
        } else {
          updateBusiness(business.id, { subscriptionStatus: nextStatus });
          console.log(`[stripe] ${business.businessName} payment failed -> ${nextStatus}`);
        }
      }
    } else if (event.type === "customer.subscription.trial_will_end") {
      const subscription = event.data.object;
      const business = getBusinessByStripeCustomerId(subscription.customer);
      if (business && business.trialCheckInSentFor !== subscription.id) {
        try {
          await sendEmail(
            business.email,
            "How are your RepAnchor replies sounding? (2 days left in your trial)",
            trialCheckInEmailHtml(business)
          );
          updateBusiness(business.id, { trialCheckInSentFor: subscription.id });
        } catch (err) {
          console.error(`[stripe] Failed to send trial check-in email to ${business.email}:`, err.message);
        }
      }
    }
    markStripeEventProcessed(event.id);
  } catch (err) {
    console.error("[stripe] Webhook handler failed:", err.message);
    return res.status(500).json({ received: false });
  }

  res.json({ received: true });
});

app.use(express.json({ limit: "100kb" }));
// A guessable fallback secret would let anyone forge a login cookie, so if SESSION_SECRET is missing
// we generate a random one for this run (everyone gets logged out on restart until it's set in Render).
let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret || sessionSecret === "change_this_to_a_long_random_string" || sessionSecret === "change-this-secret-in-production") {
  console.warn("[server] SESSION_SECRET is not set to a real value - using a temporary random one. Set it in Render.");
  sessionSecret = (await import("crypto")).randomBytes(32).toString("hex");
}
const SESSION_DIR = path.join(DATA_DIR, "sessions");
fs.mkdirSync(SESSION_DIR, { recursive: true });
const cookieSecure = process.env.NODE_ENV === "production" || String(process.env.BASE_URL || "").startsWith("https://");
app.use(
  session({
    store: new FileSessionStore(SESSION_DIR),
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 30 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: "lax", secure: cookieSecure } // 30 days
  })
);
app.use(applySecurityHeaders);

// --- Auth middleware ---
function destroySessionAndUnauthorized(req, res, message) {
  req.session.destroy(() => {});
  return res.status(401).json({ ok: false, error: message });
}

function requireLogin(req, res, next) {
  if (!req.session.businessId) {
    if (req.path === "/auth/google" || req.path === "/auth/google/callback") {
      return res.redirect("/login.html");
    }
    return res.status(401).json({ ok: false, error: "Please log in first." });
  }
  const business = getBusinessById(req.session.businessId);
  if (!business) {
    return destroySessionAndUnauthorized(req, res, "Account not found. Please log in again.");
  }

  const isStaff = req.session.role === "staff";
  if (isStaff) {
    const member = (business.teamMembers || []).find((t) => t.id === req.session.teamMemberId);
    if (!member) {
      return destroySessionAndUnauthorized(req, res, "Your access to this account was removed. Please log in again.");
    }
    if ((req.session.sessionVersion || 0) !== (member.sessionVersion || 0)) {
      return destroySessionAndUnauthorized(req, res, "Your session expired. Please log in again.");
    }
  } else if ((req.session.sessionVersion || 0) !== (business.sessionVersion || 0)) {
    return destroySessionAndUnauthorized(req, res, "Your session expired. Please log in again.");
  }

  req.business = business;
  req.isStaff = isStaff;
  req.teamMemberId = req.session.teamMemberId || null;
  req.isImpersonating = !!req.session.impersonatingAdminId;
  next();
}

function requireActive(req, res, next) {
  if (hasActiveAccess(req.business)) return next();
  return res.status(402).json({
    ok: false,
    error: "Your subscription isn't active yet.",
    subscriptionStatus: req.business.subscriptionStatus
  });
}

// Blocks staff/team-member logins from billing, account, and team management
// actions - only the actual account owner can do these.
function requireOwner(req, res, next) {
  if (req.isStaff) {
    return res.status(403).json({ ok: false, error: "Only the account owner can do this." });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.business.isAdmin || req.isStaff) {
    return res.status(403).json({ ok: false, error: "Admin access only." });
  }
  next();
}

function establishSession(req, data) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      Object.assign(req.session, data);
      req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

function clientError(res, status, message) {
  return res.status(status).json({ ok: false, error: message });
}

function logAndFail(res, err, logLabel, fallback = "Something went wrong. Please try again.") {
  console.error(logLabel, err && err.message ? err.message : err);
  return clientError(res, 500, fallback);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

// --- Page routes: only show the dashboard to someone who's logged in ---
// Public pages carry link-preview tags with an __ORIGIN__ placeholder, filled in with the canonical site address.
const pageCache = new Map();
function sendPublicPage(req, res, name) {
  let html = pageCache.get(name);
  if (!html) {
    html = fs.readFileSync(path.join(__dirname, "public", `${name}.html`), "utf8");
    pageCache.set(name, html);
  }
  res.set("Cache-Control", "no-cache");
  res.type("html").send(renderPublicHtml(html, {
    siteUrl: getSiteUrl(req),
    pageName: name,
    waitlistMode: isWaitlistMode()
  }));
}

function sendContentPage(req, res, name) {
  const page = CONTENT_PAGES[name];
  let html = pageCache.get(name);
  if (!html) {
    html = fs.readFileSync(path.join(__dirname, page.file), "utf8");
    pageCache.set(name, html);
  }
  res.set("Cache-Control", "no-cache");
  res.type("html").send(renderPublicHtml(html, {
    siteUrl: getSiteUrl(req),
    pageName: name,
    waitlistMode: isWaitlistMode()
  }));
}

app.get("/healthz", (req, res) => {
  res.status(200).json({ ok: true });
});

app.get("/robots.txt", (req, res) => {
  res.set("Cache-Control", "public, max-age=3600");
  res.type("text/plain").send(robotsTxt(getSiteUrl(req)));
});
app.get("/sitemap.xml", (req, res) => {
  res.set("Cache-Control", "public, max-age=3600");
  res.type("application/xml").send(sitemapXml(getSiteUrl(req)));
});
app.get("/llms.txt", (req, res) => {
  res.set("Cache-Control", "public, max-age=3600");
  res.type("text/plain").send(llmsTxt(getSiteUrl(req), isWaitlistMode()));
});

app.get("/", (req, res) => {
  if (!req.session.businessId) return sendPublicPage(req, res, "landing");
  res.sendFile(path.join(__dirname, "public", "index.html"));
});
// Public sample dashboard: same page as the real one, but the page swaps in made-up data and never touches an account.
app.get("/demo", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});
// Demo versions of the account pages linked from /demo. They serve the same page with demo.js added,
// which answers every /api call with sample data, so visitors never hit a login or "session expired" screen.
const DEMO_SUBPAGES = { settings: "settings.html", "get-reviews": "get-reviews.html", report: "report.html", recap: "recap.html" };
app.get("/demo/:page", (req, res, next) => {
  const file = DEMO_SUBPAGES[req.params.page];
  if (!file) return next();
  fs.readFile(path.join(__dirname, "public", file), "utf8", (err, html) => {
    if (err) return next(err);
    // Put demo.js first in <head> so it swaps in sample data before the page's own scripts run.
    const tag = '<script src="/demo.js"></script>';
    html = html.includes("<head>") ? html.replace("<head>", "<head>\n" + tag) : tag + html;
    res.set("Cache-Control", "no-cache").type("html").send(html);
  });
});
app.get(["/demo/settings.html", "/demo/get-reviews.html", "/demo/report.html", "/demo/recap.html"], (req, res) => {
  res.redirect(301, req.path.replace(/\.html$/, ""));
});
app.get("/google-pending", requireLogin, (req, res) => sendPublicPage(req, res, "google-pending"));
app.get("/landing.html", (req, res) => {
  res.redirect(301, "/");
});
app.get(new RegExp(`^/(${PUBLIC_PAGE_NAMES.join("|")}|forgot-password)\\.html$`), (req, res) => {
  sendPublicPage(req, res, req.path.slice(1, -5));
});

const CONTENT_CANONICAL_PATHS = new Set(Object.values(CONTENT_PAGES).map((page) => page.path));
app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const trimmed = req.path.replace(/\/+$/, "") || "/";
  const withoutHtml = trimmed.replace(/\.html$/i, "");
  if (CONTENT_CANONICAL_PATHS.has(withoutHtml) && req.path !== withoutHtml) {
    return res.redirect(301, withoutHtml);
  }
  next();
});
for (const [name, page] of Object.entries(CONTENT_PAGES)) {
  app.get(page.path, (req, res) => sendContentPage(req, res, name));
}

app.get("/favicon.ico", (req, res) => {
  res.redirect(302, "/favicon.png");
});

// Account pages are private. Logged-out visitors go to login instead of loading
// a broken dashboard shell. /demo and /demo/* stay public so the sample
// dashboard (and later demo sub-pages) keep working without a session.
const PROTECTED_HTML_PAGES = new Set([
  "/index.html",
  "/settings.html",
  "/get-reviews.html",
  "/recap.html",
  "/report.html",
  "/admin-overview.html",
  "/admin-customer.html",
  "/admin-chats.html",
  "/google-pending.html"
]);
app.use((req, res, next) => {
  if (PROTECTED_HTML_PAGES.has(req.path) && !(req.session && req.session.businessId)) {
    return res.redirect("/login.html");
  }
  next();
});

app.use(express.static(path.join(__dirname, "public"), {
  // Images and the shared scripts rarely change; let browsers keep them for a day. Pages themselves are always re-checked.
  setHeaders(res, filePath) {
    if (/\.(png|jpg|jpeg|svg|ico|webp)$/i.test(filePath)) res.setHeader("Cache-Control", "public, max-age=86400");
    else if (/\.(js|css)$/i.test(filePath)) res.setHeader("Cache-Control", "public, max-age=3600");
    else if (/\.html$/i.test(filePath)) res.setHeader("Cache-Control", "no-cache");
  }
}));

// --- Account routes ---
// Verifies a Cloudflare Turnstile token. Returns true (allow) if Turnstile
// isn't configured yet, so signup still works before you've set it up.
async function verifyTurnstile(token) {
  if (!process.env.TURNSTILE_SECRET_KEY) return true;
  if (!token) return false;
  try {
    const res = await fetchWithTimeout("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY, response: token })
    });
    const data = await res.json();
    return !!data.success;
  } catch (err) {
    console.error("[turnstile] Verification request failed:", err.message);
    return false;
  }
}

// Lets the signup page know the public site key to render the widget with.
// Safe to expose publicly - only the secret key must stay private.
app.get("/api/turnstile-sitekey", (req, res) => {
  res.json({ siteKey: process.env.TURNSTILE_SITE_KEY || null });
});

// Tells the public pages (landing, signup) whether the site is in waitlist mode.
app.get("/api/public/config", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ waitlistMode: isWaitlistMode() });
});

// Public waitlist signup - collects an email instead of creating an account while waitlist mode is on.
app.post("/api/waitlist", waitlistLimiter, async (req, res) => {
  try {
    const { email, businessName, phone, turnstileToken } = req.body || {};
    if (typeof email !== "string" || typeof businessName !== "string" || (phone != null && typeof phone !== "string")) {
      return res.status(400).json({ ok: false, error: "Please enter your business name and email." });
    }
    const cleanEmail = email.trim();
    const cleanName = businessName.trim();
    const cleanPhone = (phone || "").trim();
    if (!cleanName || !cleanEmail) {
      return res.status(400).json({ ok: false, error: "Please enter your business name and email." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 320) {
      return res.status(400).json({ ok: false, error: "That email address doesn't look right. Please check it and try again." });
    }
    if (cleanName.length > 200 || cleanPhone.length > 50) {
      return res.status(400).json({ ok: false, error: "That's too long. Please shorten it and try again." });
    }
    // If the owner has already opened signups, send the visitor to the normal signup form instead.
    if (!isWaitlistMode()) {
      return res.json({ ok: false, waitlistClosed: true, error: "Signups just opened - taking you to the signup form." });
    }
    const humanVerified = await verifyTurnstile(turnstileToken);
    if (!humanVerified) {
      return res.status(400).json({ ok: false, error: "Verification check failed. Please try again." });
    }

    const { entry, duplicate } = addToWaitlist({ email: cleanEmail, businessName: cleanName, phone: cleanPhone });

    // Best-effort emails: the person is on the list either way, so a failed email never fails the request.
    if (!duplicate) {
      const esc = (t) => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const recipient = process.env.CONTACT_RECIPIENT_EMAIL || process.env.OWNER_EMAIL;
      if (recipient) {
        try {
          await sendEmail(
            recipient,
            `New waitlist signup: ${entry.businessName}`,
            `<p><strong>New waitlist signup</strong></p><p><strong>Business:</strong> ${esc(entry.businessName)}<br><strong>Email:</strong> ${esc(entry.email)}${entry.phone ? `<br><strong>Phone:</strong> ${esc(entry.phone)}` : ""}</p><p>${listWaitlist().length} people on the waitlist now.</p>`,
            { footer: false }
          );
        } catch (err) {
          console.error("[waitlist] Owner notification failed:", err.message);
        }
      }
      // The Resend test sender (onboarding@resend.dev) can only deliver to your own address, so only send the
      // confirmation once FROM_EMAIL is on your own verified domain.
      const fromEmail = process.env.FROM_EMAIL || "";
      if (fromEmail && !/resend\.dev/i.test(fromEmail)) {
        try {
          await sendEmail(
            entry.email,
            "You're on the RepAnchor waitlist",
            `<p style="font-size:14px;">Hi${entry.businessName ? " " + esc(entry.businessName) : ""},</p><p style="font-size:14px;">Thanks for joining the RepAnchor waitlist. We'll email you as soon as your spot is ready. Nothing is charged until you choose to start your free trial.</p><p style="font-size:14px;">- Ben, RepAnchor</p><p style="font-size:12px; color:#6B7280; margin-top:24px;">You're receiving this because you joined the RepAnchor waitlist.<br>${esc(process.env.MAILING_ADDRESS || "RepAnchor, 7714 Division Street, River Forest, IL 60305")}</p>`,
            { footer: false }
          );
        } catch (err) {
          console.error("[waitlist] Confirmation email failed:", err.message);
        }
      }
    }
    res.json({ ok: true, alreadyOnList: duplicate });
  } catch (err) {
    console.error("[waitlist] Signup failed:", err.message);
    res.status(500).json({ ok: false, error: "Something went wrong. Please try again." });
  }
});

// Public contact form - emails the site owner, no login required.
app.post("/api/contact-us", contactFormLimiter, async (req, res) => {
  try {
    const { name, email, message } = req.body || {};
    if (!name || !email || !message || [name, email, message].some((v) => typeof v !== "string")) {
      return res.status(400).json({ ok: false, error: "Please fill in all fields." });
    }
    if (name.length > 200 || email.length > 320 || message.length > 5000) {
      return res.status(400).json({ ok: false, error: "That message is too long. Please shorten it and try again." });
    }
    const recipient = process.env.CONTACT_RECIPIENT_EMAIL || process.env.OWNER_EMAIL;
    if (!recipient) {
      console.error("[contact-us] No CONTACT_RECIPIENT_EMAIL configured - message not delivered.");
      return res.status(500).json({ ok: false, error: "Contact form isn't fully set up yet. Please email us directly." });
    }
    const html = `
      <p><strong>New contact form message</strong></p>
      <p><strong>From:</strong> ${name.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")} (${email.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")})</p>
      <p style="white-space:pre-wrap; background:#f5f5f2; padding:12px 14px; border-radius:8px;">${message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>
    `;
    await sendEmail(recipient, `Contact form: ${name}`, html, { footer: false });
    res.json({ ok: true });
  } catch (err) {
    console.error("[contact-us] Failed to send:", err.message);
    res.status(500).json({ ok: false, error: "Something went wrong sending your message. Please try emailing us directly." });
  }
});

// --- AI support chat (works for visitors and logged-in customers) ---
app.get("/api/support-chat/config", (req, res) => {
  const b = req.session && req.session.businessId ? getBusinessById(req.session.businessId) : null;
  res.json({ ok: true, loggedIn: !!b && !b.isAdmin, hasSubscription: !!b && hasActiveAccess(b) && !b.isAdmin, waitlistMode: isWaitlistMode() });
});

app.post("/api/support-chat", supportChatLimiter, async (req, res) => {
  try {
    const messages = sanitizeMessages(req.body && req.body.messages);
    if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
      return res.status(400).json({ ok: false, error: "Please type a message." });
    }
    const convId = String((req.body && req.body.convId) || "");
    const lastUser = messages[messages.length - 1].content;
    if (!process.env.ANTHROPIC_API_KEY || !underDailyBudget()) {
      return res.json({ ok: true, reply: "Chat is unavailable right now. Please email repanchorapp@gmail.com and Ben will get back to you.", handoff: true, actions: [] });
    }
    const b = req.session && req.session.businessId ? getBusinessById(req.session.businessId) : null;
    let account = null;
    if (b) {
      account = {
        businessName: b.businessName,
        subscriptionStatus: b.subscriptionStatus,
        googleConnected: !!b.googleTokens,
        locationCount: getSyncLocations(b).length,
        lastSyncedAt: b.lastSyncedAt || null,
        approvalMode: b.approvalMode,
        refund: null
      };
      // Look up the live refund window only when the conversation is about money.
      if (!b.isAdmin && req.session.role !== "staff" && mentionsBilling(messages)) {
        try {
          if (b.refundedAt) {
            account.refund = { eligible: false };
          } else {
            const found = await getRefundableCharge(b);
            account.refund = found
              ? {
                  eligible: true,
                  amount: (found.charge.amount / 100).toFixed(2),
                  hoursLeft: Math.max(1, Math.ceil(found.msLeft / (60 * 60 * 1000)))
                }
              : { eligible: false };
          }
        } catch (err) {
          console.error("[support-chat] refund lookup failed:", err.message);
        }
      }
    }
    const { reply, handoff, actions } = await askSupport(messages, account, { waitlistMode: isWaitlistMode() });
    try {
      logSupportExchange({ convId, businessId: b ? b.id : null, businessName: b ? b.businessName : null, userMessage: lastUser, reply, handoff });
    } catch (err) {
      console.error("[support-chat] log failed:", err.message);
    }
    res.json({ ok: true, reply, handoff, actions });
  } catch (err) {
    console.error("[support-chat] failed:", err.message);
    res.json({ ok: true, reply: "Sorry, I hit a problem answering that. Please email repanchorapp@gmail.com and Ben will help.", handoff: true, actions: [] });
  }
});

// Sends the conversation to Ben when the assistant can't resolve it.
app.post("/api/support-handoff", contactFormLimiter, async (req, res) => {
  try {
    const email = String((req.body && req.body.email) || "").trim().slice(0, 200);
    const note = String((req.body && req.body.message) || "").trim().slice(0, 2000);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ ok: false, error: "Please enter a valid email so Ben can reply." });
    }
    const recipient = process.env.CONTACT_RECIPIENT_EMAIL || process.env.OWNER_EMAIL;
    if (!recipient) {
      return res.status(500).json({ ok: false, error: "Please email repanchorapp@gmail.com directly." });
    }
    const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const transcript = sanitizeMessages(req.body && req.body.messages)
      .map((m) => `<p style="margin:0 0 8px;"><strong>${m.role === "user" ? "Customer" : "AI assistant"}:</strong> ${esc(m.content)}</p>`)
      .join("");
    const b = req.session && req.session.businessId ? getBusinessById(req.session.businessId) : null;
    const who = b ? `${esc(b.businessName)} (account ${esc(b.email)}, ${esc(b.subscriptionStatus)})` : "Not logged in";
    const html = `
      <p><strong>Support chat handed off to you</strong></p>
      <p><strong>Reply to:</strong> ${esc(email)}<br><strong>Account:</strong> ${who}</p>
      ${note ? `<p style="white-space:pre-wrap; background:#f5f5f2; padding:12px 14px; border-radius:8px;">${esc(note)}</p>` : ""}
      <p style="margin-top:16px;"><strong>Conversation so far</strong></p>${transcript || "<p>(no messages)</p>"}
    `;
    await sendEmail(recipient, `Support chat: ${b ? b.businessName : email}`, html, { footer: false });
    res.json({ ok: true });
  } catch (err) {
    console.error("[support-handoff] failed:", err.message);
    res.status(500).json({ ok: false, error: "Couldn't send that. Please email repanchorapp@gmail.com directly." });
  }
});

app.post("/api/signup", signupLimiter, async (req, res) => {
  try {
    if (isWaitlistMode()) {
      return res.status(403).json({ ok: false, waitlist: true, error: "We're not taking new accounts just yet. Please join the waitlist and we'll email you when your spot is ready." });
    }
    const { email, password, phone, businessName, plan, turnstileToken } = req.body || {};
    if (!isNonEmptyString(email) || !isNonEmptyString(password) || !isNonEmptyString(businessName)) {
      return res.status(400).json({ ok: false, error: "Email, password, and business name are all required." });
    }
    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 320) {
      return res.status(400).json({ ok: false, error: "That email address doesn't look right. Please check it and try again." });
    }
    if (password.length > 200 || businessName.trim().length > 200) {
      return res.status(400).json({ ok: false, error: "That's too long. Please shorten it and try again." });
    }
    if (phone != null && typeof phone !== "string") {
      return res.status(400).json({ ok: false, error: "Phone number must be text." });
    }
    if (password.length < 8) {
      return res.status(400).json({ ok: false, error: "Password must be at least 8 characters." });
    }
    const humanVerified = await verifyTurnstile(turnstileToken);
    if (!humanVerified) {
      return res.status(400).json({ ok: false, error: "Verification check failed. Please try again." });
    }
    const passwordHash = hashPassword(password);
    const business = createBusiness({ email: cleanEmail, passwordHash, businessName: businessName.trim(), phone, billingPlan: plan });
    try {
      await establishSession(req, {
        businessId: business.id,
        role: "owner",
        teamMemberId: null,
        sessionVersion: business.sessionVersion || 0
      });
    } catch (err) {
      console.error("[signup] Failed to start session:", err.message);
    }
    try {
      const checkoutUrl = await startCheckoutForBusiness(business);
      return res.json({ ok: true, checkoutUrl });
    } catch (err) {
      console.error("[signup] Stripe checkout failed after account creation:", err.message);
      return res.status(502).json({
        ok: false,
        accountCreated: true,
        error: "Your account was created, but checkout couldn't start. Please log in and try starting your trial again."
      });
    }
  } catch (err) {
    const message = err && err.message === "An account with this email already exists."
      ? err.message
      : "Couldn't create your account. Please try again.";
    if (message !== err.message) console.error("[signup] failed:", err.message);
    res.status(400).json({ ok: false, error: message });
  }
});

app.post("/api/login", loginLimiter, async (req, res) => {
  try {
    const email = req.body && req.body.email;
    const password = req.body && req.body.password;
    if (typeof email !== "string" || typeof password !== "string") {
      return res.status(401).json({ ok: false, error: "Invalid email or password." });
    }
    const business = getBusinessByEmail(email || "");
    if (business && verifyPassword(password || "", business.passwordHash)) {
      if (business.twoFactorEnabled) {
        // Don't fully log in yet - just remember who's pending until they
        // provide a valid code from their authenticator app.
        req.session.pending2faBusinessId = business.id;
        return res.json({ ok: true, requires2fa: true });
      }
      await establishSession(req, {
        businessId: business.id,
        role: "owner",
        teamMemberId: null,
        sessionVersion: business.sessionVersion || 0
      });
      return res.json({ ok: true });
    }

    const teamMatch = findTeamMemberByEmail(email || "");
    if (teamMatch && verifyPassword(password || "", teamMatch.member.passwordHash)) {
      // Staff use their own password. Owner 2FA still gates the owner login;
      // staff sessions never inherit owner or admin privileges.
      await establishSession(req, {
        businessId: teamMatch.business.id,
        role: "staff",
        teamMemberId: teamMatch.member.id,
        sessionVersion: teamMatch.member.sessionVersion || 0
      });
      return res.json({ ok: true });
    }

    return res.status(401).json({ ok: false, error: "Invalid email or password." });
  } catch (err) {
    return logAndFail(res, err, "[login]", "Couldn't log in. Please try again.");
  }
});

app.post("/api/login-2fa", loginLimiter, async (req, res) => {
  try {
    const code = req.body && req.body.code;
    const pendingId = req.session.pending2faBusinessId;
    if (!pendingId) {
      return res.status(400).json({ ok: false, error: "No pending login found. Please log in again." });
    }
    const business = getBusinessById(pendingId);
    if (!business || !business.twoFactorSecret) {
      return res.status(400).json({ ok: false, error: "Something went wrong. Please log in again." });
    }
    if (typeof code !== "string" || !verifyTotpCode(business.twoFactorSecret, code)) {
      return res.status(400).json({ ok: false, error: "Incorrect code. Please check your authenticator app and try again." });
    }
    await establishSession(req, {
      businessId: business.id,
      role: "owner",
      teamMemberId: null,
      sessionVersion: business.sessionVersion || 0
    });
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[login-2fa]", "Couldn't verify that code. Please try again.");
  }
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// Always responds ok:true regardless of whether the email exists, so a
// stranger can't use this to check which emails are registered.
app.post("/api/forgot-password", forgotPasswordLimiter, async (req, res) => {
  try {
    const email = req.body && req.body.email;
    if (typeof email !== "string") {
      return res.json({ ok: true });
    }
    const business = getBusinessByEmail(email || "");
    const resetUrlFor = (rawToken) => `${process.env.BASE_URL}/reset-password.html?token=${rawToken}`;
    const resetHtml = (resetUrl) => `
        <p>Someone requested a password reset for your RepAnchor account.</p>
        <p><a href="${resetUrl}">Click here to set a new password</a>. This link expires in 1 hour.</p>
        <p>If you didn't request this, you can safely ignore this email.</p>
      `;
    if (business && !business.isAdmin) {
      const { rawToken, tokenHash } = generateResetToken();
      const expiry = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1 hour
      setResetToken(business.id, tokenHash, expiry);
      await sendEmail(business.email, "Reset your RepAnchor password", resetHtml(resetUrlFor(rawToken))).catch((err) => {
        console.error("[forgot-password] Failed to send reset email:", err.message);
      });
    } else {
      const teamMatch = findTeamMemberByEmail(email || "");
      if (teamMatch) {
        const { rawToken, tokenHash } = generateResetToken();
        const expiry = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        setTeamMemberResetToken(teamMatch.business.id, teamMatch.member.id, tokenHash, expiry);
        await sendEmail(teamMatch.member.email, "Reset your RepAnchor password", resetHtml(resetUrlFor(rawToken))).catch((err) => {
          console.error("[forgot-password] Failed to send staff reset email:", err.message);
        });
      }
    }
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[forgot-password]");
  }
});

app.post("/api/reset-password", resetPasswordLimiter, (req, res) => {
  try {
    const token = req.body && req.body.token;
    const newPassword = req.body && req.body.newPassword;
    if (typeof token !== "string" || typeof newPassword !== "string" || !token || !newPassword) {
      return res.status(400).json({ ok: false, error: "Missing token or new password." });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ ok: false, error: "Password must be at least 8 characters." });
    }
    const tokenHash = hashResetToken(token);
    const business = getBusinessByResetTokenHash(tokenHash);
    if (business && business.resetTokenExpiry && new Date(business.resetTokenExpiry) >= new Date()) {
      updateBusiness(business.id, { passwordHash: hashPassword(newPassword) });
      clearResetToken(business.id);
      bumpBusinessSessionVersion(business.id);
      return res.json({ ok: true });
    }
    const teamMatch = findTeamMemberByResetTokenHash(tokenHash);
    if (teamMatch && teamMatch.member.resetTokenExpiry && new Date(teamMatch.member.resetTokenExpiry) >= new Date()) {
      updateTeamMemberPassword(teamMatch.business.id, teamMatch.member.id, hashPassword(newPassword));
      clearTeamMemberResetToken(teamMatch.business.id, teamMatch.member.id);
      bumpTeamMemberSessionVersion(teamMatch.business.id, teamMatch.member.id);
      return res.json({ ok: true });
    }
    return res.status(400).json({ ok: false, error: "This reset link is invalid or has expired. Please request a new one." });
  } catch (err) {
    return logAndFail(res, err, "[reset-password]");
  }
});

app.get("/api/session", (req, res) => {
  if (!req.session || !req.session.businessId) {
    return res.json({ ok: true, loggedIn: false });
  }
  const business = getBusinessById(req.session.businessId);
  if (!business) return res.json({ ok: true, loggedIn: false });
  res.json({
    ok: true,
    loggedIn: true,
    subscriptionStatus: business.subscriptionStatus,
    email: business.email
  });
});

app.get("/api/me", requireLogin, (req, res) => {
  res.json({
    ok: true,
    id: req.business.id,
    email: req.business.email,
    businessName: req.business.businessName,
    isAdmin: !!req.business.isAdmin && !req.isStaff,
    isStaff: req.isStaff,
    isImpersonating: req.isImpersonating,
    subscriptionStatus: req.business.subscriptionStatus,
    googleReconnectRequired: !!req.business.googleReconnectRequired,
    cancelAtPeriodEnd: !!req.business.cancelAtPeriodEnd,
    billingPlan: req.business.billingPlan || "monthly"
  });
});

app.get("/api/checkout-status", requireLogin, async (req, res) => {
  try {
    const sessionId = String(req.query.session_id || "");
    if (sessionId && process.env.STRIPE_SECRET_KEY) {
      const session = await retrieveCheckoutSession(sessionId);
      const ownerId = session.client_reference_id || session.metadata?.businessId;
      if (ownerId && ownerId !== req.business.id) {
        return res.status(403).json({ ok: false, error: "That checkout session doesn't belong to this account." });
      }
      if (checkoutSessionIsPaid(session)) {
        let subscription = null;
        try {
          subscription = await resolveCheckoutSubscription(session);
        } catch (err) {
          console.error(`[stripe] Could not load subscription for checkout-status ${session.id}:`, err.message);
        }
        const current = getBusinessById(req.business.id) || req.business;
        const decision = evaluateCheckoutActivation({ session, subscription, business: current });
        if (decision.activate) {
          await activateCheckoutForBusiness(req.business.id, session);
        } else {
          const freshBlocked = getBusinessById(req.business.id);
          return res.json({
            ok: true,
            subscriptionStatus: freshBlocked.subscriptionStatus,
            active: hasActiveAccess(freshBlocked),
            activated: false,
            reason: decision.reason
          });
        }
      }
    }
    const fresh = getBusinessById(req.business.id);
    res.json({
      ok: true,
      subscriptionStatus: fresh.subscriptionStatus,
      active: hasActiveAccess(fresh),
      activated: hasActiveAccess(fresh)
    });
  } catch (err) {
    const fresh = getBusinessById(req.business.id);
    res.json({
      ok: true,
      subscriptionStatus: fresh?.subscriptionStatus || req.business.subscriptionStatus,
      active: hasActiveAccess(fresh || req.business)
    });
  }
});

// Admin-only overview of every real customer account - lets you see who's
// active, trialing, or canceled at a glance without digging through Stripe.
app.get("/api/admin/businesses", requireLogin, requireAdmin, (req, res) => {
  const businesses = getAllBusinesses()
    .filter((b) => !b.isAdmin)
    .map((b) => ({
      id: b.id,
      businessName: b.businessName,
      email: b.email,
      billingPlan: b.billingPlan,
      subscriptionStatus: b.subscriptionStatus,
      googleConnected: !!b.googleTokens,
      lastSyncedAt: b.lastSyncedAt || null,
      createdAt: b.createdAt,
      teamMemberCount: (b.teamMembers || []).length
    }))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json({ ok: true, businesses });
});

app.get("/api/admin/ai-usage", requireLogin, requireAdmin, (req, res) => {
  res.json({ ok: true, usage: getAiUsage() });
});

app.get("/api/admin/support-chats", requireLogin, requireAdmin, (req, res) => {
  res.json({ ok: true, chats: listSupportChats(150) });
});

app.post("/api/admin/support-chats/clear", requireLogin, requireAdmin, (req, res) => {
  clearSupportChats();
  res.json({ ok: true });
});

app.get("/api/admin/backups", requireLogin, requireAdmin, (req, res) => {
  res.json({ ok: true, backups: listBackups() });
});

// Waitlist: see who's signed up, and flip waitlist mode on/off.
app.get("/api/admin/waitlist", requireLogin, requireAdmin, (req, res) => {
  res.json({ ok: true, waitlistMode: isWaitlistMode(), waitlist: listWaitlist() });
});

app.post("/api/admin/waitlist/mode", requireLogin, requireAdmin, (req, res) => {
  const enabled = req.body && req.body.enabled;
  if (typeof enabled !== "boolean") {
    return res.status(400).json({ ok: false, error: "Send enabled as true or false." });
  }
  setWaitlistMode(enabled);
  console.log(`[waitlist] Waitlist mode turned ${enabled ? "ON" : "OFF"} by admin.`);
  res.json({ ok: true, waitlistMode: enabled });
});

app.post("/api/admin/waitlist/:id/delete", requireLogin, requireAdmin, (req, res) => {
  removeFromWaitlist(req.params.id);
  res.json({ ok: true });
});

app.get("/api/admin/waitlist.csv", requireLogin, requireAdmin, (req, res) => {
  // Prefix cells that start with = + - @ so a spreadsheet can't treat a signup's text as a formula.
  const cell = (v) => {
    let t = String(v == null ? "" : v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return `"${t.replace(/"/g, '""')}"`;
  };
  const rows = [["Joined", "Business", "Email", "Phone"].map(cell).join(",")];
  for (const w of listWaitlist()) {
    rows.push([w.joinedAt, w.businessName, w.email, w.phone || ""].map(cell).join(","));
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="repanchor-waitlist.csv"');
  res.send(rows.join("\n"));
});

// A small reusable guard for every /api/admin/business/:id route below.
function requireAdminAndFindBusiness(req, res) {
  if (!req.business.isAdmin || req.isStaff) {
    res.status(403).json({ ok: false, error: "Admin access only." });
    return null;
  }
  const target = getBusinessById(req.params.id);
  if (!target || target.isAdmin) {
    res.status(404).json({ ok: false, error: "Business not found." });
    return null;
  }
  return target;
}

app.get("/api/admin/business/:id", requireLogin, (req, res) => {
  const target = requireAdminAndFindBusiness(req, res);
  if (!target) return;
  const reviews = getAllReviews(target.id);
  res.json({
    ok: true,
    business: {
      id: target.id,
      businessName: target.businessName,
      email: target.email,
      phone: target.phone,
      billingPlan: target.billingPlan,
      subscriptionStatus: target.subscriptionStatus,
      googleConnected: !!target.googleTokens,
      lastSyncedAt: target.lastSyncedAt,
      createdAt: target.createdAt,
      teamMembers: (target.teamMembers || []).map((t) => ({ email: t.email, invitedAt: t.invitedAt })),
      latestDigest: target.latestDigest,
      ratingHistory: target.ratingHistory || [],
      adminNotes: target.adminNotes || "",
      notifyUrgentReviews: target.notifyUrgentReviews !== false,
      digestFrequency: target.digestFrequency || "monthly"
    },
    reviews
  });
});

app.post("/api/admin/business/:id/notes", requireLogin, (req, res) => {
  const target = requireAdminAndFindBusiness(req, res);
  if (!target) return;
  updateBusiness(target.id, { adminNotes: (req.body.notes || "").slice(0, 5000) });
  res.json({ ok: true });
});

app.post("/api/admin/business/:id/impersonate", requireLogin, (req, res) => {
  const target = requireAdminAndFindBusiness(req, res);
  if (!target) return;
  req.session.impersonatingAdminId = req.business.id;
  req.session.businessId = target.id;
  req.session.role = "owner";
  req.session.teamMemberId = null;
  req.session.sessionVersion = target.sessionVersion || 0;
  res.json({ ok: true });
});

app.post("/api/admin/stop-impersonate", requireLogin, (req, res) => {
  const adminId = req.session.impersonatingAdminId;
  if (!adminId) {
    return res.status(400).json({ ok: false, error: "You're not currently viewing as another account." });
  }
  const admin = getBusinessById(adminId);
  req.session.businessId = adminId;
  req.session.role = "owner";
  req.session.teamMemberId = null;
  req.session.sessionVersion = admin ? (admin.sessionVersion || 0) : 0;
  delete req.session.impersonatingAdminId;
  res.json({ ok: true });
});

app.post("/api/admin/business/:id/sync", requireLogin, async (req, res) => {
  const target = requireAdminAndFindBusiness(req, res);
  if (!target) return;
  if (!target.googleTokens) {
    return res.status(400).json({ ok: false, error: "This business hasn't connected Google yet." });
  }
  try {
    await syncOneBusiness(target);
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[admin-sync]", "Couldn't sync that business right now.");
  }
});

app.post("/api/admin/business/:id/digest", requireLogin, async (req, res) => {
  const target = requireAdminAndFindBusiness(req, res);
  if (!target) return;
  try {
    await runDigestForBusiness(target);
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[admin-digest]", "Couldn't send that digest right now.");
  }
});

app.post("/api/admin/business/:id/status", requireLogin, (req, res) => {
  const target = requireAdminAndFindBusiness(req, res);
  if (!target) return;
  const { status } = req.body;
  if (!["active", "pending", "canceled"].includes(status)) {
    return res.status(400).json({ ok: false, error: "Status must be active, pending, or canceled." });
  }
  updateBusiness(target.id, { subscriptionStatus: status });
  res.json({ ok: true });
});

app.post("/api/admin/business/:id/delete", requireLogin, async (req, res) => {
  const target = requireAdminAndFindBusiness(req, res);
  if (!target) return;
  try {
    await cancelSubscriptionImmediately(target);
    deleteBusiness(target.id);
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[admin-delete]", "Couldn't delete that account right now.");
  }
});

// In case someone abandons the Stripe checkout page, this lets them restart it.
app.post("/api/create-checkout", requireLogin, requireOwner, async (req, res) => {
  try {
    if (isWaitlistMode() && !req.business.isAdmin) {
      return res.status(403).json({ ok: false, waitlist: true, error: "We're not starting new trials just yet. We'll email you as soon as your spot is ready." });
    }
    if (req.business.subscriptionStatus === "active" || req.business.subscriptionStatus === "past_due") {
      return res.status(400).json({ ok: false, error: "You already have an active subscription." });
    }
    const plan = req.body && req.body.plan;
    if (plan === "annual" || plan === "monthly") {
      updateBusiness(req.business.id, { billingPlan: plan });
      req.business.billingPlan = plan;
    }
    const checkoutUrl = await startCheckoutForBusiness(getBusinessById(req.business.id) || req.business);
    res.json({ ok: true, checkoutUrl });
  } catch (err) {
    if (err && err.code === "already_subscribed") {
      return res.status(400).json({ ok: false, error: err.message });
    }
    return logAndFail(res, err, "[checkout]", "Couldn't start checkout. Please try again.");
  }
});

// Sends a customer to Stripe's own hosted page to update payment info or
// cancel their subscription - no custom cancellation flow needed.
app.post("/api/create-portal-session", requireLogin, requireOwner, async (req, res) => {
  try {
    if (req.business.isAdmin) {
      return res.status(400).json({ ok: false, error: "Admin accounts don't have a billing subscription to manage." });
    }
    const portalUrl = await createPortalSession(req.business);
    res.json({ ok: true, portalUrl });
  } catch (err) {
    return logAndFail(res, err, "[portal]", "Couldn't open billing. Please try again.");
  }
});

// --- Cancellation, with an emailed 6-digit code required to confirm ---

app.post("/api/request-cancel", requireLogin, requireOwner, cancelCodeLimiter, async (req, res) => {
  try {
    const business = req.business;
    if (business.isAdmin) {
      return res.status(400).json({ ok: false, error: "Admin accounts don't have a subscription to cancel." });
    }
    if (!business.stripeSubscriptionId) {
      return res.status(400).json({ ok: false, error: "No active subscription found." });
    }
    const { rawCode, codeHash } = generateConfirmationCode();
    const expiry = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 minutes
    setCancelCode(business.id, codeHash, expiry);
    const html = `
      <p>You (or someone with access to your account) requested to cancel your RepAnchor subscription.</p>
      <p>Your confirmation code is:</p>
      <p style="font-size:28px; font-weight:700; letter-spacing:4px;">${rawCode}</p>
      <p>This code expires in 10 minutes. If you didn't request this, you can safely ignore this email - your
      subscription will not be canceled without this code.</p>
    `;
    await sendEmail(business.email, "Confirm your RepAnchor cancellation", html);
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[request-cancel]", "Couldn't send a cancellation code. Please try again.");
  }
});

app.post("/api/confirm-cancel", requireLogin, requireOwner, cancelCodeLimiter, async (req, res) => {
  try {
    const business = getBusinessById(req.business.id);
    const code = req.body && req.body.code;
    if (typeof code !== "string" || !code.trim()) {
      return res.status(400).json({ ok: false, error: "Please enter the code from your email." });
    }
    if (!business.cancelCodeHash || !business.cancelCodeExpiry || new Date(business.cancelCodeExpiry) < new Date()) {
      return res.status(400).json({ ok: false, error: "This code has expired. Please request a new one." });
    }
    if (!hashesEqual(hashConfirmationCode(code.trim()), business.cancelCodeHash)) {
      const attempts = recordCancelCodeFailure(business.id);
      if (attempts === 0) {
        return res.status(400).json({ ok: false, error: "Too many incorrect codes. Please request a new one." });
      }
      return res.status(400).json({ ok: false, error: "That code doesn't match. Please check your email and try again." });
    }
    const subscription = await cancelSubscriptionAtPeriodEnd(business);
    clearCancelCode(business.id);
    const periodEnd = subscription.current_period_end
      ? new Date(subscription.current_period_end * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
      : null;
    res.json({ ok: true, periodEnd });
  } catch (err) {
    return logAndFail(res, err, "[confirm-cancel]", "Couldn't confirm cancellation. Please try again.");
  }
});

// --- Automatic refunds: full refund within 24 hours of a charge ---

app.get("/api/refund-eligibility", requireLogin, requireOwner, async (req, res) => {
  try {
    const business = req.business;
    if (business.isAdmin || business.refundedAt) {
      return res.json({ ok: true, eligible: false });
    }
    const found = await getRefundableCharge(business);
    if (!found) return res.json({ ok: true, eligible: false });
    res.json({
      ok: true,
      eligible: true,
      amount: (found.charge.amount / 100).toFixed(2),
      hoursLeft: Math.max(1, Math.ceil(found.msLeft / (60 * 60 * 1000)))
    });
  } catch (err) {
    console.error("[refund] eligibility check failed:", err.message);
    res.json({ ok: true, eligible: false });
  }
});

app.post("/api/request-refund", requireLogin, requireOwner, refundLimiter, async (req, res) => {
  try {
    const business = req.business;
    if (business.isAdmin) {
      return res.status(400).json({ ok: false, error: "Admin accounts don't have a subscription to refund." });
    }
    if (business.refundedAt) {
      return res.status(400).json({ ok: false, error: "This account has already received a refund." });
    }
    const { password } = req.body;
    if (!password || !verifyPassword(password, business.passwordHash)) {
      return res.status(400).json({ ok: false, error: "Incorrect password." });
    }
    const charge = await withBusinessLock(business.id, () => refundLatestChargeAndCancel(business));
    const amount = (charge.amount / 100).toFixed(2);
    updateBusiness(business.id, {
      subscriptionStatus: "canceled",
      refundedAt: new Date().toISOString(),
      refundAmount: amount
    });
    console.log(`[refund] Refunded $${amount} to ${business.email} (charge ${charge.id})`);

    sendEmail(
      business.email,
      "Your RepAnchor refund is on its way",
      `<p>We've refunded <strong>$${amount}</strong> to your original payment method and ended your subscription.</p>
       <p>Your bank may take 5&ndash;10 business days to show it. You won't be charged again.</p>
       <p>If you have a moment, I'd really value hearing what wasn't right: just reply to this email. Thank you for trying RepAnchor.</p>
       <p>&mdash; Ben</p>`
    ).catch((err) => console.error("[refund] customer email failed:", err.message));

    const owner = process.env.CONTACT_RECIPIENT_EMAIL || process.env.OWNER_EMAIL;
    if (owner) {
      sendEmail(
        owner,
        `Refund issued: ${business.businessName}`,
        `<p>${business.businessName} (${business.email}) used the automatic 24-hour refund for $${amount}. Their subscription was canceled.</p>`,
        { footer: false }
      ).catch((err) => console.error("[refund] owner email failed:", err.message));
    }
    res.json({ ok: true, amount });
  } catch (err) {
    const known = err && /refund window/i.test(err.message || "");
    if (!known) console.error("[refund] failed:", err.message);
    return clientError(res, known ? 400 : 500, known ? err.message : "Couldn't process that refund. Please try again.");
  }
});

// --- Results report: numbers for the "Your results" page, computed from data on file ---
app.get("/api/report", requireLogin, (req, res) => {
  try {
    const fresh = getBusinessById(req.business.id);
    const frequency = fresh.digestFrequency === "weekly" ? "weekly" : "monthly";
    const days = frequency === "weekly" ? 7 : 30;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const label = frequency === "weekly" ? "Last 7 days" : "Last 30 days";
    res.json({
      ok: true,
      report: buildResultsReport(fresh, since, label),
      mentions: fresh.latestMentions || null,
      generatedAt: new Date().toISOString()
    });
  } catch (err) {
    return logAndFail(res, err, "[report]");
  }
});

// --- Local benchmark: how your rating compares to nearby restaurants ---
app.get("/api/benchmark", requireLogin, async (req, res) => {
  try {
    const business = getBusinessById(req.business.id);
    const area = (business.benchmarkArea || "").trim();
    if (!area) return res.json({ ok: true, configured: false });

    const history = business.ratingHistory || [];
    const latest = history[history.length - 1] || null;
    const yourRating = latest ? latest.avgRating : null;

    const apiKey = process.env.GOOGLE_PLACES_API_KEY;
    let cached = business.benchmarkCache;
    const stale =
      !cached || cached.area !== area || Date.now() - new Date(cached.fetchedAt).getTime() > BENCHMARK_CACHE_MS;

    if (stale) {
      if (!apiKey) return res.json({ ok: true, configured: true, available: false, area });
      try {
        const stats = computeBenchmarkStats(await fetchAreaPlaces(area, apiKey));
        cached = { area, fetchedAt: new Date().toISOString(), stats };
        updateBusiness(business.id, { benchmarkCache: cached });
      } catch (err) {
        console.error("[benchmark] lookup failed:", err.message);
        if (!cached || cached.area !== area) {
          return res.json({ ok: true, configured: true, available: false, area });
        }
        // otherwise fall back to the older cached numbers
      }
    }

    if (!cached.stats) return res.json({ ok: true, configured: true, available: true, area, enough: false });
    const { ratings, ...stats } = cached.stats;
    const comparison = compareToArea(cached.stats, yourRating);
    res.json({
      ok: true,
      configured: true,
      available: true,
      enough: true,
      area,
      yourRating,
      stats,
      comparison,
      fetchedAt: cached.fetchedAt
    });
  } catch (err) {
    return logAndFail(res, err, "[benchmark]");
  }
});

// --- Settings: business name, reply tone, phone number ---
app.get("/api/settings", requireLogin, (req, res) => {
  res.json({
    ok: true,
    businessName: req.business.businessName,
    replyTone: req.business.replyTone,
    phone: req.business.phone,
    email: req.business.email,
    notifyUrgentReviews: req.business.notifyUrgentReviews !== false,
    digestFrequency: req.business.digestFrequency === "weekly" ? "weekly" : "monthly",
    replySignOff: req.business.replySignOff || "",
    replyAlwaysUse: req.business.replyAlwaysUse || "",
    replyNeverUse: req.business.replyNeverUse || "",
    noCompensation: req.business.noCompensation !== false,
    approvalMode: req.business.approvalMode === "all" ? "all" : "auto",
    benchmarkArea: req.business.benchmarkArea || "",
    reviewLinkOverride: req.business.reviewLinkOverride || ""
  });
});

app.post("/api/settings", requireLogin, requireOwner, (req, res) => {
  try {
    const { businessName, replyTone, phone, notifyUrgentReviews, digestFrequency } = req.body || {};
    if (typeof businessName !== "string" || !businessName.trim()) {
      return res.status(400).json({ ok: false, error: "Business name can't be empty." });
    }
    const link = String(req.body.reviewLinkOverride || "").trim();
    if (link && !isSafeReviewUrl(link)) {
      return res.status(400).json({ ok: false, error: "That review link doesn't look right. Paste the link Google gives you (it should start with https://g.page or https://search.google.com)." });
    }
    updateBusiness(req.business.id, {
      settingsReviewedAt: req.business.settingsReviewedAt || new Date().toISOString(),
      reviewLinkOverride: link,
      businessName: businessName.trim(),
      replyTone: (replyTone || "warm and casual").trim(),
      phone: phone ? phone.trim() : null,
      notifyUrgentReviews: notifyUrgentReviews !== false,
      digestFrequency: digestFrequency === "weekly" ? "weekly" : "monthly",
      ...normalizeVoiceSettings(req.body),
      benchmarkArea: String(req.body.benchmarkArea || "").replace(/\s+/g, " ").trim().slice(0, 80)
    });
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[settings]");
  }
});

// Shows the owner what a reply would sound like with the style settings currently on the form (not saved yet).
const SAMPLE_REPLY_REVIEW = {
  starRating: "FIVE",
  comment: "Great food and our server was so friendly. The portions were generous and we were in and out quickly. We'll be back!"
};
app.post("/api/settings/preview-reply", requireLogin, requireOwner, replyPreviewLimiter, async (req, res) => {
  try {
    const tone = String(req.body.replyTone || "warm and casual").trim().slice(0, 60) || "warm and casual";
    const name = String(req.body.businessName || req.business.businessName || "your restaurant").trim().slice(0, 80);
    const voice = normalizeVoiceSettings(req.body);
    const reply = await draftAutoPostReply(SAMPLE_REPLY_REVIEW, name, tone, voice);
    res.json({ ok: true, sampleReview: SAMPLE_REPLY_REVIEW.comment, reply });
  } catch (err) {
    console.error("[preview-reply]", err.message);
    res.status(500).json({ ok: false, error: "Couldn't write a sample reply right now. Please try again in a moment." });
  }
});

// --- Competitor tracking (Google Places). Only place IDs are stored; names and ratings are fetched live. ---
app.get("/api/competitors", requireLogin, async (req, res) => {
  try {
    const apiKey = process.env.GOOGLE_PLACES_API_KEY;
    const ids = Array.isArray(req.business.competitorPlaceIds) ? req.business.competitorPlaceIds : [];
    const history = req.business.ratingHistory || [];
    const latest = history[history.length - 1] || null;
    if (!apiKey) return res.json({ ok: true, available: false, max: MAX_COMPETITORS, competitors: [], yourRating: latest ? latest.avgRating : null });
    const competitors = await Promise.all(ids.map(async (placeId) => {
      try { return await fetchPlace(placeId, apiKey); }
      catch { return { placeId, name: "Unavailable right now", address: "", rating: null, count: null }; }
    }));
    res.json({ ok: true, available: true, max: MAX_COMPETITORS, competitors, yourRating: latest ? latest.avgRating : null });
  } catch (err) {
    return logAndFail(res, err, "[competitors]");
  }
});

app.post("/api/competitors/search", requireLogin, requireOwner, requireActive, competitorSearchLimiter, async (req, res) => {
  try {
    const apiKey = process.env.GOOGLE_PLACES_API_KEY;
    if (!apiKey) return res.status(400).json({ ok: false, error: "Competitor lookup isn't switched on yet." });
    const query = String(req.body.query || "").trim();
    if (query.length < 2) return res.status(400).json({ ok: false, error: "Type the restaurant's name." });
    const results = await searchCompetitors(query, (req.business.benchmarkArea || "").trim(), apiKey);
    res.json({ ok: true, results });
  } catch (err) {
    console.error("[competitors] search failed:", err.message);
    res.status(500).json({ ok: false, error: "Couldn't search right now. Please try again in a moment." });
  }
});

app.post("/api/competitors/add", requireLogin, requireOwner, requireActive, async (req, res) => {
  const placeId = String((req.body && req.body.placeId) || "");
  if (!isValidPlaceId(placeId)) return res.status(400).json({ ok: false, error: "That restaurant couldn't be added." });
  try {
    const result = await withBusinessLock(req.business.id, () => {
      const fresh = getBusinessById(req.business.id);
      const ids = Array.isArray(fresh.competitorPlaceIds) ? fresh.competitorPlaceIds : [];
      if (ids.includes(placeId)) return { ok: true };
      if (ids.length >= MAX_COMPETITORS) return { ok: false, error: `You can track up to ${MAX_COMPETITORS} restaurants. Remove one first.` };
      updateBusiness(fresh.id, { competitorPlaceIds: [...ids, placeId] });
      return { ok: true };
    });
    if (!result.ok) return res.status(400).json(result);
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[competitors-add]");
  }
});

app.post("/api/competitors/remove", requireLogin, requireOwner, async (req, res) => {
  const placeId = String((req.body && req.body.placeId) || "");
  try {
    await withBusinessLock(req.business.id, () => {
      const fresh = getBusinessById(req.business.id);
      const ids = Array.isArray(fresh.competitorPlaceIds) ? fresh.competitorPlaceIds : [];
      updateBusiness(fresh.id, { competitorPlaceIds: ids.filter((x) => x !== placeId) });
    });
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[competitors-remove]");
  }
});

// --- Team members: additional logins that can approve replies but can't ---
// --- touch billing, settings, or delete the account. Owner-only to manage. ---
app.get("/api/team", requireLogin, requireOwner, (req, res) => {
  const members = getTeamMembers(req.business.id).map((t) => ({
    id: t.id,
    email: t.email,
    invitedAt: t.invitedAt
  }));
  res.json({ ok: true, members });
});

app.post("/api/team/invite", requireLogin, requireOwner, signupLimiter, (req, res) => {
  try {
    if (req.business.isAdmin) {
      return res.status(400).json({ ok: false, error: "The admin account can't invite team members." });
    }
    const email = req.body && req.body.email;
    const password = req.body && req.body.password;
    if (!isNonEmptyString(email) || typeof password !== "string" || !password) {
      return res.status(400).json({ ok: false, error: "Email and password are both required." });
    }
    if (password.length < 8) {
      return res.status(400).json({ ok: false, error: "Password must be at least 8 characters." });
    }
    const member = addTeamMember(req.business.id, { email: email.trim(), passwordHash: hashPassword(password) });
    res.json({ ok: true, member: { id: member.id, email: member.email, invitedAt: member.invitedAt } });
  } catch (err) {
    const known = err && err.message === "An account with this email already exists.";
    if (!known) console.error("[team-invite]", err.message);
    res.status(400).json({ ok: false, error: known ? err.message : "Couldn't invite that team member." });
  }
});

app.post("/api/team/remove", requireLogin, requireOwner, (req, res) => {
  try {
    const { teamMemberId } = req.body;
    if (!teamMemberId) {
      return res.status(400).json({ ok: false, error: "Missing teamMemberId." });
    }
    removeTeamMember(req.business.id, teamMemberId);
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[team-remove]");
  }
});

app.post("/api/change-password", requireLogin, loginLimiter, (req, res) => {
  try {
    if (req.business.isAdmin) {
      return res.status(400).json({ ok: false, error: "The admin account's password is set via environment variables, not changeable here." });
    }
    const currentPassword = req.body && req.body.currentPassword;
    const newPassword = req.body && req.body.newPassword;
    if (typeof currentPassword !== "string" || typeof newPassword !== "string" || !currentPassword || !newPassword) {
      return res.status(400).json({ ok: false, error: "Please fill in both fields." });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ ok: false, error: "New password must be at least 8 characters." });
    }

    if (req.isStaff) {
      const member = getTeamMembers(req.business.id).find((t) => t.id === req.teamMemberId);
      if (!member || !verifyPassword(currentPassword, member.passwordHash)) {
        return res.status(400).json({ ok: false, error: "Current password is incorrect." });
      }
      updateTeamMemberPassword(req.business.id, req.teamMemberId, hashPassword(newPassword));
      req.session.sessionVersion = bumpTeamMemberSessionVersion(req.business.id, req.teamMemberId);
    } else {
      if (!verifyPassword(currentPassword, req.business.passwordHash)) {
        return res.status(400).json({ ok: false, error: "Current password is incorrect." });
      }
      updateBusiness(req.business.id, { passwordHash: hashPassword(newPassword) });
      req.session.sessionVersion = bumpBusinessSessionVersion(req.business.id);
    }
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[change-password]");
  }
});

// --- Two-factor authentication ---

app.get("/api/2fa/status", requireLogin, (req, res) => {
  res.json({ ok: true, enabled: !!req.business.twoFactorEnabled });
});

app.post("/api/2fa/setup", requireLogin, requireOwner, async (req, res) => {
  if (req.business.isAdmin) {
    return res.status(400).json({ ok: false, error: "The admin account can't set up 2FA here." });
  }
  try {
    const secret = generateTotpSecret();
    updateBusiness(req.business.id, { twoFactorPendingSecret: secret });
    const otpauthUri = buildOtpauthUri(secret, req.business.email);
    const QRCode = (await import("qrcode")).default;
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, { width: 180, margin: 1, errorCorrectionLevel: "M" });
    res.json({ ok: true, secret, qrDataUrl });
  } catch (err) {
    return logAndFail(res, err, "[2fa-setup]", "Couldn't start two-factor setup. Please try again.");
  }
});

app.post("/api/2fa/confirm", requireLogin, requireOwner, twoFactorConfirmLimiter, (req, res) => {
  const code = req.body && req.body.code;
  const pendingSecret = req.business.twoFactorPendingSecret;
  if (!pendingSecret) {
    return res.status(400).json({ ok: false, error: "No 2FA setup in progress. Please start over." });
  }
  if (typeof code !== "string" || !verifyTotpCode(pendingSecret, code)) {
    return res.status(400).json({ ok: false, error: "That code doesn't match. Check your authenticator app and try again." });
  }
  updateBusiness(req.business.id, {
    twoFactorSecret: pendingSecret,
    twoFactorPendingSecret: null,
    twoFactorEnabled: true
  });
  res.json({ ok: true });
});

app.post("/api/2fa/disable", requireLogin, requireOwner, (req, res) => {
  const { password } = req.body;
  if (!password || !verifyPassword(password, req.business.passwordHash)) {
    return res.status(400).json({ ok: false, error: "Incorrect password." });
  }
  updateBusiness(req.business.id, {
    twoFactorSecret: null,
    twoFactorPendingSecret: null,
    twoFactorEnabled: false
  });
  res.json({ ok: true });
});

app.post("/api/delete-account", requireLogin, requireOwner, async (req, res) => {
  try {
    if (req.business.isAdmin) {
      return res.status(400).json({ ok: false, error: "The admin account can't be deleted - it's recreated automatically from your environment variables." });
    }
    const { password } = req.body;
    if (!password || !verifyPassword(password, req.business.passwordHash)) {
      return res.status(400).json({ ok: false, error: "Incorrect password." });
    }
    await cancelSubscriptionImmediately(req.business);
    deleteBusiness(req.business.id);
    req.session.destroy(() => {});
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[delete-account]", "Couldn't delete the account. Please try again.");
  }
});

// Lets an account owner download a copy of their own data (privacy: data access).
// Secrets - password hashes, tokens, 2FA secrets, Stripe and Google credentials - are never included.
app.get("/api/export-data", requireLogin, requireOwner, (req, res) => {
  try {
    const b = req.business;
    const reviews = Object.values(b.reviews || {});
    const exportData = {
      exportedAt: new Date().toISOString(),
      account: {
        email: b.email,
        businessName: b.businessName,
        phone: b.phone || null,
        replyTone: b.replyTone,
        createdAt: b.createdAt,
        billingPlan: b.billingPlan,
        subscriptionStatus: b.subscriptionStatus,
        notifyUrgentReviews: b.notifyUrgentReviews,
        digestFrequency: b.digestFrequency,
        replySignOff: b.replySignOff || "",
        approvalMode: b.approvalMode || "auto",
        twoFactorEnabled: !!b.twoFactorEnabled,
        googleConnected: !!b.googleTokens,
        lastSyncedAt: b.lastSyncedAt || null
      },
      teamMembers: (b.teamMembers || []).map((t) => ({ email: t.email, invitedAt: t.invitedAt })),
      reviews,
      ratingHistory: b.ratingHistory || [],
      themeHistory: b.themeHistory || [],
      latestDigest: b.latestDigest || null
    };
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", 'attachment; filename="repanchor-data.json"');
    res.send(JSON.stringify(exportData, null, 2));
  } catch (err) {
    return logAndFail(res, err, "[export-data]");
  }
});

// --- Public embeddable rating badge - no login required, minimal data exposed ---
app.get("/api/public/badge/:businessId", (req, res) => {
  const business = getBusinessById(req.params.businessId);
  // The demo settings page previews the badge for the made-up demo restaurant.
  if (req.params.businessId === "demo") {
    return res.json({ ok: true, businessName: "Demo Restaurant", avgRating: 4.6, reviewCount: 27 });
  }
  if (!business) {
    return res.status(404).json({ ok: false, error: "Not found." });
  }
  const history = business.ratingHistory || [];
  const latest = history[history.length - 1] || null;
  res.json({
    ok: true,
    businessName: business.businessName,
    avgRating: latest ? latest.avgRating : null,
    reviewCount: latest ? latest.reviewCount : null
  });
});

// --- Locations: owners with more than one Google location choose which ones RepAnchor manages ---
app.get("/api/locations", requireLogin, (req, res) => {
  const all = Array.isArray(req.business.locations) ? req.business.locations : [];
  const chosen = new Set(getSyncLocations(req.business).map((l) => l.locationId));
  res.json({
    ok: true,
    connected: !!req.business.googleTokens,
    locations: all.map((l) => ({ locationId: l.locationId, title: l.title, selected: chosen.has(l.locationId) }))
  });
});

app.post("/api/locations", requireLogin, requireOwner, (req, res) => {
  const all = Array.isArray(req.business.locations) ? req.business.locations : [];
  const ids = Array.isArray(req.body.selectedLocationIds) ? req.body.selectedLocationIds.map(String) : [];
  const valid = ids.filter((id) => all.some((l) => l.locationId === id));
  if (valid.length === 0) {
    return res.status(400).json({ ok: false, error: "Pick at least one location." });
  }
  const primary = all.find((l) => l.locationId === valid[0]);
  updateBusiness(req.business.id, {
    selectedLocationIds: valid.length === all.length ? null : valid,
    accountId: primary.accountId,
    locationId: primary.locationId,
    locationTitle: primary.title
  });
  res.json({ ok: true });
});

// Re-reads the list from Google, e.g. after the owner adds a new location.
app.post("/api/locations/refresh", requireLogin, requireOwner, async (req, res) => {
  try {
    const result = await withBusinessLock(req.business.id, async () => {
      const business = getBusinessById(req.business.id);
      if (!business || !business.googleTokens) {
        const err = new Error("Connect Google first.");
        err.status = 400;
        throw err;
      }
      const accessToken = await getValidAccessToken(business.googleTokens, (tokens) =>
        updateBusiness(business.id, { googleTokens: { ...business.googleTokens, ...tokens, refresh_token: tokens.refresh_token || business.googleTokens.refresh_token } })
      );
      const locations = await listAllLocations(accessToken);
      updateBusiness(business.id, { locations, googleReconnectRequired: false });
      return locations.length;
    });
    res.json({ ok: true, count: result });
  } catch (err) {
    if (err && err.status === 400) return res.status(400).json({ ok: false, error: err.message });
    if (isGoogleReconnectError(err)) {
      await markGoogleReconnectRequired(req.business);
      return res.status(401).json({ ok: false, error: "Google needs to be reconnected. Open the dashboard and connect Google again." });
    }
    return logAndFail(res, err, "[locations-refresh]", "Couldn't refresh locations. Please try again.");
  }
});

// --- "Get more reviews": a short link + QR code that sends customers straight to the Google review box ---
function publicBaseUrl(req) {
  return getSiteUrl(req);
}

app.get("/api/review-link", requireLogin, async (req, res) => {
  const business = req.business;
  const googleUrl = getReviewUrl(business);
  const shortUrl = `${publicBaseUrl(req)}/r/${business.id}`;
  let qrSvg = null;
  if (googleUrl) {
    try {
      const QRCode = (await import("qrcode")).default;
      qrSvg = await QRCode.toString(shortUrl, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
    } catch (err) {
      console.error("[review-link] QR generation failed (is the 'qrcode' package installed?):", err.message);
    }
  }
  res.json({
    ok: true,
    businessName: business.businessName,
    hasLink: !!googleUrl,
    shortUrl,
    qrSvg,
    scans: business.reviewLinkScans || 0,
    connected: !!business.googleTokens
  });
});

// Sample review links from the public demo should land on the demo dashboard,
// not a 404. Keep this ahead of /r/:id so "demo" is never treated as a business id.
app.get("/r/demo", (req, res) => {
  res.redirect(302, "/demo");
});

// Public: this is what the QR code points at. Counts the scan, then sends the customer to Google.
app.get("/r/:id", (req, res) => {
  if (String(req.params.id) === "demo") {
    return res.redirect(302, "/demo");
  }
  const business = getBusinessById(String(req.params.id));
  const url = business ? getReviewUrl(business) : null;
  if (!url) {
    return res.status(404).send("Sorry, this review link isn't available right now.");
  }
  try {
    updateBusiness(business.id, { reviewLinkScans: (business.reviewLinkScans || 0) + 1 });
  } catch (err) {
    console.error("[review-link] scan count failed:", err.message);
  }
  res.redirect(302, url);
});

// --- Google connection, scoped to whoever is logged in ---
app.get("/auth/google", requireLogin, requireOwner, (req, res) => {
  const state = crypto.randomBytes(24).toString("hex");
  req.session.googleOAuthState = state;
  req.session.save((err) => {
    if (err) {
      console.error("[google] Failed to save OAuth state:", err.message);
      return res.redirect("/?google=error");
    }
    res.redirect(getGoogleAuthUrl(state));
  });
});

app.get("/auth/google/callback", requireLogin, requireOwner, async (req, res) => {
  try {
    if (req.query.error) {
      const denied = String(req.query.error) === "access_denied";
      return res.redirect(denied ? "/?google=denied" : "/?google=error");
    }
    const { code, state } = req.query;
    const expectedState = req.session.googleOAuthState;
    delete req.session.googleOAuthState;
    if (!expectedState || typeof state !== "string" || state.length !== expectedState.length || !hashesEqual(state, expectedState)) {
      return res.redirect("/?google=expired");
    }
    if (!code) return res.redirect("/?google=error");
    const tokens = await exchangeCodeForTokens(code);
    await withBusinessLock(req.business.id, async () => {
      const business = getBusinessById(req.business.id) || req.business;
      if (!tokens.refresh_token && business.googleTokens && business.googleTokens.refresh_token) {
        tokens.refresh_token = business.googleTokens.refresh_token;
      }
      const locations = await listAllLocations(tokens.access_token);
      // If they're reconnecting, keep whichever locations they'd already chosen.
      const prevSel = Array.isArray(business.selectedLocationIds) ? business.selectedLocationIds : null;
      const keep = prevSel ? prevSel.filter((id) => locations.some((l) => l.locationId === id)) : null;
      const selectedLocationIds = keep && keep.length ? keep : null; // null = all locations
      const primary = locations.find((l) => !selectedLocationIds || selectedLocationIds.includes(l.locationId)) || locations[0];
      updateBusiness(business.id, {
        googleTokens: tokens,
        locations,
        selectedLocationIds,
        accountId: primary.accountId,
        locationId: primary.locationId,
        locationTitle: primary.title,
        googleConnectedAt: business.googleConnectedAt || new Date().toISOString(),
        googleAccessPending: false,
        googleReconnectRequired: false,
        googleReconnectEmailSentAt: null
      });
      console.log(`Connected Google Business Profile for: ${primary.title} (${locations.length} location${locations.length === 1 ? "" : "s"})`);
    });
    res.redirect("/?connected=1");
  } catch (err) {
    console.error("Google auth callback failed:", err.message);
    if (/No locations found/i.test(err.message)) {
      return res.redirect("/?google=nolocations");
    }
    // Until Google approves our Business Profile API access, every call fails with a zero quota (429) or a
    // permission/not-enabled error. Show a friendly page and note it on the account instead of the raw error.
    if (/\(429\)|RESOURCE_EXHAUSTED|RATE_LIMIT_EXCEEDED|\(403\)|PERMISSION_DENIED|has not been used in project/i.test(err.message)) {
      try { updateBusiness(req.business.id, { googleAccessPending: true, googleAccessPendingAt: new Date().toISOString() }); } catch (e) { console.error("[google-pending] note failed:", e.message); }
      return res.redirect("/google-pending");
    }
    res.redirect("/?google=error");
  }
});

// --- Dashboard data ---
app.get("/api/reviews", requireLogin, (req, res) => {
  res.json(getAllReviews(req.business.id));
});

app.get("/api/reviews-csv", requireLogin, (req, res) => {
  const reviews = getAllReviews(req.business.id);
  const starValue = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

  const escapeCsv = (val) => {
    let str = String(val === undefined || val === null ? "" : val);
    if (/^[=+\-@\t\r]/.test(str)) str = "'" + str;
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const header = ["Date", "Reviewer", "Stars", "Review", "Status", "Reply"];
  const rows = reviews.map((r) => [
    r.createTime ? new Date(r.createTime).toLocaleDateString("en-US") : "",
    r.reviewer || "",
    starValue[r.starRating] || "",
    r.comment || "",
    r.status === "posted" ? "Auto-posted" : r.status === "pending_approval" ? "Needs approval" : r.status || "",
    r.postedReply || (r.draftReplies && r.draftReplies[0]) || ""
  ]);

  const brandingLine = [`${req.business.businessName} reviews - exported from RepAnchor on ${new Date().toLocaleDateString("en-US")}`];
  const csv = [brandingLine, [], header, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="${req.business.businessName.replace(/[^a-z0-9]/gi, "_")}_reviews.csv"`);
  res.send(csv);
});

app.get("/api/status", requireLogin, (req, res) => {
  res.json({
    googleConnected: !!req.business.googleTokens,
    locationId: req.business.locationId || null,
    locationCount: getSyncLocations(req.business).length,
    subscriptionStatus: req.business.subscriptionStatus,
    isAdmin: !!req.business.isAdmin && !req.isStaff,
    businessName: req.business.businessName,
    lastSyncedAt: req.business.lastSyncedAt || null,
    settingsReviewed: !!req.business.settingsReviewedAt,
    googleReconnectRequired: !!req.business.googleReconnectRequired,
    googleAccessPending: !!req.business.googleAccessPending,
    cancelAtPeriodEnd: !!req.business.cancelAtPeriodEnd
  });
});

app.post("/api/sync-now", requireLogin, requireActive, async (req, res) => {
  try {
    await syncOneBusiness(req.business);
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[sync-now]", "Couldn't check for new reviews right now.");
  }
});

app.post("/api/digest-now", requireLogin, requireActive, async (req, res) => {
  try {
    await runDigestForBusiness(req.business);
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[digest-now]", "Couldn't send the digest right now.");
  }
});

app.post("/api/post-reply", requireLogin, requireActive, async (req, res) => {
  try {
    const { reviewId, replyText } = req.body;
    if (!reviewId || !replyText) {
      return res.status(400).json({ ok: false, error: "Missing reviewId or replyText." });
    }
    await withBusinessLock(req.business.id, async () => {
      const business = getBusinessById(req.business.id);
      if (!business.googleTokens || !business.accountId || !business.locationId) {
        const err = new Error("Google not connected.");
        err.status = 400;
        throw err;
      }
      const stored = business.reviews[reviewId];
      if (stored && stored.postedBy === "google" && stored.postedReply) {
        const err = new Error("This review already has a reply on Google. RepAnchor will not overwrite it.");
        err.status = 409;
        throw err;
      }
      const accessToken = await getValidAccessToken(business.googleTokens, (tokens) =>
        updateBusiness(business.id, { googleTokens: { ...business.googleTokens, ...tokens, refresh_token: tokens.refresh_token || business.googleTokens.refresh_token } })
      );
      // Reply on the location the review actually belongs to (matters for multi-location owners).
      const target = locationForReview(business, stored);
      await postApprovedReply(accessToken, target.accountId, target.locationId, business.id, reviewId, replyText);
    });
    res.json({ ok: true });
  } catch (err) {
    if (err && (err.status === 400 || err.status === 409 || err.code === "google_reply_exists")) {
      if (err.code === "google_reply_exists" && err.liveReview) {
        upsertReview(req.business.id, {
          reviewId: req.body.reviewId,
          status: "posted",
          postedReply: err.existingReply,
          postedBy: "google",
          reviewReply: err.liveReview.reviewReply || null
        });
      }
      return res.status(err.status || 409).json({ ok: false, error: err.message });
    }
    if (isGoogleReconnectError(err)) {
      await markGoogleReconnectRequired(req.business);
      return res.status(401).json({ ok: false, error: "Google needs to be reconnected. Open the dashboard and connect Google again." });
    }
    return logAndFail(res, err, "[post-reply]", "Couldn't post that reply. Please try again.");
  }
});

// --- Preview / simulation: generates a realistic month of reviews for your ---
// --- own business name and runs them through the real reply/digest logic. ---
app.post("/api/run-simulation", requireLogin, previewLimiter, requireActive, async (req, res) => {
  try {
    const result = await withBusinessLock(req.business.id, () => runSimulationUnlocked(req.business));
    res.json(result);
  } catch (err) {
    return logAndFail(res, err, "[run-simulation]", "Couldn't run the preview right now. Please try again.");
  }
});

async function runSimulationUnlocked(business) {
    const bizName = business.businessName;
    const tone = business.replyTone;

    clearDemoReviews(business.id);
    clearDemoRatingHistory(business.id);
    clearDemoThemeHistory(business.id);
    // Admin preview runs use a random star mix so the rating trend chart actually moves;
    // customers keep the fixed, realistic mix.
    const sampleReviews = await generateSampleReviews(bizName, business.isAdmin ? randomStarPlan(8) : null);

    // Draft every review's reply concurrently instead of one at a time -
    // this is the difference between ~40 seconds and ~5 seconds, and avoids
    // the request timing out partway through.
    const replyPromises = sampleReviews.map(async (sample, i) => {
      const starRating = STAR_MAP[sample.stars];
      const reviewId = `demo-${Date.now()}-${i}`;
      const fakeReview = { comment: sample.comment, starRating };

      const decision = decideAutoPost(business, fakeReview);
      if (decision.auto) {
        const reply = await draftAutoPostReply(fakeReview, bizName, tone, business);
        return { kind: "posted", reviewId, sample, starRating, reply };
      } else {
        const [opt1, opt2] = await draftReply(fakeReview, bizName, tone, business);
        return { kind: "pending", reviewId, sample, starRating, opt1, opt2, heldReason: decision.reason };
      }
    });

    const shapedForDigest = sampleReviews.map((s) => ({ comment: s.comment, starRating: STAR_MAP[s.stars] }));

    // Draft all the replies concurrently first, then run the digest and
    // themes afterward - keeps peak simultaneous API calls lower, which
    // makes occasional empty/overloaded responses less likely.
    const replyResults = await Promise.all(replyPromises);
    const [digest, themes, mentions] = await Promise.all([
      buildDigest(shapedForDigest, bizName),
      // Themes are a nice-to-have: if they fail, still finish the preview without them.
      extractThemes(shapedForDigest, bizName).catch((err) => {
        console.error("[run-simulation] theme extraction failed, continuing without themes:", err.message);
        return [];
      }),
      extractMentions(shapedForDigest, bizName).catch((err) => {
        console.error("[run-simulation] shout-outs failed, continuing without them:", err.message);
        return null;
      })
    ]);

    let autoPosted = 0;
    let drafted = 0;
    let starSum = 0;

    for (const result of replyResults) {
      starSum += result.sample.stars;
      if (result.kind === "posted") {
        upsertReview(business.id, {
          reviewId: result.reviewId,
          reviewer: result.sample.reviewer,
          comment: result.sample.comment,
          starRating: result.starRating,
          createTime: new Date().toISOString(),
          status: "posted",
          postedReply: result.reply,
          postedAt: new Date().toISOString(),
          postedBy: "auto",
          isDemo: true
        });
        autoPosted++;
      } else {
        upsertReview(business.id, {
          reviewId: result.reviewId,
          reviewer: result.sample.reviewer,
          comment: result.sample.comment,
          starRating: result.starRating,
          createTime: new Date().toISOString(),
          status: "pending_approval",
          draftReplies: [result.opt1, result.opt2],
          draftedAt: new Date().toISOString(),
          heldReason: result.heldReason || null,
          isDemo: true
        });
        drafted++;
        // Preview reviews are sample data - never send a real urgent-review email for them.
      }
    }

    updateBusiness(business.id, { lastSyncedAt: new Date().toISOString() });

    const avgRating = Math.round((starSum / sampleReviews.length) * 10) / 10;

    const existingHistory = getBusinessById(business.id).ratingHistory || [];
    const previewCount = existingHistory.filter((h) => h.isDemo).length;
    const nextLabel = `Preview ${previewCount + 1}`;
    appendRatingSnapshot(business.id, {
      label: nextLabel,
      avgRating,
      reviewCount: sampleReviews.length,
      date: new Date().toISOString(),
      isDemo: true
    });
    appendThemeSnapshot(business.id, {
      label: nextLabel,
      themes,
      date: new Date().toISOString(),
      isDemo: true
    });
    updateBusiness(business.id, {
      latestDigest: digest,
      latestDigestIsDemo: true,
      latestMentions: mentions ? { ...mentions, label: nextLabel, date: new Date().toISOString(), isDemo: true } : null
    });

    return {
      ok: true,
      businessName: bizName,
      avgRating,
      reviewCount: sampleReviews.length,
      digest,
      autoPosted,
      drafted
    };
}

app.post("/api/demo-post-reply", requireLogin, requireActive, (req, res) => {
  try {
    const reviewId = req.body && req.body.reviewId;
    const replyText = req.body && req.body.replyText;
    if (typeof reviewId !== "string" || typeof replyText !== "string" || !reviewId || !replyText) {
      return res.status(400).json({ ok: false, error: "Missing reviewId or replyText." });
    }
    const fresh = getBusinessById(req.business.id);
    const existing = fresh && fresh.reviews ? fresh.reviews[reviewId] : null;
    if (!existing || existing.isDemo !== true) {
      return res.status(400).json({ ok: false, error: "That preview review couldn't be updated." });
    }
    upsertReview(req.business.id, {
      reviewId,
      status: "posted",
      postedReply: replyText,
      postedAt: new Date().toISOString(),
      postedBy: "owner",
      isDemo: true
    });
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[demo-post-reply]");
  }
});

app.get("/api/rating-history", requireLogin, (req, res) => {
  const fresh = getBusinessById(req.business.id);
  res.json({
    ok: true,
    history: fresh.ratingHistory || [],
    themeHistory: fresh.themeHistory || [],
    latestDigest: fresh.latestDigest || null,
    latestMentions: fresh.latestMentions || null
  });
});

// A "wrapped"-style recap computed entirely from data already on file - no
// extra AI calls needed. Available once there's at least 2 periods of
// history to compare; genuinely "yearly" once 12+ exist.
app.get("/api/recap", requireLogin, (req, res) => {
  const history = req.business.ratingHistory || [];
  if (history.length < 2) {
    return res.json({ ok: true, available: false });
  }

  const first = history[0];
  const latest = history[history.length - 1];
  const best = history.reduce((a, b) => (b.avgRating > a.avgRating ? b : a));
  const totalReviews = history.reduce((sum, h) => sum + (h.reviewCount || 0), 0);
  const ratingChange = Math.round((latest.avgRating - first.avgRating) * 10) / 10;

  res.json({
    ok: true,
    available: true,
    isFullYear: history.length >= 12,
    periodCount: history.length,
    firstLabel: first.label,
    latestLabel: latest.label,
    firstRating: first.avgRating,
    latestRating: latest.avgRating,
    ratingChange,
    bestLabel: best.label,
    bestRating: best.avgRating,
    totalReviews
  });
});

// Generates a clean, downloadable PDF version of the latest monthly digest.
app.get("/api/digest-pdf", requireLogin, (req, res) => {
  const business = req.business;
  if (!business.latestDigest) {
    return res.status(404).json({ ok: false, error: "No digest available yet - run a preview or wait for your first monthly digest." });
  }

  const history = business.ratingHistory || [];
  const latest = history[history.length - 1] || null;
  const monthLabel = latest ? latest.label : new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${business.businessName.replace(/[^a-z0-9]/gi, "_")}_digest.pdf"`);

  const doc = new PDFDocument({ margin: 0, size: "A4" });
  doc.pipe(res);

  const pageWidth = doc.page.width;
  const marginX = 56;
  const navy = "#14213D";
  const gold = "#E8A33D";
  const teal = "#0F6E56";
  const coral = "#993C1D";
  const muted = "#6B7280";

  // --- Navy letterhead band ---
  const bandHeight = 130;
  doc.rect(0, 0, pageWidth, bandHeight).fill(navy);

  // Draws a filled 5-point star as an actual vector shape. Standard PDF
  // fonts (like Helvetica) don't support the "★" Unicode character - it
  // silently renders as the wrong glyph - so stars are drawn, not typed.
  function drawStar(cx, cy, outerR, color) {
    const innerR = outerR * 0.42;
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const r = i % 2 === 0 ? outerR : innerR;
      pts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
    }
    doc.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) doc.lineTo(pts[i][0], pts[i][1]);
    doc.closePath().fill(color);
  }

  // Logo mark - the exact same anchor-and-star-dots design used site-wide
  // (header, login, every page), just drawn as vector shapes here instead
  // of SVG, so it matches instead of being a simplified stand-in.
  doc.save();
  doc.translate(marginX + 12, 32);
  doc.circle(0, -9, 2.3).lineWidth(1.6).stroke(gold);
  doc.moveTo(0, -6.7).lineTo(0, 3).lineWidth(1.8).stroke(gold);
  doc.moveTo(-4.7, -0.5).lineTo(4.7, -0.5).lineWidth(1.8).stroke(gold);
  doc.moveTo(-8, 2).quadraticCurveTo(-8.5, 7, -2.5, 8).lineWidth(1.8).stroke(gold);
  doc.moveTo(8, 2).quadraticCurveTo(8.5, 7, 2.5, 8).lineWidth(1.8).stroke(gold);
  [-7, -3.5, 0, 3.5, 7].forEach((dx) => {
    doc.circle(dx, 12.3, 1).fill(gold);
  });
  doc.restore();

  doc.fillColor("#ffffff").fontSize(13).font("Helvetica-Bold").text("RepAnchor", marginX + 32, 24);

  doc.fillColor("#ffffff", 0.55).fontSize(9).font("Helvetica")
    .text(monthLabel.toUpperCase(), marginX, 64, { characterSpacing: 0.6 });
  doc.fillColor("#ffffff", 1).fontSize(19).font("Helvetica-Bold").text(business.businessName, marginX, 88);

  if (latest) {
    const ratingText = `${latest.avgRating}`;
    doc.fillColor(gold, 1).fontSize(28).font("Helvetica-Bold");
    const ratingWidth = doc.widthOfString(ratingText);
    const starSize = 11;
    const groupWidth = ratingWidth + 10 + starSize * 2;
    const groupRight = pageWidth - marginX;
    doc.text(ratingText, groupRight - groupWidth, 28, { lineBreak: false });
    drawStar(groupRight - starSize, 42, starSize, gold);

    doc.fillColor("#ffffff", 0.6).fontSize(9).font("Helvetica")
      .text(`${latest.reviewCount} reviews this period`, 0, 72, { align: "right", width: pageWidth - marginX });
  }

  // --- Body ---
  let y = bandHeight + 40;

  doc.fillColor(teal).fontSize(14).font("Helvetica-Bold").text("What's working", marginX, y);
  y = doc.y + 8;
  doc.fillColor("#333333").fontSize(11).font("Helvetica")
    .text(business.latestDigest.strengths || "Not enough data yet.", marginX, y, {
      width: pageWidth - marginX * 2,
      lineGap: 4
    });
  y = doc.y + 28;

  doc.fillColor(coral).fontSize(14).font("Helvetica-Bold").text("Needs improvement", marginX, y);
  y = doc.y + 8;
  doc.fillColor("#333333").fontSize(11).font("Helvetica")
    .text(business.latestDigest.improvements || "Not enough data yet.", marginX, y, {
      width: pageWidth - marginX * 2,
      lineGap: 4
    });

  doc.fillColor(muted).fontSize(9).font("Helvetica")
    .text("Generated by RepAnchor - repanchorapp@gmail.com", marginX, doc.page.height - 50, {
      align: "center",
      width: pageWidth - marginX * 2
    });

  doc.end();
});

app.post("/api/demo-clear", requireLogin, requireActive, (req, res) => {
  try {
    clearDemoReviews(req.business.id);
    clearDemoRatingHistory(req.business.id);
    clearDemoThemeHistory(req.business.id);
    res.json({ ok: true });
  } catch (err) {
    return logAndFail(res, err, "[demo-clear]");
  }
});

// Catch-all 404 - must stay at the very bottom, after every other route.
app.use((req, res) => {
  res.set("X-Robots-Tag", "noindex, nofollow");
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "Not found" });
  }
  res.status(404).sendFile(path.join(__dirname, "public", "404.html"));
});

// Catches any unhandled server error so a customer sees a branded page
// instead of a raw stack trace or a blank connection failure. Express
// recognizes this as error-handling middleware specifically because it
// takes four arguments - that's required, not stylistic.
app.use((err, req, res, next) => {
  console.error("[unhandled error]", err);
  const status = err.status || err.statusCode;
  if (err.type === "entity.parse.failed" || err instanceof SyntaxError) {
    if (req.path.startsWith("/api/")) {
      return res.status(400).json({ ok: false, error: "That request wasn't valid JSON." });
    }
    return res.status(400).send("That request wasn't valid.");
  }
  if (err.type === "entity.too.large") {
    if (req.path.startsWith("/api/")) {
      return res.status(413).json({ ok: false, error: "That request is too large." });
    }
    return res.status(413).send("That request is too large.");
  }
  if (status && status >= 400 && status < 600) {
    if (req.path.startsWith("/api/")) {
      return res.status(status).json({ ok: false, error: status >= 500 ? "Something went wrong on our end. Please try again." : "That request couldn't be processed." });
    }
    return res.status(status).sendFile(path.join(__dirname, "public", status === 404 ? "404.html" : "500.html"));
  }
  if (req.path.startsWith("/api/")) {
    return res.status(500).json({ ok: false, error: "Something went wrong on our end. Please try again." });
  }
  res.set("X-Robots-Tag", "noindex, nofollow");
  res.status(500).sendFile(path.join(__dirname, "public", "500.html"));
});

const PORT = process.env.PORT || 3000;

if (process.env.DASHBOARD_USERNAME && process.env.DASHBOARD_PASSWORD) {
  ensureAdminAccount(process.env.DASHBOARD_USERNAME, hashPassword(process.env.DASHBOARD_PASSWORD));
  console.log(`Admin account ready. Log in at /login.html using your DASHBOARD_USERNAME/DASHBOARD_PASSWORD for free access.`);
} else {
  console.log("No DASHBOARD_USERNAME/DASHBOARD_PASSWORD set - you won't have a free admin account.");
}

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`RepAnchor server running at http://localhost:${PORT}`);
  startScheduler();
});

let shuttingDown = false;
async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received - shutting down cleanly.`);
  try {
    await stopScheduler();
  } catch (err) {
    console.error("[server] Failed to stop scheduler:", err.message);
  }
  server.close(() => {
    console.log("[server] HTTP server closed.");
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 10000).unref();
}

process.on("SIGTERM", () => { gracefulShutdown("SIGTERM"); });
process.on("SIGINT", () => { gracefulShutdown("SIGINT"); });
