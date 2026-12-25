"use client";

import { openWithReload } from "@/lib/full-reload";

const SESSION_PATHS = ["/api/auth/login", "/api/auth/refresh", "/api/auth/logout"];

/** Null means there was no answer, so the sign-in may still be good. */
let pendingRefresh: Promise<boolean | null> | null = null;

function refreshSession(send: typeof fetch) {
  // Many requests can fail at the same moment, but one refresh is enough for all.
  pendingRefresh ??= send("/api/auth/refresh", { method: "POST" })
    .then((response) => response.ok)
    .catch(() => null)
    .finally(() => {
      pendingRefresh = null;
    });

  return pendingRefresh;
}

function apiPath(input: RequestInfo | URL) {
  const url = new URL(input instanceof Request ? input.url : input, window.location.href);
  return url.origin === window.location.origin && url.pathname.startsWith("/api/")
    ? url.pathname
    : null;
}

/**
 * Renews the short-lived sign-in when the server answers 401 and sends the request
 * again, so a cashier is not signed out in the middle of a sale.
 */
export function installSessionRefresh() {
  const send = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    const path = apiPath(input);
    if (!path || SESSION_PATHS.includes(path)) {
      return send(input, init);
    }

    // A Request can be read once only, so keep a copy for the second attempt.
    const retryInput = input instanceof Request ? input.clone() : input;
    const response = await send(input, init);
    if (response.status !== 401) {
      return response;
    }

    const isRenewed = await refreshSession(send);
    if (isRenewed) {
      return send(retryInput, init);
    }

    if (isRenewed === false && window.location.pathname !== "/login") {
      const next = `${window.location.pathname}${window.location.search}`;
      openWithReload(`/login?next=${encodeURIComponent(next)}`);
    }

    return response;
  };
}
