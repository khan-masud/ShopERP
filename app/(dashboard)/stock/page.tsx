"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  ChevronLeft,
  ChevronRight,
  History,
  Layers,
  Package,
  Search,
} from "lucide-react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { type PickedProduct, ProductPicker } from "@/components/common/ProductPicker";
import { useSession } from "@/components/providers/SessionProvider";
import { TransferDialog, TransferList } from "@/components/stock/Transfers";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { StatCard } from "@/components/ui/StatCard";
import { callApi } from "@/lib/api";
import { formatQuantity } from "@/lib/quantity";
import { useBranches } from "@/lib/use-branches";
import { formatDateTime, formatTaka } from "@/lib/utils";

type StockStatusFilter = "all" | "low_stock" | "out_of_stock";

type StockProduct = {
  id: string;
  name: string;
  sku: string;
  category: string;
  stock: number;
  min_stock: number;
  buy_price: string;
  sell_price: string;
};

type StockHistoryItem = {
  id: string;
  product_id: string;
  product_name: string;
  change_type: "restock" | "sale" | "adjustment" | "transfer";
  quantity_change: number;
  quantity_before: number;
  quantity_after: number;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
};

type StockResponse = {
  products: StockProduct[];
  products_pagination: {
    page: number;
    page_size: number;
    total_count: number;
    total_pages: number;
  };
  history: StockHistoryItem[];
  history_pagination: {
    page: number;
    page_size: number;
    total_count: number;
    total_pages: number;
  };
  summary: {
    total_products: number;
    low_stock_count: number;
    out_of_stock_count: number;
    total_stock: number;
  };
};

type ApiSuccess<T> = {
  success: true;
  data: T;
};

type ApiErrorPayload = {
  success: false;
  message?: string;
};

async function fetchStock(
  search: string,
  stockStatus: StockStatusFilter,
  selectedProductId: string,
  productPage: number,
  productPageSize: number,
  historyPage: number,
  historyPageSize: number,
) {
  const params = new URLSearchParams();

  if (search.trim()) params.set("q", search.trim());
  if (stockStatus !== "all") params.set("stockStatus", stockStatus);
  if (selectedProductId) params.set("productId", selectedProductId);
  params.set("page", String(productPage));
  params.set("pageSize", String(productPageSize));
  params.set("historyPage", String(historyPage));
  params.set("historyPageSize", String(historyPageSize));

  const query = params.toString();
  const res = await fetch(query ? `/api/stock?${query}` : "/api/stock", {
    cache: "no-store",
  });

  const payload = (await res.json()) as ApiSuccess<StockResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) {
    throw new Error((payload as ApiErrorPayload).message ?? "Failed to load stock data");
  }

  return payload.data;
}

