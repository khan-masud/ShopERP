/** Browsers only allow this on https and on localhost. */
export const canOpenOffline = () =>
  typeof navigator !== "undefined" && "serviceWorker" in navigator && window.isSecureContext;

/** Keeps the POS page on this device, so it opens without a connection. */
export async function savePosPage() {
  if (!canOpenOffline() || process.env.NODE_ENV !== "production") return;

  await navigator.serviceWorker.register("/sw.js");
  const { active } = await navigator.serviceWorker.ready;
  active?.postMessage("save-pos");
}

/** The saved page shows who was signed in, so it goes when that person signs out. */
export async function removeSavedPages() {
  if (typeof caches === "undefined") return;

  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith("shoperp-pages")).map((name) => caches.delete(name)));
}
