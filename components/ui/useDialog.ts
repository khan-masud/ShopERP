import { useEffect, useEffectEvent, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open dialogs, the newest last. Only the newest one reacts to the keyboard. */
const openDialogs: HTMLElement[] = [];

/** Keeps the keyboard inside an open dialog and gives the focus back when it closes. */
export function useDialog(ref: RefObject<HTMLElement | null>, isOpen: boolean, onClose: () => void) {
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const dialog = ref.current;
    if (!dialog || openDialogs.at(-1) !== dialog) return;

    if (event.key === "Escape") {
      onClose();
      return;
    }

    if (event.key !== "Tab") return;

    const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (item) => item.getClientRects().length > 0,
    );
    const first = items[0];
    const last = items.at(-1);
    const focused = document.activeElement;

    if (!first || !last) {
      event.preventDefault();
    } else if (event.shiftKey && (focused === first || !dialog.contains(focused) || focused === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (focused === last || !dialog.contains(focused))) {
      event.preventDefault();
      first.focus();
    }
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!isOpen || !dialog) return;

    const previousFocus = document.activeElement as HTMLElement | null;
    const listener = (event: KeyboardEvent) => handleKeyDown(event);

    openDialogs.push(dialog);
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", listener);
    if (!dialog.contains(previousFocus)) {
      dialog.focus();
    }

    return () => {
      openDialogs.splice(openDialogs.indexOf(dialog), 1);
      window.removeEventListener("keydown", listener);
      if (openDialogs.length === 0) {
        document.body.style.overflow = "";
      }
      previousFocus?.focus?.();
    };
  }, [isOpen, ref]);
}
