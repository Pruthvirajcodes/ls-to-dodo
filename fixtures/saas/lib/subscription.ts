import { cancelSubscription, getSubscription } from "@lemonsqueezy/lemonsqueezy.js";

export async function currentStatus() {
  const plan = await getSubscription(process.env.LEMONSQUEEZY_SUBSCRIPTION_ID!);
  return plan.data?.data.attributes.status;
}

export async function cancelAtRenewal() {
  await cancelSubscription(process.env.LEMONSQUEEZY_SUBSCRIPTION_ID!);
}
