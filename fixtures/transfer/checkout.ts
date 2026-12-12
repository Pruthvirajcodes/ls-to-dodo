import { createCheckout } from "@lemonsqueezy/lemonsqueezy.js";

export async function start(teamId: string) {
  const sale = await createCheckout("801", 301, {
    checkoutData: {
      custom: { teamId, seatCount: 3, billing: { trial: true } },
    },
  });
  return sale.data?.data.attributes.url;
}
