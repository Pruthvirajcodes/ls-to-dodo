import { createUsageRecord, updateSubscriptionItem } from "@lemonsqueezy/lemonsqueezy.js";

export async function bill(itemId: string, seats: number, units: number) {
  await createUsageRecord({ subscriptionItemId: itemId, quantity: units, action: "increment" });
  return updateSubscriptionItem(itemId, { quantity: seats, invoiceImmediately: true });
}
