const BASE_PATH = "/ls-to-dodo";

interface WorkerEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === BASE_PATH) {
      url.pathname = `${BASE_PATH}/`;
      return Response.redirect(url.toString(), 308);
    }

    if (url.pathname.startsWith(`${BASE_PATH}/`)) {
      const target = new URL(request.url);
      target.pathname = url.pathname.slice(BASE_PATH.length) || "/";
      return env.ASSETS.fetch(new Request(target, request));
    }

    // Cloudflare matches the query too, so the bare path needs a trailing
    // wildcard. Pass sibling paths like /ls-to-dodo-news back to the site.
    if (url.hostname === "pruthvii.com") return fetch(request);
    return env.ASSETS.fetch(request);
  },
};
