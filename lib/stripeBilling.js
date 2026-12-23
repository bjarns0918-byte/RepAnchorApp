// Handles Stripe Checkout (the $40/month payment page) and the webhook that
// tells us when a payment succeeds or a subscription is canceled.

import Stripe from "stripe";
import { findRefundableCharge } from "./refundWindow.js";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "");

function priceIdForPlan(plan) {
  return plan === "annual"
    ? process.env.STRIPE_PRICE_ID_ANNUAL
    : process.env.STRIPE_PRICE_ID_MONTHLY;
}

export function billingPlanFromPriceId(priceId) {
  if (priceId && priceId === process.env.STRIPE_PRICE_ID_ANNUAL) return "annual";
  if (priceId && priceId === process.env.STRIPE_PRICE_ID_MONTHLY) return "monthly";
  return null;
}

async function customerAlreadyTrialed(business) {
  if (business.trialUsed || business.refundedAt) return true;
  if (!business.stripeCustomerId || !process.env.STRIPE_SECRET_KEY) return false;
  try {
    const subscriptions = await stripe.subscriptions.list({
      customer: business.stripeCustomerId,
      status: "all",
      limit: 20
    });
    return subscriptions.data.some((sub) => sub.trial_start || sub.trial_end || ["trialing", "active", "past_due", "canceled", "unpaid"].includes(sub.status));
  } catch (err) {
    console.error("[stripe] Could not check prior trials:", err.message);
    return !!business.stripeCustomerId;
  }
}

export function checkoutSessionIsReusable(session) {
  if (!session || session.status !== "open" || !session.url) return false;
  if (session.expires_at && session.expires_at * 1000 <= Date.now()) return false;
  return true;
}

export function checkoutSessionMatchesPlan(session, business) {
  const plan = business?.billingPlan === "annual" ? "annual" : "monthly";
  const sessionPlan = session?.metadata?.billingPlan;
  if (sessionPlan && sessionPlan !== plan) return false;
  return true;
}

export async function findReusablePendingCheckout(business) {
  if (!business || business.subscriptionStatus !== "pending" || !business.pendingCheckoutSessionId) {
    return null;
  }
  try {
    const session = await stripe.checkout.sessions.retrieve(business.pendingCheckoutSessionId);
    if (checkoutSessionIsReusable(session) && checkoutSessionMatchesPlan(session, business)) {
      return session;
    }
  } catch (err) {
    console.error("[stripe] Could not reuse pending checkout session:", err.message);
  }
  return null;
}

export async function createOrReuseCheckoutSession(business) {
  if (business.subscriptionStatus === "active" || business.subscriptionStatus === "past_due") {
    const err = new Error("You already have an active subscription.");
    err.code = "already_subscribed";
    throw err;
  }

  const reusable = await findReusablePendingCheckout(business);
  if (reusable) {
    return {
      id: reusable.id,
      url: reusable.url || business.pendingCheckoutSessionUrl,
      expiresAt: reusable.expires_at || null,
      reused: true
    };
  }

  const priceId = priceIdForPlan(business.billingPlan);
  const grantTrial = !(await customerAlreadyTrialed(business));

  const params = {
    mode: "subscription",
    payment_method_types: ["card"],
    line_items: [{ price: priceId, quantity: 1 }],
    client_reference_id: business.id,
    success_url: `${process.env.BASE_URL}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${process.env.BASE_URL}/signup.html?checkout=cancelled`,
    metadata: { businessId: business.id, billingPlan: business.billingPlan === "annual" ? "annual" : "monthly" }
  };

  if (grantTrial) {
    params.subscription_data = { trial_period_days: 7 };
  }

  if (business.stripeCustomerId) {
    params.customer = business.stripeCustomerId;
  } else {
    params.customer_email = business.email;
  }

  const session = await stripe.checkout.sessions.create(params);
  return {
    id: session.id,
    url: session.url,
    expiresAt: session.expires_at || null,
    reused: false
  };
}

export async function createCheckoutSession(business) {
  const created = await createOrReuseCheckoutSession(business);
  return created.url;
}

export async function retrieveCheckoutSession(sessionId) {
  return stripe.checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
}

export async function retrieveSubscription(subscriptionId) {
  return stripe.subscriptions.retrieve(subscriptionId);
}

export async function resolveCheckoutSubscription(session) {
  if (!session || !session.subscription) return null;
  if (typeof session.subscription === "object") return session.subscription;
  if (typeof session.subscription === "string") {
    return retrieveSubscription(session.subscription);
  }
  return null;
}

export function checkoutSessionIsPaid(session) {
  if (!session) return false;
  if (session.status && session.status !== "complete") return false;
  return session.payment_status === "paid" || session.payment_status === "no_payment_required";
}

export function checkoutSubscriptionAllowsActivation(subscription) {
  const status = subscription && typeof subscription === "object" ? subscription.status : null;
  return status === "trialing" || status === "active";
}

