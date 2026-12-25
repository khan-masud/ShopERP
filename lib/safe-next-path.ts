/** Returns a path inside this app, never another site such as "//example.org". */
export function safeNextPath(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next || !next.startsWith("/")) {
    return fallback;
  }

  try {
    const base = "http://app.invalid";
    const url = new URL(next, base);
    return url.origin === base && !url.pathname.startsWith("//")
      ? `${url.pathname}${url.search}${url.hash}`
      : fallback;
  } catch {
    return fallback;
  }
}
