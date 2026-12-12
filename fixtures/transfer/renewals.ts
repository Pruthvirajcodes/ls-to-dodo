import { createHmac, timingSafeEqual } from "node:crypto";

type Context = {
  req: { text(): Promise<string>; header(name: string): string | undefined };
};

// Hono route for accounts still renewing on Lemon Squeezy.
export async function renewals(c: Context) {
  const body = await c.req.text();
  const signature = Buffer.from(c.req.header("X-Signature") ?? "");
  const digest = createHmac("sha256", process.env.LEMONSQUEEZY_WEBHOOK_SECRET!)
    .update(body).digest("hex");
  if (signature.length !== digest.length || !timingSafeEqual(signature, Buffer.from(digest)))
    return new Response(null, { status: 401 });
  const event = JSON.parse(body);
  switch (event.meta.event_name) {
    case "subscription_payment_failed":
      console.info("Retry", event.data.id);
      break;
    case "subscription_payment_recovered":
      console.info("Recovered", event.data.id);
      break;
    case "subscription_paused":
      console.info("Pause metering", event.data.id);
      break;
    case "order_refunded":
      console.info("Refunded", event.data.attributes.refunded_amount);
      break;
    case "license_key_updated":
      console.info("Sync activations", event.data.id);
      break;
  }
  return new Response(null, { status: 204 });
}