export function checkoutSessionConsumedByBusiness(business, sessionId) {
  if (!business || !sessionId) return false;
  if (business.lastActivatedCheckoutSessionId === sessionId) return true;
  return Array.isArray(business.consumedCheckoutSessionIds) && business.consumedCheckoutSessionIds.includes(sessionId);
}

export function evaluateCheckoutActivation({ session, subscription, business }) {
  if (!checkoutSessionIsPaid(session)) {
    return { activate: false, reason: "checkout_not_paid" };
  }
  if (checkoutSessionConsumedByBusiness(business, session?.id)) {
    return { activate: false, reason: "checkout_session_consumed" };
  }
  if (!checkoutSubscriptionAllowsActivation(subscription)) {
    return { activate: false, reason: "subscription_not_active" };
  }
  return { activate: true, reason: null };
}

export function consumedCheckoutSessionIdsFor(business, sessionId) {
  const consumed = Array.isArray(business?.consumedCheckoutSessionIds)
    ? [...business.consumedCheckoutSessionIds]
    : [];
  if (sessionId && !consumed.includes(sessionId)) consumed.push(sessionId);
  return consumed;
}

export function subscriptionStatusAfterPaymentFailed(currentStatus) {
  if (currentStatus === "canceled") return "canceled";
  return "past_due";
}

export function verifyWebhookSignature(rawBody, signature) {
  return stripe.webhooks.constructEvent(rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET);
}

// Lets a customer manage or cancel their own subscription through Stripe's
// hosted portal - no custom cancellation UI needed. Requires the "Customer
// portal" to be turned on once in the Stripe dashboard (Settings -> Billing
// -> Customer portal - just a toggle, no code needed).
export async function createPortalSession(business) {
  if (!business.stripeCustomerId) {
    throw new Error("No billing account found yet - complete checkout first.");
  }
  const session = await stripe.billingPortal.sessions.create({
    customer: business.stripeCustomerId,
    return_url: `${process.env.BASE_URL}/`
  });
  return session.url;
}

// Cancels at the end of the current billing period rather than instantly -
// the customer keeps access through what they already paid for, and it
// simply won't renew. The existing webhook handler flips their local
// subscriptionStatus to "canceled" automatically once Stripe actually ends it.
export async function cancelSubscriptionAtPeriodEnd(business) {
  if (!business.stripeSubscriptionId) {
    throw new Error("No active subscription found to cancel.");
  }
  const subscription = await stripe.subscriptions.update(business.stripeSubscriptionId, {
    cancel_at_period_end: true
  });
  return subscription;
}

// Used when someone deletes their whole account - cancels right away rather
// than waiting for period end, since there's no account left to keep access to.
export async function cancelSubscriptionImmediately(business) {
  if (!business.stripeSubscriptionId) return;
  try {
    await stripe.subscriptions.cancel(business.stripeSubscriptionId);
  } catch (err) {
    console.error(`[stripe] Failed to immediately cancel subscription for ${business.email}:`, err.message);
  }
}

// --- Automatic 24-hour refunds ---
// Looks up the customer's most recent charge straight from Stripe and returns it
// only if it is still inside the 24-hour window and hasn't been refunded.
export async function getRefundableCharge(business) {
  if (!business.stripeCustomerId) return null;
  const list = await stripe.charges.list({ customer: business.stripeCustomerId, limit: 5 });
  return findRefundableCharge(list.data);
}

// Refunds the full amount of the latest charge, then ends the subscription right
// away so the customer isn't billed again. The idempotency key makes a double
// click (or a retry) refund the same charge only once.
export async function refundLatestChargeAndCancel(business) {
  const found = await getRefundableCharge(business);
  if (!found) {
    throw new Error("You're no longer inside the 24-hour refund window for your latest payment.");
  }
  await stripe.refunds.create(
    {
      charge: found.charge.id,
      reason: "requested_by_customer",
      metadata: { businessId: business.id }
    },
    { idempotencyKey: `repanchor_refund_${found.charge.id}` }
  );
  if (business.stripeSubscriptionId) {
    try {
      await stripe.subscriptions.cancel(business.stripeSubscriptionId);
    } catch (err) {
      console.error(`[stripe] Refund succeeded but canceling subscription failed for ${business.email}:`, err.message);
    }
  }
  return found.charge;
}

// Keep access while Stripe retries a failed payment. Only treat the
// subscription as canceled once Stripe has actually given up.
export function mapStripeSubscriptionStatus(stripeStatus) {
  if (["active", "trialing"].includes(stripeStatus)) return "active";
  if (stripeStatus === "past_due") return "past_due";
  return "canceled";
}

export function hasActiveAccess(business) {
  if (!business) return false;
  if (business.isAdmin) return true;
  return business.subscriptionStatus === "active" || business.subscriptionStatus === "past_due";
}

export { stripe };