export default function StockPage() {
  const t = useT();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [stockStatus, setStockStatus] = useState<StockStatusFilter>("all");
  const [productPage, setProductPage] = useState(1);
  const productPageSize = 50;
  const [historyPage, setHistoryPage] = useState(1);
  const historyPageSize = 20;
  const [activeProduct, setActiveProduct] = useState<PickedProduct | null>(null);
  const [isTransferring, setIsTransferring] = useState(false);
  const { user, can } = useSession();
  const { branches } = useBranches();
  const selectedProductId = activeProduct?.id ?? "";
  const [changeType, setChangeType] = useState<"restock" | "adjustment">("restock");
  const [quantityChange, setQuantityChange] = useState("");
  const [note, setNote] = useState("");
  const [showApplyConfirm, setShowApplyConfirm] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: [
      "stock-module",
      search,
      stockStatus,
      selectedProductId,
      productPage,
      productPageSize,
      historyPage,
      historyPageSize,
    ],
    queryFn: () =>
      fetchStock(
        search,
        stockStatus,
        selectedProductId,
        productPage,
        productPageSize,
        historyPage,
        historyPageSize,
      ),
  });

  const products = useMemo(() => data?.products ?? [], [data]);
  const productsPagination = data?.products_pagination ?? {
    page: productPage,
    page_size: productPageSize,
    total_count: products.length,
    total_pages: 1,
  };

  const history = data?.history ?? [];
  const historyPagination = data?.history_pagination ?? {
    page: historyPage,
    page_size: historyPageSize,
    total_count: history.length,
    total_pages: 1,
  };

  const summary = data?.summary ?? {
    total_products: 0,
    low_stock_count: 0,
    out_of_stock_count: 0,
    total_stock: 0,
  };

  const adjustMutation = useMutation({
    mutationFn: async () => {
      if (!selectedProductId) throw new Error("Please select a product");
      const delta = Number(quantityChange);
      if (!delta || isNaN(delta)) throw new Error("Invalid quantity");

      await callApi("/api/stock", {
        method: "POST",
        body: {
          product_id: selectedProductId,
          change_type: changeType,
          quantity_change: delta,
          note: note.trim() || null,
        },
      });
    },
    onSuccess: () => {
      toast.success(t("Stock updated successfully"));
      setShowApplyConfirm(false);
      setQuantityChange("");
      setNote("");
      setActiveProduct(null);
      queryClient.invalidateQueries({ queryKey: ["stock-module"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["products-summary-static"] });
    },
    onError: (err: Error) => toast.error(t(err.message)),
  });

  function handleApplyClick() {
    if (!selectedProductId) {
      toast.error(t("Please select a product first"));
      return;
    }
    const delta = Number(quantityChange);
    if (!delta || isNaN(delta)) {
      toast.error(t("Please enter a valid quantity change"));
      return;
    }
    setShowApplyConfirm(true);
  }

  function getHistoryTypeBadge(type: StockHistoryItem["change_type"]) {
    if (type === "restock") return <Badge variant="success">{t("Restock")}</Badge>;
    if (type === "sale") return <Badge variant="default">{t("Sale")}</Badge>;
    if (type === "transfer") return <Badge variant="info">{t("Transfer")}</Badge>;
    return <Badge variant="purple">{t("Adjustment")}</Badge>;
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setStockStatus("all");
            setProductPage(1);
          }}
          className="block w-full cursor-pointer text-left"
        >
          <StatCard
            title={t("Total Stock Units")}
            value={formatQuantity(summary.total_stock)}
            accent="slate"
            icon={<Layers size={15} />}
            hint={t("{totalProducts} distinct SKUs in catalog", { totalProducts: summary.total_products })}
          />
        </button>

        <button
          type="button"
          onClick={() => {
            setStockStatus((prev) => (prev === "low_stock" ? "all" : "low_stock"));
            setProductPage(1);
          }}
          className="block w-full cursor-pointer text-left"
        >
          <StatCard
            title={t("Low Stock Watchlist")}
            value={String(summary.low_stock_count)}
            accent="orange"
            icon={<AlertTriangle size={15} />}
            hint={stockStatus === "low_stock" ? t("Filter active") : t("Below reorder threshold")}
          />
        </button>

        <button
          type="button"
          onClick={() => {
            setStockStatus((prev) => (prev === "out_of_stock" ? "all" : "out_of_stock"));
            setProductPage(1);
          }}
          className="block w-full cursor-pointer text-left"
        >
          <StatCard
            title={t("Stock Exhausted")}
            value={String(summary.out_of_stock_count)}
            accent={summary.out_of_stock_count > 0 ? "red" : "slate"}
            icon={<Package size={15} />}
            hint={stockStatus === "out_of_stock" ? t("Filter active") : t("Zero quantity left")}
          />
        </button>

        <StatCard
          title={t("Catalog SKUs")}
          value={String(summary.total_products)}
          accent="blue"
          icon={<Boxes size={15} />}
          hint={t("Tracked inventory items")}
        />
      </div>

      <Card className="p-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-semibold tracking-tight text-slate-900">
              {t("Apply Stock Adjustment / Restock")}
            </h3>
            <p className="text-xs text-slate-500">
              {t("Correct a count, or add goods without a purchase. Goods from a supplier go in under Purchases.")}
            </p>
          </div>
          {branches.length > 1 && can("stock", "edit") ? (
            <Button size="sm" variant="secondary" onClick={() => setIsTransferring(true)}>
              <ArrowLeftRight size={14} />
              {t("Send to another branch")}
            </Button>
          ) : null}
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-12">
          <div className="xl:col-span-4">
            {activeProduct ? (
              <>
                <p className="text-xs font-medium text-slate-700">{t("Product")}</p>
                <div className="mt-1 flex h-9 items-center justify-between gap-2 rounded-lg border border-slate-200/90 px-3 text-xs">
                  <span className="truncate font-semibold text-slate-900">{activeProduct.name}</span>
                  <span className="shrink-0 tabular-nums text-slate-500">
                    {formatQuantity(activeProduct.stock, activeProduct.unit)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveProduct(null)}
                    className="shrink-0 font-medium text-blue-600 hover:underline"
                  >
                    {t("Change")}
                  </button>
                </div>
              </>
            ) : (
              <ProductPicker label={t("Select Product *")} onPick={setActiveProduct} />
            )}
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="stock-action-type" className="block text-xs font-medium text-slate-700">{t("Action Type *")}</label>
            <select
              id="stock-action-type"
              value={changeType}
              onChange={(e) => setChangeType(e.target.value as "restock" | "adjustment")}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-700 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            >
              <option value="restock">{t("Restock (+)")}</option>
              <option value="adjustment">{t("Adjustment (+/-)")}</option>
            </select>
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="stock-quantity-delta" className="block text-xs font-medium text-slate-700">{t("Quantity Delta *")}</label>
            <input
              id="stock-quantity-delta"
              type="number"
              step={activeProduct?.allow_fraction ? 0.001 : 1}
              placeholder={changeType === "restock" ? t("e.g. {example}", { example: "50" }) : t("e.g. -5 or 10")}
              value={quantityChange}
              onChange={(e) => setQuantityChange(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 tabular-nums font-mono"
            />
          </div>

          <div className="xl:col-span-3">
            <label htmlFor="stock-adjustment-reason-note" className="block text-xs font-medium text-slate-700">{t("Adjustment Reason / Note")}</label>
            <input
              id="stock-adjustment-reason-note"
              type="text"
              placeholder={t("e.g. Damaged batch / Supplier PO#492")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <div className="flex items-end xl:col-span-1">
            <Button
              onClick={handleApplyClick}
              disabled={adjustMutation.isPending || !selectedProductId}
              size="sm"
              className="h-9 w-full bg-primary hover:bg-primary-hover text-white font-semibold shadow-xs"
            >
              {t("Apply")}
            </Button>
          </div>
        </div>
      </Card>

      <Modal
        isOpen={showApplyConfirm}
        onClose={() => setShowApplyConfirm(false)}
        title={t("Confirm Inventory Adjustment")}
        maxWidth="sm"
      >
        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600">
            {t("You are about to modify the live inventory level for this product.")}
          </p>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">{t("Product:")}</span>
              <span className="font-semibold text-slate-900">{activeProduct?.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t("Current Stock:")}</span>
              <span className="font-mono text-slate-900">{formatQuantity(activeProduct?.stock, activeProduct?.unit)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t("Change:")}</span>
              <span className="font-mono font-bold text-blue-600">
                {Number(quantityChange) > 0 ? `+${quantityChange}` : quantityChange}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2">
              <span className="text-slate-500">{t("Projected Stock:")}</span>
              <span className="font-mono font-bold text-slate-900">
                {formatQuantity((activeProduct?.stock ?? 0) + Number(quantityChange), activeProduct?.unit)}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowApplyConfirm(false)}
              disabled={adjustMutation.isPending}
            >
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="bg-primary hover:bg-primary-hover text-white"
              onClick={() => adjustMutation.mutate()}
              disabled={adjustMutation.isPending}
              isLoading={adjustMutation.isPending}
            >
              {t("Confirm Adjustment")}
            </Button>
          </div>
        </div>
      </Modal>

      <div className="grid gap-6 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-7">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 p-4">
              <div>
                <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                  {t("Live Stock Status")}
                </h3>
                <p className="text-xs text-slate-500">{t("Stock in {branchName}, and when to buy again", { branchName: user.branch_name })}</p>
              </div>

              <div className="relative w-48">
                <Search size={13} className="absolute left-2.5 top-2 text-slate-400" />
                <input
                  type="text"
                  placeholder={t("Filter stock...")}
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setProductPage(1);
                  }}
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-7 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="p-3 text-left">{t("Product")}</th>
                    <th className="p-3 text-left">SKU</th>
                    <th className="p-3 text-right">{t("Cost")}</th>
                    <th className="p-3 text-right">{t("Selling")}</th>
                    <th className="p-3 text-right">{t("In Stock")}</th>
                    <th className="p-3 text-right">{t("Min Stock")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400">
                        {t("Loading stock levels...")}
                      </td>
                    </tr>
                  ) : products.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400">
                        {isError ? t("Could not load the stock. Try again.") : t("No product stock matches found.")}
                      </td>
                    </tr>
                  ) : (
                    products.map((p) => {
                      const isLow = p.stock <= p.min_stock && p.stock > 0;
                      const isOut = p.stock <= 0;
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="p-3 font-semibold text-slate-900">{p.name}</td>
                          <td className="p-3 font-mono text-[11px] text-slate-500">{p.sku}</td>
                          <td className="p-3 text-right tabular-nums text-slate-600">
                            {formatTaka(p.buy_price)}
                          </td>
                          <td className="p-3 text-right tabular-nums font-semibold text-slate-900">
                            {formatTaka(p.sell_price)}
                          </td>
                          <td className="p-3 text-right">
                            {isOut ? (
                              <Badge variant="danger" size="sm">
                                {t("{quantity} Out", { quantity: formatQuantity(p.stock) })}
                              </Badge>
                            ) : isLow ? (
                              <Badge variant="warning" size="sm" dot>
                                {t("{quantity} Low", { quantity: formatQuantity(p.stock) })}
                              </Badge>
                            ) : (
                              <span className="font-bold text-slate-900 tabular-nums">{formatQuantity(p.stock)}</span>
                            )}
                          </td>
                          <td className="p-3 text-right tabular-nums text-slate-500 font-mono">
                            {formatQuantity(p.min_stock)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 p-3 text-xs text-slate-500">
              <span>{t("{totalCount} total items", { totalCount: productsPagination.total_count })}</span>
              <div className="flex items-center gap-1">
                <Button
                  size="xs"
                  aria-label={t("Previous page")}
                  variant="secondary"
                  onClick={() => setProductPage((p) => Math.max(p - 1, 1))}
                  disabled={productPage <= 1}
                >
                  <ChevronLeft size={12} />
                </Button>
                <span className="px-2 font-mono text-[11px]">
                  {productPage} / {productsPagination.total_pages}
                </span>
                <Button
                  size="xs"
                  aria-label={t("Next page")}
                  variant="secondary"
                  onClick={() => setProductPage((p) => Math.min(p + 1, productsPagination.total_pages))}
                  disabled={productPage >= productsPagination.total_pages}
                >
                  <ChevronRight size={12} />
                </Button>
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-3 xl:col-span-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 p-4">
              <div>
                <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                  {t("Stock Movement Log")}
                </h3>
                <p className="text-xs text-slate-500">{t("Audit trail of all inventory shifts")}</p>
              </div>
              <History size={15} className="text-slate-400" />
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="px-2 py-3 text-left">{t("Product")}</th>
                    <th className="px-2 py-3 text-left">{t("Type")}</th>
                    <th className="px-2 py-3 text-right">{t("Delta")}</th>
                    <th className="px-2 py-3 text-right">{t("After")}</th>
                    <th className="px-2 py-3 text-right">{t("Date")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-400">
                        {t("No movement history recorded.")}
                      </td>
                    </tr>
                  ) : (
                    history.map((h) => {
                      const isPositive = h.quantity_change > 0;
                      return (
                        <tr key={h.id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="px-2 py-3">
                            <p className="font-semibold text-slate-900 truncate max-w-[120px]">
                              {h.product_name}
                            </p>
                            {h.note ? <p className="text-[10px] text-slate-400">{h.note}</p> : null}
                          </td>
                          <td className="px-2 py-3">{getHistoryTypeBadge(h.change_type)}</td>
                          <td className="px-2 py-3 text-right font-mono font-semibold tabular-nums">
                            <span className={isPositive ? "text-emerald-600" : "text-rose-600"}>
                              {isPositive ? "+" : ""}
                              {formatQuantity(h.quantity_change)}
                            </span>
                          </td>
                          <td className="px-2 py-3 text-right font-mono text-slate-700 tabular-nums">
                            {formatQuantity(h.quantity_after)}
                          </td>
                          <td className="whitespace-nowrap px-2 py-3 text-right text-slate-400 tabular-nums text-[11px]">
                            {formatDateTime(h.created_at).split(" ").map((part) => (
                              <span key={part} className="block">{part}</span>
                            ))}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 p-3 text-xs text-slate-500">
              <span>{t("{totalCount} records", { totalCount: historyPagination.total_count })}</span>
              <div className="flex items-center gap-1">
                <Button
                  size="xs"
                  aria-label={t("Previous page")}
                  variant="secondary"
                  onClick={() => setHistoryPage((p) => Math.max(p - 1, 1))}
                  disabled={historyPage <= 1}
                >
                  <ChevronLeft size={12} />
                </Button>
                <span className="px-2 font-mono text-[11px]">
                  {historyPage} / {historyPagination.total_pages}
                </span>
                <Button
                  size="xs"
                  aria-label={t("Next page")}
                  variant="secondary"
                  onClick={() => setHistoryPage((p) => Math.min(p + 1, historyPagination.total_pages))}
                  disabled={historyPage >= historyPagination.total_pages}
                >
                  <ChevronRight size={12} />
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {branches.length > 1 ? <TransferList /> : null}
      {isTransferring ? <TransferDialog onClose={() => setIsTransferring(false)} /> : null}
    </div>
  );
}
