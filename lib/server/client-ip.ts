import { isIP } from "net";
import { appEnv } from "@/lib/server/env";

/**
 * Each trusted proxy appends the address it saw to X-Forwarded-For, so only the
 * entries counted from the right can be believed. Anything further left was sent
 * by the client. Without a proxy the header can be forged, which is why sign-in
 * limits also count failures per account.
 */
export function getClientIp(request: { headers: Headers }): string | null {
  const chain = request.headers.get("x-forwarded-for")?.split(",").map((item) => item.trim()) ?? [];
  const candidate = chain.at(-appEnv.TRUSTED_PROXY_HOPS) ?? request.headers.get("x-real-ip");
  return candidate && isIP(candidate) ? candidate : null;
}
