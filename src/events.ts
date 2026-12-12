// Only this group is eligible for syntax changes. Business rules still need checks.
export const events = {
  order_created: [
    "payment.succeeded",
    "Also fires on renewals. Fulfill once per payment ID and separate initial orders.",
  ],
  order_refunded: [
    "refund.succeeded",
    "Match payment_id, deduplicate refund_id and sum partial refunds in the original currency. Revoke only under the full-refund policy.",
  ],
  subscription_created: [
    "subscription.active",
    "Activation can recur. Provision once and reconcile trials.",
  ],
  subscription_updated: [
    "subscription.updated",
    "Compare the previous state, renewal date and cancel_at_next_billing_date.",
  ],
  subscription_cancelled: [
    "subscription.cancelled",
    "LS grace runs until ends_at. Track scheduled cancellation via subscription.updated and cancel_at_next_billing_date. Revoke only at effective termination.",
  ],
  subscription_expired: [
    "subscription.expired",
    "Revoke access at actual expiry after checking paid-through time and any replacement subscription.",
  ],
  subscription_plan_changed: [
    "subscription.plan_changed",
    "Verify product, quantity, proration and entitlement changes.",
  ],
  subscription_paused: [
    "subscription.paused",
    "Check billing and access policy for the pause and its scheduled end.",
  ],
  subscription_unpaused: [
    "subscription.unpaused",
    "Reconcile paid access on unpause. Distinguish cancelled-plan recovery.",
  ],
  license_key_created: [
    "license_key.created",
    "Fulfill once. Verify product, key status and activation limits. For auto-fulfilled grants, check entitlement_grant.created with Delivered status instead of waiting for another delivery event.",
  ],
} as const;
export type EventName = keyof typeof events;

// These are possible routing choices, never literal switch substitutions.
export const reviewEvents = {
  subscription_resumed: [
    "subscription.updated",
    "Detect the scheduled cancellation flag clearing before ends_at. This is distinct from unpausing.",
  ],
  subscription_payment_success: [
    "payment.succeeded / subscription.renewed",
    "Use renewed for renewals only. Correlate the initial payment separately and avoid duplicate credits.",
  ],
  subscription_payment_failed: [
    "payment.failed / subscription.past_due / subscription.on_hold",
    "Match the subscription. Keep access through applicable dunning grace. Check hold state and dunning.started. subscription.failed concerns creation.",
  ],
  subscription_payment_recovered: [
    "dunning.recovered / subscription.active",
    "Dunning recovery follows a successful retry after a payment method update. Reconcile payment.succeeded and subscription.renewed against prior failed state. LS also sends success. Restore once.",
  ],
  subscription_payment_refunded: [
    "refund.succeeded",
    "Join the invoice to its payment and reconcile partial versus full refunds once per refund ID.",
  ],
  license_key_updated: [
    "No direct event",
    "Reconcile activation, deactivation and instance limits via the license API. Do not invent an update webhook.",
  ],
  subscription_migrated: [
    "No direct event",
    "LS reports Stripe Managed Payments migration here. Verify Dodo imports from the provider report.",
  ],
} as const;
export const lifecycle = { ...events, ...reviewEvents };
