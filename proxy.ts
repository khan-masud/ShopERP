import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { safeNextPath } from "@/lib/safe-next-path";
import { clearAuthCookies, verifyAccessToken } from "@/lib/server/auth";
import { ACCESS_COOKIE_NAME } from "@/lib/server/constants";
import { isProduction } from "@/lib/server/env";
import { hasValidSameOrigin } from "@/lib/server/same-origin";

/** Everything else needs a signed-in user, so a new page is protected from the start. */
const publicPages = new Set(["/", "/login", "/manifest.webmanifest"]);
const publicApis = new Set(["/api/auth/login", "/api/auth/refresh", "/api/auth/logout", "/api/health"]);
const readMethods = new Set(["GET", "HEAD", "OPTIONS"]);

function contentSecurityPolicy(nonce: string) {
  return [
    "default-src 'self'",
    // Next.js puts the nonce on its own scripts. Development tools need eval.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isProduction ? "" : " 'unsafe-eval'"}`,
    // Charts and toasts set style attributes.
    "style-src 'self' 'unsafe-inline'",
    // The shop's logo may be on another https site.
    "img-src 'self' data: blob: https:",
    "worker-src 'self'",
    "font-src 'self' data:",
    `connect-src 'self'${isProduction ? "" : " ws: wss:"}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function nextWithPolicy(request: NextRequest) {
  const policy = contentSecurityPolicy(btoa(crypto.randomUUID()));
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

function addTransportSecurity(request: NextRequest, response: NextResponse) {
  const protocol = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol;
  if (isProduction && protocol.startsWith("https")) {
    response.headers.set("Strict-Transport-Security", "max-age=31536000");
  }

  return response;
}

function handle(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl;
  const accessToken = request.cookies.get(ACCESS_COOKIE_NAME)?.value;
  const payload = accessToken ? verifyAccessToken(accessToken) : null;

  if (pathname.startsWith("/api/")) {
    if (!readMethods.has(request.method) && !hasValidSameOrigin(request.headers)) {
      return NextResponse.json({ success: false, message: "Invalid request origin" }, { status: 403 });
    }

    if (!payload && !publicApis.has(pathname)) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.next();
  }

  if (pathname === "/login" && payload) {
    if (!searchParams.has("ended")) {
      return NextResponse.redirect(new URL(safeNextPath(searchParams.get("next")), request.url));
    }

    // The session was ended on the server while its token is still valid.
    const response = nextWithPolicy(request);
    clearAuthCookies(response);
    return response;
  }

  if (!payload && !publicPages.has(pathname)) {
    // The login page renews the session when it can and then returns here.
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    loginUrl.searchParams.delete("_rsc");
    return NextResponse.redirect(loginUrl);
  }

  return nextWithPolicy(request);
}

export function proxy(request: NextRequest) {
  return addTransportSecurity(request, handle(request));
}

export const config = {
  // Restoring a backup checks its own request, because its body can be very large.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|uploads/|icons/|sw\\.js$|api/backup/restore).*)"],
};
