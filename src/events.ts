export const events = {
  license_key_created: [
    "license_key.created",
    "Check fulfillment and license activation limits.",
  ],
  order_created: [
    "payment.succeeded",
    "Also fires on recurring payments. Filter renewals and deduplicate by payment ID.",
  ],
  subscription_created: [
    "subscription.active",
    "Activation can happen again. Make provisioning idempotent.",
  ],
  subscription_updated: [
    "subscription.updated",
    "Review renewals and changes to cancel_at_next_billing_date.",
  ],
  subscription_cancelled: [
    "subscription.cancelled",
    "Lemon starts a grace period. Check scheduled cancellation on subscription.updated before revoking access.",
  ],
  subscription_expired: [
    "subscription.expired",
    "Check end dates and failed renewals.",
  ],
  subscription_plan_changed: [
    "subscription.plan_changed",
    "Map product IDs before changing entitlements.",
  ],
  subscription_paused: [
    "subscription.paused",
    "Check whether access should continue during a pause.",
  ],
  subscription_unpaused: [
    "subscription.unpaused",
    "Reconcile access on resume.",
  ],
  order_refunded: [
    "refund.succeeded",
    "Match refunds by payment ID and handle partial amounts.",
  ],
} as const;
export type EventName = keyof typeof events;

// These are possible routing choices, never literal switch substitutions.
export const reviewEvents = {
  subscription_payment_success: [
    "subscription.renewed",
    "Only for renewals. Handle the initial successful payment separately.",
  ],
  subscription_payment_failed: [
    "payment.failed / subscription.on_hold",
    "Filter by subscription and check retry state before suspending access.",
  ],
  subscription_resumed: [
    "subscription.updated",
    "Check the cancellation flag. Undoing cancellation differs from unpausing.",
  ],
} as const;
