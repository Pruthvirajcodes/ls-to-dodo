import crypto from "node:crypto";

export async function POST(request: Request) {
  const raw = await request.text();
  const signature = request.headers.get("X-Signature");
  const digest = crypto.createHmac("sha256", process.env.LEMONSQUEEZY_WEBHOOK_SECRET!)
    .update(raw).digest("hex");
  if (!signature || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(digest)))
    return new Response("Invalid signature", { status: 401 });

  const event = JSON.parse(raw);
  switch (event.meta.event_name) {
    case "order_created":
      console.info("Paid", event.data.id);
      break;
    case "subscription_created":
      console.info("Started", event.data.id);
      break;
    case "subscription_updated":
      console.info("Changed", event.data.id);
      break;
    case "subscription_cancelled":
      console.info("Cancelled", event.data.id);
      break;
  }
  return new Response(null, { status: 204 });
}
