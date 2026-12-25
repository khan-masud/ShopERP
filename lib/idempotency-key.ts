type StoredKey = { body: string; key: string };

/**
 * Gives a request the same key until it succeeds. When the answer to a sale is lost
 * and the cashier tries again, even after reloading the page, the server recognises
 * the key and does not make a second sale. A changed request gets a new key.
 */
export function createIdempotencyKeys(name: string, makeKey = () => `${name}-${randomId()}`) {
  const storageKey = `shoperp.request.${name}`;
  let current: StoredKey | null = null;

  function read(): StoredKey | null {
    if (current) return current;

    try {
      return JSON.parse(window.sessionStorage.getItem(storageKey) ?? "null") as StoredKey | null;
    } catch {
      return null;
    }
  }

  return {
    keyFor(body: string) {
      const existing = read();
      current = existing?.body === body ? existing : { body, key: makeKey() };

      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify(current));
      } catch {
        // The key in memory still protects against a second click.
      }

      return current.key;
    },
    /** Call this when the request succeeded, so the next one counts as new. */
    clear() {
      current = null;

      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // Nothing was stored.
      }
    },
  };
}

function randomId() {
  // randomUUID is missing on plain http, which is how many shops open the app.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Without letters and digits that look alike, because people read it from a receipt. */
const NUMBER_LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** A number for a sale that is unique without asking the server, like 7K3M-9QXA-2BVD. */
export function saleNumber() {
  const letters = Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (byte) => NUMBER_LETTERS[byte % NUMBER_LETTERS.length],
  ).join("");
  return letters.replace(/(.{4})(?=.)/g, "$1-");
}
