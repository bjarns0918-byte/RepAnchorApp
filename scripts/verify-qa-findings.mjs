// Regression checks for the four post-merge QA findings:
// checkout-success reactivation, late payment_failed webhooks,
// auto-post overwrite races, and duplicate pending Checkout sessions.
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "repanchor-qa-"));
process.env.DATA_DIR = DATA_DIR;
process.env.BASE_URL = "http://127.0.0.1:9";
process.env.STRIPE_PRICE_ID_MONTHLY = "price_monthly_test";
process.env.STRIPE_PRICE_ID_ANNUAL = "price_annual_test";
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_qa_findings";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const billing = await import(pathToFileURL(path.join(ROOT, "lib/stripeBilling.js")).href);
const store = await import(pathToFileURL(path.join(ROOT, "lib/store.js")).href);

const paidSession = {
  id: "cs_test_paid",
  status: "complete",
  payment_status: "no_payment_required",
  subscription: { id: "sub_test", status: "trialing" }
};

check(
  "trialing subscription may activate a paid checkout",
  billing.evaluateCheckoutActivation({
    session: paidSession,
    subscription: { id: "sub_test", status: "trialing" },
    business: { subscriptionStatus: "pending" }
  }).activate === true
);
check(
  "active subscription may activate a paid checkout",
  billing.evaluateCheckoutActivation({
    session: { ...paidSession, payment_status: "paid" },
    subscription: { id: "sub_test", status: "active" },
    business: { subscriptionStatus: "pending" }
  }).activate === true
);

for (const status of ["canceled", "unpaid", "incomplete_expired"]) {
  const decision = billing.evaluateCheckoutActivation({
    session: paidSession,
    subscription: { id: "sub_test", status },
    business: { subscriptionStatus: "canceled", consumedCheckoutSessionIds: [] }
  });
  check(
    `paid checkout with ${status} subscription does not activate`,
    decision.activate === false && decision.reason === "subscription_not_active",
    decision.reason
  );
}

const consumedDecision = billing.evaluateCheckoutActivation({
  session: paidSession,
  subscription: { id: "sub_test", status: "trialing" },
  business: {
    subscriptionStatus: "canceled",
    consumedCheckoutSessionIds: ["cs_test_paid"],
    lastActivatedCheckoutSessionId: "cs_test_paid"
  }
});
check(
  "already-consumed checkout session cannot reactivate a canceled account",
  consumedDecision.activate === false && consumedDecision.reason === "checkout_session_consumed",
  consumedDecision.reason
);
check(
  "consumed session ids are recorded without duplicates",
  JSON.stringify(billing.consumedCheckoutSessionIdsFor({ consumedCheckoutSessionIds: ["cs_old"] }, "cs_test_paid")) ===
    JSON.stringify(["cs_old", "cs_test_paid"]) &&
    JSON.stringify(billing.consumedCheckoutSessionIdsFor({ consumedCheckoutSessionIds: ["cs_test_paid"] }, "cs_test_paid")) ===
    JSON.stringify(["cs_test_paid"])
);

check("late payment_failed leaves canceled accounts canceled", billing.subscriptionStatusAfterPaymentFailed("canceled") === "canceled");
check("payment_failed still marks active accounts past_due", billing.subscriptionStatusAfterPaymentFailed("active") === "past_due");
check("payment_failed still marks past_due accounts past_due", billing.subscriptionStatusAfterPaymentFailed("past_due") === "past_due");

check("open unexpired checkout session is reusable", billing.checkoutSessionIsReusable({
  status: "open",
  url: "https://checkout.stripe.com/c/pay/cs_open",
  expires_at: Math.floor(Date.now() / 1000) + 3600
}) === true);
check("expired checkout session is not reusable", billing.checkoutSessionIsReusable({
  status: "open",
  url: "https://checkout.stripe.com/c/pay/cs_old",
  expires_at: Math.floor(Date.now() / 1000) - 10
}) === false);
check("complete checkout session is not reusable", billing.checkoutSessionIsReusable({
  status: "complete",
  url: "https://checkout.stripe.com/c/pay/cs_done",
  expires_at: Math.floor(Date.now() / 1000) + 3600
}) === false);

let createdSessions = 0;
const originalRetrieve = billing.stripe.checkout.sessions.retrieve.bind(billing.stripe.checkout.sessions);
const originalCreate = billing.stripe.checkout.sessions.create.bind(billing.stripe.checkout.sessions);
billing.stripe.checkout.sessions.retrieve = async (sessionId) => {
  if (sessionId === "cs_pending_open") {
    return {
      id: "cs_pending_open",
      status: "open",
      url: "https://checkout.stripe.com/c/pay/cs_pending_open",
      expires_at: Math.floor(Date.now() / 1000) + 1800,
      metadata: { billingPlan: "monthly" }
    };
  }
  if (sessionId === "cs_pending_expired") {
    return {
      id: "cs_pending_expired",
      status: "open",
      url: "https://checkout.stripe.com/c/pay/cs_pending_expired",
      expires_at: Math.floor(Date.now() / 1000) - 30,
      metadata: { billingPlan: "monthly" }
    };
  }
  throw new Error("unexpected retrieve " + sessionId);
};
billing.stripe.checkout.sessions.create = async () => {
  createdSessions++;
  return {
    id: "cs_pending_new",
    url: "https://checkout.stripe.com/c/pay/cs_pending_new",
    expires_at: Math.floor(Date.now() / 1000) + 1800
  };
};

