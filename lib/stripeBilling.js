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

export async function createCheckoutSession(business) {
  if (business.subscriptionStatus === "active" || business.subscriptionStatus === "past_due") {
    const err = new Error("You already have an active subscription.");
    err.code = "already_subscribed";
    throw err;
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
  return session.url;
}

export async function retrieveCheckoutSession(sessionId) {
  return stripe.checkout.sessions.retrieve(sessionId, { expand: ["subscription"] });
}

export function checkoutSessionIsPaid(session) {
  if (!session) return false;
  if (session.status && session.status !== "complete") return false;
  return session.payment_status === "paid" || session.payment_status === "no_payment_required";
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
