import { activateLicense } from "@lemonsqueezy/lemonsqueezy.js";

export async function unlock(key: string, device: string) {
  return activateLicense(key, device);
}
