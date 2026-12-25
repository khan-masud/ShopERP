"use client";

import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { useT } from "@/components/providers/LanguageProvider";
import { Input } from "@/components/ui/Input";
import { callApi } from "@/lib/api";
import { formatQuantity } from "@/lib/quantity";

export type PickedProduct = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  allow_fraction: number;
  stock: number;
  buy_price?: string;
};

/** Type a name or scan a barcode, and choose. */
export function ProductPicker({
  label,
  onPick,
}: {
  label: string;
  onPick: (product: PickedProduct) => void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const query = useDeferredValue(text.trim());
  const search = (value: string) =>
    callApi<{ products: PickedProduct[] }>(`/api/products?${new URLSearchParams({ q: value, pageSize: "8" })}`);
  const { data, error } = useQuery({
    queryKey: ["product-picker", query],
    queryFn: () => search(query),
    enabled: query.length > 0,
  });

  function pick(product: PickedProduct) {
    onPick(product);
    setText("");
  }

  async function pickExact(value: string) {
    const code = value.trim().toLowerCase();
    if (!code) return;

    const { products } = await search(value.trim());
    const match = products.find((product) => product.sku.toLowerCase() === code);
    if (match ?? products.length === 1) pick(match ?? products[0]);
  }

  return (
    <div className="space-y-1.5">
      <Input
        label={label}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void pickExact(event.currentTarget.value).catch(() => undefined);
          }
        }}
        placeholder={t("Name or barcode")}
        leftIcon={<Search size={14} />}
        autoComplete="off"
      />
      {query && data ? (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200">
          {data.products.map((product) => (
            <button
              key={product.id}
              type="button"
              onClick={() => pick(product)}
              className="flex w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-2 text-left text-xs last:border-0 hover:bg-slate-50"
            >
              <span>
                <span className="font-medium text-slate-900">{product.name}</span>
                <span className="block font-mono text-[11px] text-slate-500">{product.sku}</span>
              </span>
              <span className="shrink-0 tabular-nums text-slate-500">
                {formatQuantity(product.stock, product.unit)}
              </span>
            </button>
          ))}
          {data.products.length === 0 ? (
            <p className="px-3 py-3 text-xs text-slate-500">{t("No product found")}</p>
          ) : null}
        </div>
      ) : null}
      {error ? <p className="text-xs text-rose-700">{t(error.message)}</p> : null}
    </div>
  );
}
