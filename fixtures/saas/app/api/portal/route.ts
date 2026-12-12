import { getCustomer } from "@lemonsqueezy/lemonsqueezy.js";

// Private, single-tenant instance. The app authenticates this route in middleware.
export async function POST() {
  const account = await getCustomer(process.env.LEMONSQUEEZY_CUSTOMER_ID!);
  return Response.json({ url: account.data?.data.attributes.urls.customer_portal });
}
