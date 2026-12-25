/** Opens a page with a full reload, so nothing from the last session stays in memory. */
export function openWithReload(path: string) {
  window.location.href = new URL(path, window.location.origin).href;
}