const reused = await billing.createOrReuseCheckoutSession({
  id: "biz-pending",
  email: "pending@example.com",
  subscriptionStatus: "pending",
  billingPlan: "monthly",
  trialUsed: true,
  pendingCheckoutSessionId: "cs_pending_open",
  pendingCheckoutSessionUrl: "https://checkout.stripe.com/c/pay/cs_pending_open"
});
check("pending business reuses an open unexpired checkout session", reused.reused === true && reused.id === "cs_pending_open" && createdSessions === 0);

const replaced = await billing.createOrReuseCheckoutSession({
  id: "biz-pending",
  email: "pending@example.com",
  subscriptionStatus: "pending",
  billingPlan: "monthly",
  trialUsed: true,
  pendingCheckoutSessionId: "cs_pending_expired",
  pendingCheckoutSessionUrl: "https://checkout.stripe.com/c/pay/cs_pending_expired"
});
check("expired pending checkout session is replaced", replaced.reused === false && replaced.id === "cs_pending_new" && createdSessions === 1);

billing.stripe.checkout.sessions.retrieve = originalRetrieve;
billing.stripe.checkout.sessions.create = originalCreate;

const serverSrc = fs.readFileSync(path.join(ROOT, "server.js"), "utf8");
const schedulerSrc = fs.readFileSync(path.join(ROOT, "lib/scheduler.js"), "utf8");
check("checkout-status expands/loads the live subscription before activating", serverSrc.includes("resolveCheckoutSubscription(session)") && serverSrc.includes("evaluateCheckoutActivation"));
check("checkout-status returns a non-activated reason instead of activating blocked sessions", serverSrc.includes("activated: false") && serverSrc.includes("reason: decision.reason"));
check("activation records consumed checkout session ids", serverSrc.includes("consumedCheckoutSessionIdsFor") && serverSrc.includes("lastActivatedCheckoutSessionId"));
check("payment_failed webhook uses the canceled-status guard", serverSrc.includes("subscriptionStatusAfterPaymentFailed"));
check("pending checkout creation stores and reuses the open session", serverSrc.includes("pendingCheckoutSessionId") && serverSrc.includes("createOrReuseCheckoutSession") && serverSrc.includes("withBusinessLock"));
check("auto-post path re-fetches the live Google review before posting", /draftAutoPostReply[\s\S]*fetchReview[\s\S]*postReplyToReview/.test(schedulerSrc));

const businessId = "biz-qa-autopost";
fs.writeFileSync(path.join(DATA_DIR, "db.json"), JSON.stringify({
  businesses: {
    [businessId]: {
      id: businessId,
      email: "owner@example.com",
      businessName: "Owner Cafe",
      subscriptionStatus: "active",
      googleConnectedAt: "2026-06-01T00:00:00.000Z",
      googleTokens: { access_token: "token", refresh_token: "refresh", expiry_date: Date.now() + 60 * 60 * 1000 },
      accountId: "acct",
      locationId: "loc",
      locations: [{ accountId: "acct", locationId: "loc", title: "Owner Cafe" }],
      reviews: {},
      replyTone: "warm and casual",
      notifyUrgentReviews: true
    }
  }
}, null, 2));

let postedReplyCalls = 0;
let liveReviewFetches = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const href = String(url);
  if (href.includes("/reviews/") && href.includes("/reply")) {
    postedReplyCalls++;
    return new Response(JSON.stringify({ comment: "should-not-post" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (href.includes("/reviews?") || href.endsWith("/reviews")) {
    return new Response(JSON.stringify({
      reviews: [
        {
          reviewId: "race-review",
          reviewer: { displayName: "Jamie" },
          starRating: "FIVE",
          comment: "Best sandwich in town.",
          createTime: "2026-06-10T00:00:00.000Z",
          updateTime: "2026-06-10T00:00:00.000Z"
        }
      ]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (href.includes("/reviews/race-review")) {
    liveReviewFetches++;
    return new Response(JSON.stringify({
      reviewId: "race-review",
      reviewer: { displayName: "Jamie" },
      starRating: "FIVE",
      comment: "Best sandwich in town.",
      createTime: "2026-06-10T00:00:00.000Z",
      updateTime: "2026-06-10T01:00:00.000Z",
      reviewReply: { comment: "Owner already replied on Google.", updateTime: "2026-06-10T01:00:00.000Z" }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (href.includes("anthropic.com") || href.includes("api.anthropic.com")) {
    return new Response(JSON.stringify({
      content: [{ text: "Thanks Jamie, glad you loved the sandwich." }],
      stop_reason: "end_turn"
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return originalFetch(url, options);
};

const { syncOneBusiness } = await import(pathToFileURL(path.join(ROOT, "lib/scheduler.js")).href);
await syncOneBusiness(store.getBusinessById(businessId), { full: true });
const after = store.getBusinessById(businessId);
const raced = after.reviews["race-review"];
check("auto-post re-checks the live Google review", liveReviewFetches >= 1, `fetches ${liveReviewFetches}`);
check("manual Google reply found at post time is stored", raced && raced.status === "posted" && raced.postedBy === "google" && raced.postedReply === "Owner already replied on Google.");
check("auto-post does not overwrite a reply made on Google in the meantime", postedReplyCalls === 0, `post calls ${postedReplyCalls}`);

globalThis.fetch = originalFetch;

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.error("Failed checks:", failed);
  process.exit(1);
}
