/*
 * Lets the POS open without a connection. It keeps the POS page with its scripts and
 * nothing else: sales, customers and prices never go into this cache.
 */
const PAGES = "shoperp-pages-v1";
const ASSETS = "shoperp-assets-v1";
const POS = "/pos";
const NAVIGATION_TIMEOUT_MS = 6000;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("shoperp-") && ![PAGES, ASSETS].includes(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

/** Not a redirect to the sign-in page, and not an error. */
const isPosPage = (response) => response.ok && !response.redirected;

async function savePos(response) {
  const page = response.clone();
  const html = await response.text();
  const needed = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)?]+/g) ?? [])];
  const assets = await caches.open(ASSETS);

  // The page is saved last, so a saved page always has all its scripts.
  await Promise.all(
    needed.map(async (url) => {
      if (await assets.match(url)) return;
      const asset = await fetch(url);
      if (!asset.ok) throw new Error(`Could not save ${url}`);
      await assets.put(url, asset);
    }),
  );
  await (await caches.open(PAGES)).put(POS, page);
  await removeOldAssets(assets, needed);
}

/** After an update the scripts of the old version are of no use. Fonts have no page to name them. */
async function removeOldAssets(assets, needed) {
  const keep = new Set(needed);
  for (const request of await assets.keys()) {
    const { pathname } = new URL(request.url);
    if (/\.(js|css)$/.test(pathname) && !keep.has(pathname)) await assets.delete(request);
  }
}

self.addEventListener("message", (event) => {
  if (event.data === "save-pos") {
    event.waitUntil(
      fetch(POS, { credentials: "same-origin" })
        .then((response) => (isPosPage(response) ? savePos(response) : undefined))
        .catch(() => undefined),
    );
  }
});

const offlinePage = () =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>No connection</title>
<body style="font-family:system-ui,sans-serif;max-width:28rem;margin:20vh auto;padding:0 1.5rem;color:#0f172a;line-height:1.6">
<h1 style="font-size:1.25rem">No connection</h1>
<p>This page needs the server. You can keep selling in the POS.</p>
<p>ইন্টারনেট বা সার্ভার পাওয়া যাচ্ছে না। POS থেকে বিক্রি চালিয়ে যেতে পারবেন।</p>
<p><a href="/pos">POS</a></p></body></html>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );

async function openPage(event, url) {
  const isPos = url.pathname === POS;
  const saved = isPos ? await (await caches.open(PAGES)).match(POS) : undefined;

  try {
    const response = await fetch(event.request, {
      signal: saved ? AbortSignal.timeout(NAVIGATION_TIMEOUT_MS) : undefined,
    });
    if (saved && [502, 503, 504].includes(response.status)) return saved;
    return response;
  } catch {
    return saved ?? offlinePage();
  }
}

async function openAsset(request) {
  const saved = await (await caches.open(ASSETS)).match(request.url);
  if (saved) return saved;

  const response = await fetch(request);
  if (response.ok && /\.woff2$/.test(new URL(request.url).pathname)) {
    await (await caches.open(ASSETS)).put(request.url, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(openPage(event, url));
  } else if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(openAsset(event.request));
  }
});
