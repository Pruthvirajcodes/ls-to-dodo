# ls-to-dodo

Find what your code needs to move from Lemon Squeezy to Dodo Payments. ls-to-dodo scans a repo and lists, by file and line, each Lemon Squeezy call, webhook handler and payment link with what it needs on Dodo. Where server-side TypeScript follows a pattern it knows, it drafts the edit as a patch for you to review.

The audit is the main result. On the bundled Next.js example the tool edits 5 files and lists 16 things to check. On Lemon Squeezy's own [nextjs-billing](https://github.com/lmsqueezy/nextjs-billing/tree/5ddd768) example it scanned 55 files, flagged 15 for manual work and drafted no edits, because that app picks the variant at runtime and checks webhook signatures in its own way.

The browser and CLI both run locally, without payment credentials. This is an independent project and it covers code only. Dodo's [dodo-migrate](https://github.com/dodopayments/dodo-migrate) copies products, customers, discount codes and license keys. [Dodo's subscription migration](https://docs.dodopayments.com/miscellaneous/subscription-migration) moves active subscriptions and saved cards.

[**Try it in the browser**](https://pruthvii.com/ls-to-dodo/) · [Download the CLI](https://pruthvii.com/ls-to-dodo/ls-to-dodo.tgz)

[![Side-by-side diff of a Next.js checkout route, Lemon Squeezy on the left and Dodo Payments on the right](docs/checkout-diff.png)](https://pruthvii.com/ls-to-dodo/)

## Try the example

Open the [demo](https://pruthvii.com/ls-to-dodo/) and click **Try the example**. The [Next.js example](fixtures/saas) changes five files. Switch to **Digital storefront** to see why the audit skips the license handler.

To run the same demo locally, install [Bun](https://bun.sh/) and run these commands.

```sh
git clone https://github.com/Pruthvirajcodes/ls-to-dodo.git
cd ls-to-dodo
bun install --frozen-lockfile
bun run dev
```

To try your own code, paste a module or select files with an optional `ids.json`. Choose a folder to keep nested paths. Individual files use their base names. The browser skips common build directories and accepts up to 150 files or 500 KB. Use the CLI for larger projects and Git ignore rules.

## Run the CLI

From the repo root, build the CLI and check the example patch without changing any files in the example.

```sh
bun run build
node dist/cli.js fixtures/saas --map fixtures/saas/ids.json > dodo.patch
git apply --check --directory=fixtures/saas dodo.patch
```

The production build also creates a local npm package. From a clean branch in the app you're migrating, use Node 22+ and the path to that archive.

```sh
npm install --no-save /path/to/ls-to-dodo/web/public/ls-to-dodo.tgz
npx ls-to-dodo . --audit
npx ls-to-dodo . --map ids.json > dodo.patch
git apply --check dodo.patch
```

The audit goes to stderr. Only the unified diff goes to stdout. Review the patch, then use **one** of `git apply dodo.patch` or `npx ls-to-dodo . --map ids.json --write`. The latter edits files in place. Refresh your lockfile and run your app's typecheck and tests.

## Give a coding agent the audit

After installing the local CLI, run one of these from the app root.

```sh
npx ls-to-dodo . --map ids.json --prompt
npx ls-to-dodo . --map ids.json --prompt-out MIGRATE_WITH_AGENT.md
npx ls-to-dodo . --map ids.json --prompt-out SKILL.md
```

Omit `--map` to surface unresolved variants. The browser has the same **Agent Prompt** tab after migration. Try **Subscription transfer** for a Hono handler, usage billing, a checkout with nested metadata and an affiliate link.

Paste the runbook into Claude Code, Codex, Cursor or OpenCode. For a skill-aware agent, put the downloaded file in its `ls-to-dodo/SKILL.md` directory. [AGENT_PROMPT.md](AGENT_PROMPT.md) and [SKILL.md](SKILL.md) are reusable starting points. The generated versions add your original file locations, patch summary, exact checks, manual reviews and environment variable names. Review them before sharing. They include paths, identifiers and audit messages, and omit raw patch context. The CLI refuses to overwrite a prompt file. A browser upload can be partial, so regenerate at the repository root before applying.

The scanner also audits links and overlay scripts in HTML, Markdown, Vue, Svelte, Astro, Liquid, MJML, JSON, YAML and plain text. These files stay unchanged. Inspect dynamic links, external campaigns and unscanned services separately.

## Map the right price

The second argument of `createCheckout` is a **variant ID**. For literal IDs, pass a JSON object keyed by variant.

```json
{ "481205": "pdt_ProMonthly" }
```

[Dodo's Lemon Squeezy importer](https://github.com/dodopayments/dodo-migrate/blob/5f28b123478dba554d7901c2e57186a87b96e405/src/providers/lemonsqueezy/index.ts) records **product IDs** in metadata. It doesn't emit a variant map. You can use a Dodo product list response and add a verified variant-to-product link as in [the sample](fixtures/saas/ids.json).

```json
{
  "items": [
    { "product_id": "pdt_ProMonthly", "metadata": { "ls_product_id": "94201" } }
  ],
  "variantProducts": { "481205": "94201" }
}
```

Check price, currency, billing interval and mode for each variant. A product can have several variants. Unlinked IDs stay in review. For a variant in `process.env.LEMONSQUEEZY_PRO_VARIANT_ID`, set the new `DODO_PAYMENTS_PRO_PRODUCT_ID` to the Dodo product ID.

## What changes

| Input | Patch or decision |
| --- | --- |
| Named imports, aliases and setup | Replace supported calls with the [Dodo SDK](https://github.com/dodopayments/dodopayments-typescript). Preserve directives and unrelated code. |
| Awaited checkout assigned to a local const | Create a checkout session with quantity one. Map customer email, name, flat metadata and return URL. Guard the nullable checkout URL. |
| Subscription status, cancellation, customer portal | Retrieve status, schedule cancellation at renewal or create a portal session with a configured Dodo ID. For database records, resolve IDs into `dodoCustomerId` or `dodoSubscriptionId` first. |
| [Signed POST route](fixtures/saas/app/api/webhook/route.ts) | Match the raw body, HMAC guard, parse and switch together. Verify locally with `standardwebhooks` and use the Dodo event type. A webhook-only service needs just the signing key. Keep custom verification and unrecognized payloads for review. |
| Unsupported calls, JavaScript modules, dynamic prices, complex error branches, client modules | Leave the whole file unchanged. Check the audit for the line and reason. |

**Edit** means the patch changes code. **Check** marks a behavior to verify after an edit. **Review** leaves that file untouched. The CLI accepts a directory or a single file. Single-file patches are relative to its containing directory and leave dependencies alone. Directory scans respect ignore files, skip symlinks and build directories, and never edit secret files. It binds names per module. It doesn't resolve re-exports across a project, execute business logic or prove runtime equivalence.

## Before switching traffic

**The patch edits routes in place.** Work on a branch. Before deploying, move generated Dodo handlers to new URLs and restore the original LS routes, dependencies and setup for remaining accounts. Run both until the billing owner is reconciled per subscription.

1. Set `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_ENVIRONMENT=test_mode` and the product, customer or subscription IDs in the audit. The SDK reads the API key directly. Only the exact value `live_mode` selects live traffic. Dodo throws for API errors. Check failure handling and authorization on each route.
2. Register a separate Dodo endpoint, set `DODO_PAYMENTS_WEBHOOK_KEY`, and test delivery. Pass the raw body and the original `webhook-id`, `webhook-timestamp` and `webhook-signature` headers. Deduplicate deliveries before fulfillment. Keep a working Lemon endpoint for outstanding subscriptions.
3. Compare [Lemon events](https://docs.lemonsqueezy.com/help/webhooks/event-types) with [Dodo events](https://docs.dodopayments.com/developer-resources/webhooks). A successful payment can be a renewal. Scheduled cancellation and loss of access are different events. Verify the end date and `cancel_at_next_billing_date` before revoking access.

4. Follow [Dodo’s subscription migration procedure](https://docs.dodopayments.com/miscellaneous/subscription-migration). The app and CLI never touch vault data. Stripe coordinates the encrypted transfer. Dodo skips India-issued cards, and wallet customers must re-enroll. Reconcile every import row before stopping its LS renewal and ensure only one processor can bill on the first Dodo charge date. See the agent runbook for approval gates and rollback.

## Verification

```sh
bun run typecheck
bun run test
bun run build
```

Tests compile the three fixtures before and after migration, check patch application and repeat runs, and exercise signed, tampered and stale requests with the installed SDK. They use local test keys. The production website is in `web/dist`.
