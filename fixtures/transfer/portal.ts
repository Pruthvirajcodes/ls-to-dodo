import { getCustomer } from "@lemonsqueezy/lemonsqueezy.js";

export async function portal(dodoCustomerId: string) {
  const customer = await getCustomer(dodoCustomerId);
  return customer.data?.data.attributes.urls.customer_portal;
}
