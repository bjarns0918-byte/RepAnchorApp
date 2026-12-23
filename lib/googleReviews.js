// Talks to the Google Business Profile APIs to find the connected business's
// account/location, then pull its reviews.
//
// Docs: https://developers.google.com/my-business/content/review-data
// Note: Google occasionally reshuffles these endpoints between their various
// "Business Profile" sub-APIs. If a call here starts failing, check
// https://developers.google.com/my-business for the current endpoint shape.

import { fetchWithTimeout } from "./http.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status) {
  return status === 429 || status >= 500;
}

async function googleRequest(url, accessToken, options = {}) {
  const maxAttempts = 4;
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const res = await fetchWithTimeout(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });
    if (res.ok) return res.json();
    const body = await res.text();
    lastError = new Error(`Google API request failed (${res.status}): ${body}`);
    lastError.status = res.status;
    lastError.body = body;
    if (isRetryableStatus(res.status) && attempt < maxAttempts - 1) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const delay = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 15000)
        : Math.min(8000, 400 * 2 ** attempt);
      await sleep(delay);
      continue;
    }
    throw lastError;
  }
  throw lastError;
}

async function listAccounts(accessToken) {
  const accounts = [];
  let pageToken = null;
  do {
    const params = new URLSearchParams({ pageSize: "20" });
    if (pageToken) params.set("pageToken", pageToken);
    const data = await googleRequest(
      `https://mybusinessaccountmanagement.googleapis.com/v1/accounts?${params}`,
      accessToken
    );
    accounts.push(...(data.accounts || []));
    pageToken = data.nextPageToken || null;
  } while (pageToken);
  return accounts;
}

export function normalizeGoogleReview(r) {
  const reply = r && r.reviewReply
    ? {
        comment: r.reviewReply.comment || "",
        updateTime: r.reviewReply.updateTime || null
      }
    : null;
  return {
    reviewId: r.reviewId,
    reviewer: r.reviewer && r.reviewer.displayName ? r.reviewer.displayName : "A customer",
    starRating: r.starRating, // e.g. "FIVE", "TWO"
    comment: r.comment || "(no written comment, star rating only)",
    createTime: r.createTime,
    updateTime: r.updateTime,
    reviewReply: reply
  };
}

export function googleReplyComment(review) {
  const comment = review && review.reviewReply && review.reviewReply.comment;
  return comment && String(comment).trim() ? String(comment) : null;
}

// Finds the first account + location tied to the signed-in Google user.
// If a business manages multiple locations, this grabs the first one -
// good enough for a single-location salon/shop MVP.
export async function findFirstAccountAndLocation(accessToken) {
  const accounts = await listAccounts(accessToken);
  const account = accounts[0];
  if (!account) throw new Error("No Google Business account found for this login.");
  const accountId = account.name.split("/")[1];

  const locations = await googleRequest(
    `https://mybusinessbusinessinformation.googleapis.com/v1/accounts/${accountId}/locations?readMask=name,title`,
    accessToken
  );
  const location = locations.locations && locations.locations[0];
  if (!location) throw new Error("No locations found for this Google Business account.");
  const locationId = location.name.split("/")[1];

  return { accountId, locationId, businessTitle: location.title };
}

// Finds EVERY location the signed-in Google user manages, across all of their
// accounts. Each entry includes the Google "leave a review" link when Google
// provides it, which powers the QR code / review link page.
export async function listAllLocations(accessToken) {
  const accounts = await listAccounts(accessToken);
  const out = [];
  for (const account of accounts) {
    const accountId = account.name.split("/")[1];
    let pageToken = null;
    do {
      const params = new URLSearchParams({ readMask: "name,title,metadata", pageSize: "100" });
      if (pageToken) params.set("pageToken", pageToken);
      const data = await googleRequest(
        `https://mybusinessbusinessinformation.googleapis.com/v1/accounts/${accountId}/locations?${params}`,
        accessToken
      );
      for (const loc of data.locations || []) {
        out.push({
          accountId,
          locationId: loc.name.split("/")[1],
          title: loc.title || "Location",
          reviewUrl: (loc.metadata && loc.metadata.newReviewUri) || null
        });
      }
      pageToken = data.nextPageToken || null;
    } while (pageToken);
  }
  if (out.length === 0) throw new Error("No locations found for this Google Business account.");
  return out;
}

// Posts (or updates) a reply on a specific review.
// Docs: https://developers.google.com/my-business/content/review-data
export async function postReplyToReview(accessToken, accountId, locationId, reviewId, comment) {
  const url = `https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/reviews/${reviewId}/reply`;
  return googleRequest(url, accessToken, {
    method: "PUT",
    body: JSON.stringify({ comment })
  });
}

export async function fetchReview(accessToken, accountId, locationId, reviewId) {
  const url = `https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/reviews/${reviewId}`;
  const data = await googleRequest(url, accessToken);
  return normalizeGoogleReview(data);
}

// `isKnown(review)` is optional. When given, paging stops as soon as a whole
// page contains only reviews we've already handled and that have not been
// edited since. Google returns the most recently updated reviews first, so
// that's all a quick 15-minute check needs.
export async function fetchAllReviews(accessToken, accountId, locationId, isKnown = null) {
  let reviews = [];
  let pageToken = null;

  do {
    const params = new URLSearchParams({ pageSize: "100" });
    if (pageToken) params.set("pageToken", pageToken);
    const url = `https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/reviews?${params}`;
    const data = await googleRequest(url, accessToken);
    const page = data.reviews || [];
    reviews = reviews.concat(page);
    pageToken = data.nextPageToken || null;
    if (isKnown && page.length > 0 && page.every((r) => isKnown(normalizeGoogleReview(r)))) break;
  } while (pageToken);

  // Normalize into a simpler shape the rest of the app uses.
  return reviews.map(normalizeGoogleReview);
}
