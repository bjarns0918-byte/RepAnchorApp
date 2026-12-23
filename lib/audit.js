// Ungated Google review audit used by /audit. Looks up a restaurant when
// GOOGLE_PLACES_API_KEY is set, drafts sample replies when ANTHROPIC_API_KEY
// is set, and always falls back to a realistic, name-specific report so the
// tool still works in local and staging environments.

import { fetchWithTimeout } from "./http.js";

const SAMPLE_RESTAURANT = {
  name: "Harbor & Rye",
  city: "River Forest, IL"
};

function cleanText(value, max) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function hashSeed(value) {
  let hash = 2166136261;
  const text = String(value || "");
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function pick(seed, list) {
  return list[seed % list.length];
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export function sampleScenario() {
  return { ...SAMPLE_RESTAURANT, sample: true };
}

export function normalizeAuditInput(body = {}) {
  const sample = body.sample === true || body.sample === "true";
  if (sample) return sampleScenario();
  const name = cleanText(body.restaurantName || body.name, 80);
  const city = cleanText(body.city, 80);
  if (name.length < 2) {
    const err = new Error("Enter your restaurant name.");
    err.status = 400;
    throw err;
  }
  if (city.length < 2) {
    const err = new Error("Enter the city your restaurant is in.");
    err.status = 400;
    throw err;
  }
  return { name, city, sample: false };
}

async function searchPlace(name, city, apiKey) {
  const res = await fetchWithTimeout("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount"
    },
    body: JSON.stringify({
      textQuery: `${name} restaurant in ${city}`,
      includedType: "restaurant",
      pageSize: 3
    })
  });
  if (!res.ok) throw new Error(`Places API error (${res.status})`);
  const data = await res.json();
  const place = (data.places || []).find((p) => p.id);
  if (!place) return null;
  return {
    placeId: place.id,
    name: (place.displayName && place.displayName.text) || name,
    address: place.formattedAddress || city,
    rating: typeof place.rating === "number" ? place.rating : null,
    reviewCount: typeof place.userRatingCount === "number" ? place.userRatingCount : null
  };
}

function fallbackPlace(name, city, sample) {
  const seed = hashSeed(`${name}|${city}`);
  const rating = sample ? 4.4 : Math.round((3.9 + (seed % 9) / 10) * 10) / 10;
  const reviewCount = sample ? 186 : 40 + (seed % 220);
  return {
    placeId: null,
    name,
    address: city,
    rating,
    reviewCount,
    estimated: true
  };
}

function estimateImpact(place) {
  const count = place.reviewCount || 80;
  // Independent restaurants commonly leave a large share of Google reviews unanswered.
  // We cannot read reply history without the owner connecting Google, so this is a labeled estimate.
  const unansweredShare = 0.62;
  const unanswered = Math.max(8, Math.round(count * unansweredShare));
  const lowStarUnanswered = Math.max(2, Math.round(unanswered * 0.18));
  return {
    unansweredEstimate: unanswered,
    lowStarUnanswered,
    monthlyHours: Math.max(2, Math.round((unanswered / 12) * 0.12 * 10) / 10),
    note: "Reply history is only visible after a restaurant connects Google. These figures estimate the usual gap for independent restaurants so you can see the cost of silence."
  };
}

function responseBenchmark() {
  return {
    typicalResponseRate: "under 40%",
    targetResponseRate: "every review",
    summary: "A practical benchmark for a local restaurant is answering every Google review. Fast replies on 1–3 star reviews matter most, because those are the ones future diners read twice."
  };
}

function fallbackReviews(name) {
  return {
    positive: {
      stars: 5,
      reviewer: "Jordan M.",
      comment: `Came in for a weeknight dinner at ${name} and the kitchen was on it. Food came out hot, and the staff actually checked on us.`
    },
    tough: {
      stars: 2,
      reviewer: "Alex R.",
      comment: `Waited a long time for a table at ${name} and nobody told us why. Food was fine once it arrived, but the wait soured the night.`
    }
  };
}

