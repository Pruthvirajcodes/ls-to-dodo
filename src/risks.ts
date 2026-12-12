import ts from "typescript";
import { pathOf, type Note, type Source } from "./ast";
import { lifecycle } from "./events";

const overlay =
  "Replace lemon.js and LemonSqueezy.Url.Open with Dodo Overlay Checkout or a server-created hosted checkout URL. Verify payment on the server.";
const link =
  "Replace the Lemon Squeezy link before shutdown. Affiliate links will stop working. Capture referrals on a first-party domain and preserve attribution through checkout.";
const metadata =
  "Map checkout_data.custom / checkoutData.custom to flat metadata. Preserve key casing and explicitly validate nested or non-string values with consumers.";
const raw =
  "Keep the LS X-Signature route active for outstanding renewals. Move the Dodo handler to a separate URL, verify the raw body and deduplicate before fulfillment.";
const vault =
  "Reconcile the Stripe customer and subscription import report before changing billing ownership. Wallets and India-issued cards require re-onboarding.";
const plan =
  "Map each variant_id to a Dodo product_id by price, currency and interval. Remove store_id only after checking tenant and environment.";
const license =
  "Check license validity, expiry and activation limits. Device activations need re-activation after import.";
const keys: [RegExp, string][] = [
  [
    /usageRecord|usage_record|metered|usage[_]?based/i,
    "Map metered billing to usage events. Reconcile units, aggregation, event IDs and unbilled usage at the cutoff.",
  ],
  [
    /^(?:quantity|variantQuantities|variant_quantities|seats?|prorate|disable_?prorations?|invoice_?immediately|.*SubscriptionItem|updateSubscription)$/i,
    "Check seat quantity and proration. Preview charges, credits and the next invoice before changing plans.",
  ],
  [
    /trial/i,
    "Preserve trial end and first billing date. Avoid starting a second trial or charging early.",
  ],
  [/license_?key|(?:activate|validate|deactivate)License/i, license],
  [
    /customer_?portal|update_?payment_?method|getCustomer/i,
    "Create fresh Dodo portal sessions for the authenticated mapped customer. Keep LS self-service for remaining subscriptions.",
  ],
  [/^(?:variant_?id|store_?id|product_?id|createCheckout)$/i, plan],
  [
    /^(?:getSubscription|cancelSubscription|subscription_?id|customer_?id|card_?last_?four|payment_?method|apple_?pay|google_?pay|paypal)$/i,
    vault,
  ],
  [
    /^(?:test_?mode|live_?mode|testMode)$/i,
    "Isolate live and test keys, IDs, signing secrets and data. Reject mode mismatches.",
  ],
];
function linkRisk(value: string) {
  value = value.replace(/\bdocs\.lemonsqueezy\.com\b/gi, "");
  if (/(?:^|[\/\s"'])lemon\.js\b/i.test(value)) return overlay;
  if (/\bapi\.lemonsqueezy\.com\b/i.test(value))
    return "Port this REST call to the Dodo SDK and validate the request, response and error handling.";
  if (/(?:^|[^\w-])(?:[\w-]+\.)*lemonsqueezy\.com\b/i.test(value)) return link;
}

export function contentNotes(before: string): Note[] {
  const notes: Note[] = [];
  if (before.includes("<!-- ls-to-dodo:generated -->")) return notes;
  before.split(/\r?\n/).forEach((text, i) => {
    const risk = linkRisk(text);
    if (risk) notes.push({ line: i + 1, kind: "review", message: risk });
    if (
      (risk !== overlay && /\bLemonSqueezy\.Url\.Open\b/.test(text)) ||
      (risk === overlay && /lemonsqueezy\.com\/checkout/i.test(text))
    )
      notes.push({
        line: i + 1,
        kind: "review",
        message: risk === overlay ? link : overlay,
      });
  });
  return notes;
}

// Keep collecting actionable findings even when a transform stops at the first unsafe expression.
export function risks(s: Source, integrated: boolean) {
  const notes: Note[] = [];
  const seen = new Set<string>();
  let blocksRewrite = false;
  const properties = new Set(
    s.nodes
      .filter(ts.isPropertyAssignment)
      .map((n) => n.name)
      .filter((n) => ts.isIdentifier(n) || ts.isStringLiteral(n))
      .map((n) => n.text),
  );
  const payload =
    (properties.has("variant_id") &&
      ["store_id", "usage_based", "license_key"].some((k) =>
        properties.has(k),
      )) ||
    (properties.has("custom") &&
      (properties.has("checkout_data") || properties.has("checkoutData")));
  if (!integrated && payload) integrated = true;
  function add(n: ts.Node, message: string) {
    const line = s.file.getLineAndCharacterOfPosition(n.getStart()).line + 1;
    if (seen.has(line + message)) return;
    seen.add(line + message);
    notes.push({ line, message, kind: "check" });
  }
  for (const n of s.nodes) {
    if (
      ts.isStringLiteralLike(n) ||
      ts.isTemplateHead(n) ||
      ts.isTemplateMiddle(n) ||
      ts.isTemplateTail(n) ||
      ts.isJsxText(n)
    ) {
      const found = linkRisk(n.text);
      if (found) {
        add(n, found);
        blocksRewrite = true;
      }
      if (n.text.toLowerCase() === "x-signature") add(n, raw);
      if (Object.hasOwn(lifecycle, n.text)) {
        const [to, caution] = lifecycle[n.text as keyof typeof lifecycle];
        add(n, n.text + " → " + to + ". " + caution);
      }
    }
    if (ts.isCallExpression(n)) {
      const path = pathOf(n.expression);
      if (/(?:^|\.)LemonSqueezy\.Url\.Open$|^createLemonSqueezy$/.test(path)) {
        add(n, overlay);
        blocksRewrite = true;
      }
      if (!integrated) continue;
      if (path === "express.raw" || path === "express.json")
        add(
          n,
          "Express needs express.raw before express.json on this route. Verify the original bytes.",
        );
      if (path.endsWith(".req.text") || path.endsWith(".req.json"))
        add(
          n,
          "In Hono read c.req.text() once and verify before parsing JSON.",
        );
      else if (path.endsWith(".text") || path.endsWith(".json")) {
        if (
          ts.isPropertyAccessExpression(n.expression) &&
          /^(req|request)$/i.test(n.expression.expression.getText())
        )
          add(
            n,
            "App Router needs await req.text() before JSON parsing. Never reserialize a signed body.",
          );
      }
    }
    if (!integrated || !(ts.isIdentifier(n) || ts.isStringLiteralLike(n)))
      continue;
    const key = n.text;
    if (key === "bodyParser")
      add(
        n,
        "Next.js Pages Router needs api.bodyParser: false. Buffer the request stream before verification.",
      );
    if (key === "custom" || key === "custom_data") add(n, metadata);
    if (ts.isImportSpecifier(n.parent)) continue;
    for (const [pattern, message] of keys)
      if (pattern.test(key) && !seen.has(message)) {
        add(n, message);
        seen.add(message);
      }
  }
  return { findings: notes, blocksRewrite };
}
