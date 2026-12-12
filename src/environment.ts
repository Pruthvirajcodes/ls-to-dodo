export function describeKey(key: string) {
  if (key === "DODO_PAYMENTS_API_KEY")
    return "Create a server API key for the selected Dodo environment.";
  if (key === "DODO_PAYMENTS_WEBHOOK_KEY")
    return "Copy the signing key from this endpoint in Dodo.";
  if (key === "DODO_PAYMENTS_ENVIRONMENT")
    return "Stay in test_mode until delivery and fulfillment are verified.";
  if (key.endsWith("_PRODUCT_ID"))
    return "Use the pdt_ ID for this exact price and billing interval.";
  if (key.endsWith("_SUBSCRIPTION_ID"))
    return "Use the Dodo subscription ID for this account.";
  if (key.endsWith("_CUSTOMER_ID"))
    return "Use the Dodo customer ID for the authenticated account.";
  return "Set the value for this environment.";
}
export const assignment = (key: string) =>
  key + "=" + (key === "DODO_PAYMENTS_ENVIRONMENT" ? "test_mode" : "");
