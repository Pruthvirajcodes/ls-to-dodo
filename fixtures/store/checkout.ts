import { createCheckout as buy } from "@lemonsqueezy/lemonsqueezy.js";

export async function checkout(email: string, userId: string) {
  const { data, error } = await buy(
    process.env.LEMONSQUEEZY_STORE_ID!,
    process.env.LEMONSQUEEZY_BOOK_VARIANT_ID!,
    {
      checkoutData: {
        email,
        custom: { user_id: userId },
      },
    },
  );
  if (error) return Response.json({ error: "Checkout failed" }, { status: 502 });
  return Response.json({ url: data.data.attributes.url });
}
