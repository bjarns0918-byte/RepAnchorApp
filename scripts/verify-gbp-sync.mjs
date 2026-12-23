// Unit-style checks for Google review sync safety: never overwrite an existing
// Google reply, and never auto-reply or send urgent alerts for pre-connection reviews.
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "repanchor-gbp-"));
process.env.DATA_DIR = DATA_DIR;
process.env.BASE_URL = "http://127.0.0.1:9";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const { normalizeGoogleReview, googleReplyComment } = await import(pathToFileURL(path.join(ROOT, "lib/googleReviews.js")).href);
const { isPreConnectionReview, reviewWasEdited } = await import(pathToFileURL(path.join(ROOT, "lib/scheduler.js")).href);
const store = await import(pathToFileURL(path.join(ROOT, "lib/store.js")).href);

const mapped = normalizeGoogleReview({
  reviewId: "r1",
  reviewer: { displayName: "Alex" },
  starRating: "FIVE",
  comment: "Great pie",
  createTime: "2026-01-01T00:00:00.000Z",
  updateTime: "2026-01-02T00:00:00.000Z",
  reviewReply: { comment: "Thanks Alex, glad you enjoyed it.", updateTime: "2026-01-02T01:00:00.000Z" }
});
check("fetch mapping keeps Google reviewReply", mapped.reviewReply && mapped.reviewReply.comment.includes("Thanks Alex"));
check("googleReplyComment reads existing owner reply", googleReplyComment(mapped) === "Thanks Alex, glad you enjoyed it.");

const connectedAt = "2026-06-01T00:00:00.000Z";
check(
  "pre-connection reviews are history-only",
  isPreConnectionReview({ createTime: "2026-05-01T00:00:00.000Z" }, { googleConnectedAt: connectedAt }) === true
);
check(
  "post-connection reviews are eligible for automation",
  isPreConnectionReview({ createTime: "2026-06-02T00:00:00.000Z" }, { googleConnectedAt: connectedAt }) === false
);
check(
  "edited reviews are detected via updateTime",
  reviewWasEdited({ updateTime: "2026-06-02T00:00:00.000Z", starRating: "FIVE", comment: "Great" }, { updateTime: "2026-06-03T00:00:00.000Z", starRating: "ONE", comment: "Terrible" }) === true
);

const businessId = "biz-gbp-1";
fs.writeFileSync(path.join(DATA_DIR, "db.json"), JSON.stringify({
  businesses: {
    [businessId]: {
      id: businessId,
      email: "owner@example.com",
      businessName: "Owner Cafe",
      subscriptionStatus: "active",
      googleConnectedAt: connectedAt,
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
let urgentEmailCalls = 0;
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
          reviewId: "already-replied",
          reviewer: { displayName: "Sam" },
          starRating: "FIVE",
          comment: "Loved it",
          createTime: "2026-06-10T00:00:00.000Z",
          updateTime: "2026-06-10T00:00:00.000Z",
          reviewReply: { comment: "Owner already thanked Sam.", updateTime: "2026-06-10T02:00:00.000Z" }
        },
        {
          reviewId: "old-one-star",
          reviewer: { displayName: "Riley" },
          starRating: "ONE",
          comment: "Cold pizza and a long wait.",
          createTime: "2026-05-01T00:00:00.000Z",
          updateTime: "2026-05-01T00:00:00.000Z"
        }
      ]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (href.includes("api.resend.com")) {
    urgentEmailCalls++;
    return new Response(JSON.stringify({ id: "email" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (href.includes("anthropic.com") || href.includes("api.anthropic.com")) {
    throw new Error("Claude should not be called for history-only or already-replied reviews");
  }
  return originalFetch(url, options);
};

const { syncOneBusiness } = await import(pathToFileURL(path.join(ROOT, "lib/scheduler.js")).href);
await syncOneBusiness(store.getBusinessById(businessId), { full: true });
const after = store.getBusinessById(businessId);
const replied = after.reviews["already-replied"];
const backlog = after.reviews["old-one-star"];

check("existing Google reply is stored and marked posted", replied && replied.status === "posted" && replied.postedBy === "google" && replied.postedReply === "Owner already thanked Sam.");
check("existing Google reply is never overwritten", postedReplyCalls === 0, `post calls ${postedReplyCalls}`);
check("pre-connection backlog is imported as history-only", backlog && (backlog.status === "history" || backlog.historyOnly) && backlog.status !== "pending_approval");
check("pre-connection backlog does not send urgent alerts", urgentEmailCalls === 0, `emails ${urgentEmailCalls}`);
check("pre-connection backlog does not auto-post", postedReplyCalls === 0);

const raceBusinessId = "biz-gbp-race";
const raceDb = store.getBusinessById(businessId);
fs.writeFileSync(path.join(DATA_DIR, "db.json"), JSON.stringify({
  businesses: {
    [businessId]: raceDb,
    [raceBusinessId]: {
      id: raceBusinessId,
      email: "race@example.com",
      businessName: "Race Cafe",
      subscriptionStatus: "active",
      googleConnectedAt: connectedAt,
      googleTokens: { access_token: "token", refresh_token: "refresh", expiry_date: Date.now() + 60 * 60 * 1000 },
      accountId: "acct",
      locationId: "loc",
      locations: [{ accountId: "acct", locationId: "loc", title: "Race Cafe" }],
      reviews: {},
      replyTone: "warm and casual",
      notifyUrgentReviews: true
    }
  }
}, null, 2));

postedReplyCalls = 0;
let liveReviewFetches = 0;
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
  if (href.includes("api.resend.com")) {
    return new Response(JSON.stringify({ id: "email" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return originalFetch(url, options);
};

await syncOneBusiness(store.getBusinessById(raceBusinessId), { full: true });
const raced = store.getBusinessById(raceBusinessId).reviews["race-review"];
check("auto-post re-fetches the live Google review before posting", liveReviewFetches >= 1, `fetches ${liveReviewFetches}`);
check("auto-post stores a Google reply that appeared after the list fetch", raced && raced.status === "posted" && raced.postedBy === "google" && raced.postedReply === "Owner already replied on Google.");
check("auto-post never overwrites a reply made on Google in the meantime", postedReplyCalls === 0, `post calls ${postedReplyCalls}`);

globalThis.fetch = originalFetch;

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exit(1);
