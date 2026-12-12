import { createCheckout as buy } from "@lemonsqueezy/lemonsqueezy.js";

export async function checkout(email: string, userId: string) {
  const { data } = await buy(
    process.env.LEMONSQUEEZY_STORE_ID!,
    process.env.LEMONSQUEEZY_BOOK_VARIANT_ID!,
    {
      checkoutData: {
        email,
        custom: { user_id: userId },
      },
    },
  );
  return data?.data.attributes.url;
}
