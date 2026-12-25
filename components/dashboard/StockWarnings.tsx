"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useT } from "@/components/providers/LanguageProvider";
import { formatQuantity } from "@/lib/quantity";
import { AlertCircle, AlertTriangle, X } from "lucide-react";

const lowStockDismissKey = "shoperp.warning.dismiss.low";
const outOfStockDismissKey = "shoperp.warning.dismiss.out";

type StockWarningItem = {
  id: string;
  name: string;
  unit: string;
  stock: number;
  min_stock: number;
};

function buildNamesText(items: StockWarningItem[]) {
  return items
    .map((item) => `${item.name} (${formatQuantity(item.stock, item.unit)})`)
    .join(", ");
}

function buildSignature(items: StockWarningItem[]) {
  return [...items]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((item) => `${item.id}:${item.stock}:${item.min_stock}`)
    .join("|");
}

function readSessionValue(key: string) {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSessionValue(key: string, value: string) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage write errors.
  }
}

export function StockWarnings({
  lowStockProducts,
  outOfStockProducts,
}: {
  lowStockProducts: StockWarningItem[];
  outOfStockProducts: StockWarningItem[];
}) {
  const t = useT();
  const lowSignature = useMemo(() => buildSignature(lowStockProducts), [lowStockProducts]);
  const outSignature = useMemo(() => buildSignature(outOfStockProducts), [outOfStockProducts]);

  const isHydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const persistedLowSignature = isHydrated ? readSessionValue(lowStockDismissKey) : null;
  const persistedOutSignature = isHydrated ? readSessionValue(outOfStockDismissKey) : null;

  const [dismissedLowOverride, setDismissedLowOverride] = useState<string | null>(null);
  const [dismissedOutOverride, setDismissedOutOverride] = useState<string | null>(null);

  const dismissedLowSignature = dismissedLowOverride ?? persistedLowSignature;
  const dismissedOutSignature = dismissedOutOverride ?? persistedOutSignature;

  function dismissLowStockWarning() {
    setDismissedLowOverride(lowSignature);
    writeSessionValue(lowStockDismissKey, lowSignature);
  }

  function dismissOutOfStockWarning() {
    setDismissedOutOverride(outSignature);
    writeSessionValue(outOfStockDismissKey, outSignature);
  }

  const showLowStock = lowStockProducts.length > 0 && dismissedLowSignature !== lowSignature;
  const showOutOfStock = outOfStockProducts.length > 0 && dismissedOutSignature !== outSignature;

  if (lowStockProducts.length === 0 && outOfStockProducts.length === 0) {
    return null;
  }

  if (!isHydrated) {
    return null;
  }

  return (
    <div className="space-y-2.5">
      {showOutOfStock && outOfStockProducts.length > 0 ? (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 text-rose-900 shadow-2xs">
          <div className="flex items-start gap-2.5">
            <AlertCircle size={17} className="mt-0.5 shrink-0 text-rose-600" />
            <div>
              <p className="text-xs font-semibold">{t("Stock Exhausted ({count} items)", { count: outOfStockProducts.length })}</p>
              <p className="mt-0.5 text-xs text-rose-700 leading-relaxed">{buildNamesText(outOfStockProducts)}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={dismissOutOfStockWarning}
            className="rounded-lg p-1 text-rose-500 hover:bg-rose-100 hover:text-rose-800 transition-colors"
            aria-label={t("Dismiss out of stock warning")}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      {showLowStock && lowStockProducts.length > 0 ? (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-amber-900 shadow-2xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-600" />
            <div>
              <p className="text-xs font-semibold">{t("Low Stock Threshold Reached ({count} items)", { count: lowStockProducts.length })}</p>
              <p className="mt-0.5 text-xs text-amber-700 leading-relaxed">{buildNamesText(lowStockProducts)}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={dismissLowStockWarning}
            className="rounded-lg p-1 text-amber-500 hover:bg-amber-100 hover:text-amber-800 transition-colors"
            aria-label={t("Dismiss low stock warning")}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