function fallbackReplies(name, reviews) {
  return {
    autoPosted: {
      stars: reviews.positive.stars,
      reviewer: reviews.positive.reviewer,
      comment: reviews.positive.comment,
      status: "Would auto-post",
      reply: `Thanks, Jordan — glad the kitchen got dinner out hot and that the team checked in. We'll pass this along at ${name}. See you next time.`
    },
    approvalDrafts: [
      {
        stars: reviews.tough.stars,
        reviewer: reviews.tough.reviewer,
        comment: reviews.tough.comment,
        status: "Draft 1 · waits for your approval",
        reply: `Alex, I'm sorry about that wait, and even more sorry nobody kept you posted. That's on us. If you're open to it, email the restaurant so we can make the next visit at ${name} feel easy.`
      },
      {
        stars: reviews.tough.stars,
        reviewer: reviews.tough.reviewer,
        comment: reviews.tough.comment,
        status: "Draft 2 · waits for your approval",
        reply: `Really sorry the night started with a long wait, Alex. Glad the food still landed, but you deserved a clearer update. Reach out anytime — we'd like the chance to take better care of you at ${name}.`
      }
    ]
  };
}

async function draftWithClaude(name, reviews) {
  const prompt =
    `You write Google review replies for a restaurant called "${name}". Tone: warm and casual, specific, never corporate.\n` +
    `Positive review (${reviews.positive.stars} stars) from ${reviews.positive.reviewer}: "${reviews.positive.comment}"\n` +
    `Tough review (${reviews.tough.stars} stars) from ${reviews.tough.reviewer}: "${reviews.tough.comment}"\n\n` +
    `Return ONLY valid JSON with this shape:\n` +
    `{"autoPosted":"reply to the positive review, 2-3 sentences","draft1":"calm reply to the tough review","draft2":"a second distinct calm reply to the tough review"}\n` +
    `Do not offer refunds or free meals. Do not use phrases like "we value your feedback".`;

  const res = await fetchWithTimeout("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 700,
      messages: [{ role: "user", content: prompt }]
    })
  }, 25000);
  if (!res.ok) throw new Error(`Claude API error (${res.status})`);
  const data = await res.json();
  const text = (data.content || []).map((b) => b.text || "").join("\n").trim();
  const cleaned = text.replace(/```json|```/g, "").trim();
  const parsed = JSON.parse(cleaned);
  if (!parsed.autoPosted || !parsed.draft1 || !parsed.draft2) throw new Error("Incomplete reply draft");
  return {
    autoPosted: {
      stars: reviews.positive.stars,
      reviewer: reviews.positive.reviewer,
      comment: reviews.positive.comment,
      status: "Would auto-post",
      reply: String(parsed.autoPosted).trim()
    },
    approvalDrafts: [
      {
        stars: reviews.tough.stars,
        reviewer: reviews.tough.reviewer,
        comment: reviews.tough.comment,
        status: "Draft 1 · waits for your approval",
        reply: String(parsed.draft1).trim()
      },
      {
        stars: reviews.tough.stars,
        reviewer: reviews.tough.reviewer,
        comment: reviews.tough.comment,
        status: "Draft 2 · waits for your approval",
        reply: String(parsed.draft2).trim()
      }
    ]
  };
}

export async function runReviewAudit(input) {
  const { name, city, sample } = input;
  const placesKey = process.env.GOOGLE_PLACES_API_KEY;
  let place = null;
  let source = sample ? "sample" : "estimate";

  if (!sample && placesKey) {
    try {
      place = await searchPlace(name, city, placesKey);
      if (place) source = "google";
    } catch (err) {
      console.error("[audit] Places lookup failed:", err.message);
    }
  }

  if (!place) place = fallbackPlace(name, city, sample);
  const displayName = place.name || name;
  const reviews = fallbackReviews(displayName);
  let replies = fallbackReplies(displayName, reviews);
  let replySource = "sample";

  if (process.env.ANTHROPIC_API_KEY) {
    try {
      replies = await draftWithClaude(displayName, reviews);
      replySource = "ai";
    } catch (err) {
      console.error("[audit] Sample reply drafting failed:", err.message);
    }
  }

  const impact = estimateImpact(place);
  return {
    ok: true,
    source,
    replySource,
    sample: !!sample,
    restaurant: {
      name: displayName,
      city,
      address: place.address || city,
      rating: place.rating,
      reviewCount: place.reviewCount,
      estimated: !!place.estimated
    },
    impact,
    benchmark: responseBenchmark(),
    replies,
    disclaimer: source === "google"
      ? "Public Google rating and review count are live. Reply examples use realistic sample reviews for this restaurant name, because owner replies require connecting Google."
      : sample
        ? "This is a sample restaurant so you can see the audit without looking up a real listing."
        : "Live Google lookup isn't available in this environment, so the rating snapshot is a realistic estimate. Sample replies still use your restaurant name."
  };
}
