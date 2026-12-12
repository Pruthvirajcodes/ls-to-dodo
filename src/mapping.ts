// Dodo stores the LS product ID. createCheckout takes an LS *variant* ID.
export type Mapping = Map<string, string>;
type Json = Record<string, unknown>;
function object(value: unknown): value is Json {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function parseMapping(input: unknown): Mapping {
  const root = Array.isArray(input) ? { items: input } : input;
  if (!object(root))
    throw Error("Expected a variant map or a Dodo product list.");
  const products = new Map<string, string>();
  const variants = new Map<string, string>();
  function put(map: Mapping, id: unknown, target: unknown) {
    if (
      !["string", "number"].includes(typeof id) ||
      !/^\d+$/.test(String(id)) ||
      typeof target !== "string" ||
      !/^pdt_[a-zA-Z0-9_-]+$/.test(target)
    )
      throw Error("Map numeric Lemon Squeezy IDs to Dodo pdt_ IDs.");
    if (map.has(String(id)) && map.get(String(id)) !== target)
      throw Error("Conflicting ID mappings.");
    map.set(String(id), target);
  }
  if ("items" in root) {
    if (!Array.isArray(root.items))
      throw Error("Expected an array of products.");
    for (const item of root.items) {
      if (!object(item) || !object(item.metadata)) continue;
      if (item.metadata.ls_product_id != null)
        put(products, item.metadata.ls_product_id, item.product_id);
      if (item.metadata.ls_variant_id != null)
        put(variants, item.metadata.ls_variant_id, item.product_id);
    }
  }
  const direct =
    "items" in root || "variantProducts" in root || "variants" in root
      ? (root.variants ?? {})
      : root;
  if (!object(direct)) throw Error("Expected a variants object.");
  for (const [id, value] of Object.entries(direct)) put(variants, id, value);
  if ("variantProducts" in root) {
    if (!object(root.variantProducts))
      throw Error("Expected a variantProducts object.");
    for (const [id, product] of Object.entries(root.variantProducts)) {
      const target = products.get(String(product));
      if (!target) throw Error("Missing Dodo product for variant " + id);
      put(variants, id, target);
    }
  }
  return variants;
}
