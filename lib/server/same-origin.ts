import { configuredOrigins } from "@/lib/server/env";

/**
 * A browser always sends Origin with a cross-site change and a page cannot forge
 * Origin or Host. A request is accepted when it comes from a configured origin or
 * from the same host the request was sent to, so the app works on localhost, on a
 * shop network address and behind a reverse proxy.
 */
export function hasValidSameOrigin(headers: Headers): boolean {
  const source = headers.get("origin") ?? headers.get("referer");

  if (!source) {
    // Not a browser form or fetch from another site, for example curl or a script.
    const fetchSite = headers.get("sec-fetch-site");
    return !fetchSite || fetchSite === "same-origin" || fetchSite === "none";
  }

  let origin: URL;
  try {
    origin = new URL(source);
  } catch {
    return false;
  }

  if (configuredOrigins.includes(origin.origin)) {
    return true;
  }

  const hosts = [headers.get("x-forwarded-host"), headers.get("host")];
  return hosts.some((host) => host?.toLowerCase() === origin.host);
}
