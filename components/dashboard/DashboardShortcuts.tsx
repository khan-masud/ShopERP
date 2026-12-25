"use client";

import { useT } from "@/components/providers/LanguageProvider";
import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Boxes, ClipboardList, FileClock, ShoppingCart } from "lucide-react";

type ShortcutConfig = {
  id: string;
  label: string;
  description: string;
  href: string;
  key: string;
  hotkey: string;
  icon: typeof ShoppingCart;
};

const allShortcuts: ShortcutConfig[] = [
  {
    id: "new-sale",
    label: "Point of Sale",
    description: "Launch checkout counter",
    href: "/pos",
    key: "n",
    hotkey: "Alt+N",
    icon: ShoppingCart,
  },
  {
    id: "add-product",
    label: "Product Catalog",
    description: "Manage products & prices",
    href: "/products",
    key: "p",
    hotkey: "Alt+P",
    icon: Boxes,
  },
  {
    id: "edit-stock",
    label: "Stock Movement",
    description: "Restock & adjustments",
    href: "/stock",
    key: "k",
    hotkey: "Alt+K",
    icon: ClipboardList,
  },
  {
    id: "sales-history",
    label: "Sales History",
    description: "Invoices & credit dues",
    href: "/sales",
    key: "h",
    hotkey: "Alt+H",
    icon: FileClock,
  },
];

export function DashboardShortcuts({ allowed }: { allowed: Record<string, boolean> }) {
  const t = useT();
  const router = useRouter();
  const shortcuts = useMemo(() => allShortcuts.filter((item) => allowed[item.href]), [allowed]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      const isTypingTarget =
        tagName === "input" ||
        tagName === "textarea" ||
        tagName === "select" ||
        Boolean(target?.isContentEditable);

      if (isTypingTarget) {
        return;
      }

      const key = event.key.toLowerCase();
      const shortcut = shortcuts.find((item) => item.key === key);

      if (!shortcut) {
        return;
      }

      event.preventDefault();
      router.push(shortcut.href);
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [router, shortcuts]);

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {shortcuts.map((shortcut) => {
        const Icon = shortcut.icon;
        return (
          <button
            key={shortcut.id}
            type="button"
            onClick={() => router.push(shortcut.href)}
            className="group flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-3.5 text-left shadow-2xs transition-all hover:border-slate-300 hover:shadow-xs cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700 group-hover:bg-primary group-hover:text-white transition-colors">
                <Icon size={14} />
              </div>
              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-mono text-slate-500">
                {shortcut.hotkey}
              </span>
            </div>

            <div className="mt-3">
              <p className="text-xs font-semibold text-slate-900 group-hover:text-blue-600 transition-colors">
                {t(shortcut.label)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">{t(shortcut.description)}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

