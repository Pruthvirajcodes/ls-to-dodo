import {
  createCheckout,
  lemonSqueezySetup,
} from "@lemonsqueezy/lemonsqueezy.js";

lemonSqueezySetup({
  apiKey: process.env.LEMONSQUEEZY_API_KEY!,
});

export async function POST() {
  const checkout = await createCheckout(
    process.env.LEMONSQUEEZY_STORE_ID!,
    481205,
    {
      productOptions: {
        redirectUrl: "https://acme.dev/billing",
      },
    },
  );

  return Response.json({
    url: checkout.data?.data.attributes.url,
  });
}
