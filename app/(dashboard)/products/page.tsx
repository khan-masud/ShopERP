"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Barcode,
  Boxes,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Copy,
  DollarSign,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import toast from "react-hot-toast";
import { z } from "zod";
import { useT } from "@/components/providers/LanguageProvider";
import { BarcodeLabels } from "@/components/products/BarcodeLabels";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SlideOver } from "@/components/ui/SlideOver";
import { StatCard } from "@/components/ui/StatCard";
import { formatQuantity, isMeasuredUnit } from "@/lib/quantity";
import { formatDate, formatTaka, getRuntimeSiteSettings, shopDateKey } from "@/lib/utils";

type Product = {
  id: string;
  name: string;
  category: string;
  sku: string;
  unit: string;
  /** Missing for people who may not see it. */
  buy_price?: string;
  sell_price: string;
  /** Sold in parts of a unit, like 1.25 kg. */
  allow_fraction: number;
  /** In the branch you work in. */
  stock: number;
  total_stock: number;
  min_stock: number;
  supplier: string | null;
  expiry_date: string | null;
  is_active: number;
};

const createProductSchema = z.object({
  name: z.string().min(2, "Product name must be at least 2 characters"),
  category: z.string().trim().min(2, "Category must be at least 2 characters").max(60),
  sku: z.string().optional(),
  unit: z.string().min(1, "Unit is required"),
  buy_price: z.number().nonnegative("Buy price must be non-negative"),
  sell_price: z.number().positive("Sell price must be positive"),
  stock: z.number().nonnegative("Stock must be non-negative"),
  min_stock: z.number().nonnegative("Min stock must be non-negative"),
  supplier: z.string().optional(),
  expiry_date: z.string().optional(),
  allow_fraction: z.boolean(),
}).refine((value) => value.allow_fraction || Number.isInteger(value.stock), {
  message: "Whole units only",
  path: ["stock"],
}).refine((value) => value.allow_fraction || Number.isInteger(value.min_stock), {
  message: "Whole units only",
  path: ["min_stock"],
});

type CreateProductValues = z.infer<typeof createProductSchema>;
type StockStatusFilter = "all" | "low_stock" | "out_of_stock";
type ExpiryStatusFilter = "all" | "expiring_30d";

const defaultProductFormValues: CreateProductValues = {
  name: "",
  category: "Food",
  unit: "pcs",
  stock: 0,
  min_stock: 10,
  buy_price: 0,
  sell_price: 0,
  supplier: "",
  sku: "",
  expiry_date: "",
  allow_fraction: false,
};

type ProductsResponse = {
  products: Product[];
  categories: string[];
  pagination: {
    page: number;
    page_size: number;
    total_count: number;
    total_pages: number;
  };
  summary: {
    low_stock_count: number;
    stock_out_count: number;
    expiring_soon_count: number;
    total_product_value: number | null;
  };
};

async function fetchProducts(
  search: string,
  category: string,
  stockStatus: StockStatusFilter,
  expiryStatus: ExpiryStatusFilter,
  page: number,
  pageSize: number,
) {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (category) params.set("category", category);
  if (stockStatus !== "all") params.set("stockStatus", stockStatus);
  if (expiryStatus !== "all") params.set("expiryStatus", expiryStatus);
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));

  const res = await fetch(`/api/products?${params.toString()}`, {
    cache: "no-store",
  });

  const payload = (await res.json()) as {
    success: boolean;
    data?: ProductsResponse;
    message?: string;
  };

  if (!res.ok || !payload.success) {
    throw new Error(payload.message ?? "Failed to fetch products");
  }

  return payload.data;
}

export default function ProductsPage() {
  const t = useT();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [stockStatus, setStockStatus] = useState<StockStatusFilter>("all");
  const [expiryStatus, setExpiryStatus] = useState<ExpiryStatusFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [showDrawer, setShowDrawer] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);

  const [labelProduct, setLabelProduct] = useState<Product | null>(null);

  const queryClient = useQueryClient();

  const { data, isLoading, isError } = useQuery({
    queryKey: ["products", search, category, stockStatus, expiryStatus, page, pageSize],
    queryFn: () => fetchProducts(search, category, stockStatus, expiryStatus, page, pageSize),
  });

  const { data: summaryData } = useQuery({
    queryKey: ["products-summary-static"],
    queryFn: () => fetchProducts("", "", "all", "all", 1, 1),
    staleTime: 60_000,
  });

  const categories = summaryData?.categories ?? [];
  const products = data?.products ?? [];
  const pagination = data?.pagination ?? {
    page,
    page_size: pageSize,
    total_count: products.length,
    total_pages: 1,
  };
  const totalProductsCount = summaryData?.pagination.total_count ?? 0;
  const lowStockCount = summaryData?.summary.low_stock_count ?? 0;
  const stockOutCount = summaryData?.summary.stock_out_count ?? 0;
  const expiringSoonCount = summaryData?.summary.expiring_soon_count ?? 0;
  const totalProductValue = summaryData?.summary.total_product_value ?? null;

  const form = useForm<CreateProductValues>({
    resolver: zodResolver(createProductSchema),
    defaultValues: defaultProductFormValues,
  });

  const isEditMode = editingProduct !== null;
  const isFraction = useWatch({ control: form.control, name: "allow_fraction" });
  const quantityStep = isFraction ? "0.001" : "1";

  const createMutation = useMutation({
    mutationFn: async (values: CreateProductValues) => {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      const payload = (await res.json()) as { success: boolean; message?: string };
      if (!res.ok || !payload.success) throw new Error(payload.message ?? "Failed to create product");
    },
    onSuccess: () => {
      toast.success(t("Product created successfully"));
      closeDrawer();
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["products-summary-static"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      productId,
      values,
    }: {
      productId: string;
      values: CreateProductValues;
    }) => {
      const res = await fetch(`/api/products/${productId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      const payload = (await res.json()) as { success: boolean; message?: string };
      if (!res.ok || !payload.success) throw new Error(payload.message ?? "Failed to update product");
    },
    onSuccess: () => {
      toast.success(t("Product updated successfully"));
      closeDrawer();
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["products-summary-static"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (productId: string) => {
      const res = await fetch(`/api/products/${productId}`, { method: "DELETE" });
      const payload = (await res.json()) as { success: boolean; message?: string };
      if (!res.ok || !payload.success) throw new Error(payload.message ?? "Failed to delete product");
    },
    onSuccess: (_data, productId) => {
      toast.success(t("Product deleted successfully"));
      if (editingProduct?.id === productId) closeDrawer();
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["products-summary-static"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
    onSettled: () => setDeletingProductId(null),
  });

  function toDateInputValue(value: string | null) {
    if (!value) return "";
    return value.slice(0, 10);
  }

  function openCreateDrawer() {
    setEditingProduct(null);
    form.reset(defaultProductFormValues);
    setShowDrawer(true);
  }

  function openEditDrawer(product: Product) {
    setEditingProduct(product);
    setShowDrawer(true);
    form.reset({
      name: product.name,
      category: product.category,
      sku: product.sku,
      unit: product.unit,
      buy_price: Number(product.buy_price ?? 0),
      sell_price: Number(product.sell_price ?? 0),
      stock: Math.max(product.stock, 0),
      allow_fraction: product.allow_fraction === 1,
      min_stock: Number(product.min_stock ?? 0),
      supplier: product.supplier ?? "",
      expiry_date: toDateInputValue(product.expiry_date),
    });
  }

  function closeDrawer() {
    setShowDrawer(false);
    setEditingProduct(null);
    form.reset(defaultProductFormValues);
  }

  function handleDeleteProduct(product: Product) {
    if (!window.confirm(t("Delete product \"{name}\"?", { name: product.name }))) return;
    setDeletingProductId(product.id);
    deleteMutation.mutate(product.id);
  }

  async function copySku(sku: string) {
    try {
      await navigator.clipboard.writeText(sku);
      toast.success(t("SKU copied to clipboard"));
    } catch {
      toast.error(t("Failed to copy SKU"));
    }
  }

  function getExpiryBadge(expiryDate: string | null) {
    if (!expiryDate) return null;
    const day = 24 * 60 * 60 * 1000;
    const daysLeft = Math.round((Date.parse(expiryDate.slice(0, 10)) - Date.parse(shopDateKey())) / day);

    if (daysLeft < 0) return <Badge variant="danger">{t("Expired")}</Badge>;
    if (daysLeft <= 30) return <Badge variant="warning" dot>{t("{daysLeft}d left", { daysLeft })}</Badge>;
    return <span className="text-[11px] text-slate-500">{formatDate(expiryDate.slice(0, 10))}</span>;
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <button
          type="button"
          onClick={() => {
            setStockStatus("all");
            setExpiryStatus("all");
            setPage(1);
          }}
          className="block w-full cursor-pointer text-left"
        >
          <StatCard
            title={t("Total SKUs")}
            value={String(totalProductsCount)}
            accent="slate"
            icon={<Boxes size={15} />}
            hint={stockStatus === "all" && expiryStatus === "all" ? t("Showing all") : t("Click to view all")}
          />
        </button>

        <button
          type="button"
          onClick={() => {
            setStockStatus((prev) => (prev === "low_stock" ? "all" : "low_stock"));
            setPage(1);
          }}
          className="block w-full cursor-pointer text-left"
        >
          <StatCard
            title={t("Low Stock")}
            value={String(lowStockCount)}
            accent="orange"
            icon={<AlertTriangle size={15} />}
            hint={stockStatus === "low_stock" ? t("Filter active") : t("At or below min stock")}
          />
        </button>

        <button
          type="button"
          onClick={() => {
            setStockStatus((prev) => (prev === "out_of_stock" ? "all" : "out_of_stock"));
            setPage(1);
          }}
          className="block w-full cursor-pointer text-left"
        >
          <StatCard
            title={t("Out of Stock")}
            value={String(stockOutCount)}
            accent={stockOutCount > 0 ? "red" : "slate"}
            icon={<Package size={15} />}
            hint={stockStatus === "out_of_stock" ? t("Filter active") : t("0 stock remaining")}
          />
        </button>

        <button
          type="button"
          onClick={() => {
            setExpiryStatus((prev) => (prev === "expiring_30d" ? "all" : "expiring_30d"));
            setPage(1);
          }}
          className="block w-full cursor-pointer text-left"
        >
          <StatCard
            title={t("Expiring Soon")}
            value={String(expiringSoonCount)}
            accent="orange"
            icon={<Calendar size={15} />}
            hint={expiryStatus === "expiring_30d" ? t("Filter active") : t("Expiring in <=30 days")}
          />
        </button>

        {totalProductValue !== null ? (
          <StatCard
            title={t("Stock Valuation")}
            value={formatTaka(totalProductValue)}
            accent="green"
            icon={<DollarSign size={15} />}
            hint={t("Inventory purchase value")}
          />
        ) : null}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder={t("Filter by name or SKU...")}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setPage(1);
                  }}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                >
                  <X size={13} />
                </button>
              ) : null}
            </div>

            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-700 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            >
              <option value="">{t("All Categories")}</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={stockStatus}
              onChange={(e) => {
                setStockStatus(e.target.value as StockStatusFilter);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-700 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            >
              <option value="all">{t("All Inventory")}</option>
              <option value="low_stock">{t("Low Stock Only")}</option>
              <option value="out_of_stock">{t("Out of Stock Only")}</option>
            </select>
          </div>

          <Button
            onClick={openCreateDrawer}
            variant="primary"
            size="sm"
            className="bg-primary hover:bg-primary-hover text-white font-semibold shadow-xs shrink-0"
          >
            <Plus size={14} />
            {t("Add Product")}
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
              <tr>
                <th className="p-3 text-left">{t("Product Name")}</th>
                <th className="p-3 text-left">{t("SKU Code")}</th>
                <th className="p-3 text-left">{t("Category")}</th>
                <th className="p-3 text-right">{t("Cost Price")}</th>
                <th className="p-3 text-right">{t("Selling Price")}</th>
                <th className="p-3 text-right">{t("Stock Level")}</th>
                <th className="p-3 text-left">{t("Expiry")}</th>
                <th className="p-3 text-right">{t("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    {t("Loading inventory catalog...")}
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-rose-500">
                    {t("Failed to fetch product records.")}
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    {t("No products matched your search or filters.")}
                  </td>
                </tr>
              ) : (
                products.map((product) => {
                  const isStockOut = product.stock <= 0;
                  const isLowStock = product.stock > 0 && product.stock <= product.min_stock;

                  return (
                    <tr key={product.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="p-3">
                        <p className="font-semibold text-slate-900">{product.name}</p>
                        {product.supplier ? (
                          <p className="text-[10px] text-slate-400">{t("Supplier: {supplier}", { supplier: product.supplier })}</p>
                        ) : null}
                      </td>

                      <td className="p-3">
                        <div className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 bg-slate-100/80 px-2 py-0.5 rounded">
                          <span>{product.sku}</span>
                          <button
                            type="button"
                            onClick={() => copySku(product.sku)}
                            className="text-slate-400 hover:text-slate-700"
                            title={t("Copy SKU")}
                          >
                            <Copy size={11} />
                          </button>
                        </div>
                      </td>

                      <td className="p-3 text-slate-600 font-medium">{product.category}</td>
                      <td className="p-3 text-right font-medium text-slate-600 tabular-nums">
                        {product.buy_price === undefined ? "-" : formatTaka(product.buy_price)}
                      </td>
                      <td className="p-3 text-right font-bold text-slate-900 tabular-nums">
                        {formatTaka(product.sell_price)}
                      </td>

                      <td className="p-3 text-right">
                        {isStockOut ? (
                          <Badge variant="danger" size="sm">
                            {t("Stock Out")}
                          </Badge>
                        ) : isLowStock ? (
                          <Badge variant="warning" size="sm" dot>
                            {t("{quantity} (Low)", { quantity: formatQuantity(product.stock, product.unit) })}
                          </Badge>
                        ) : (
                          <span className="font-medium text-slate-800 tabular-nums">
                            {formatQuantity(product.stock, product.unit)}
                          </span>
                        )}
                        {product.total_stock !== product.stock ? (
                          <span className="mt-0.5 block text-[10px] text-slate-500 tabular-nums">
                            {t("{quantity} in all branches", { quantity: formatQuantity(product.total_stock) })}
                          </span>
                        ) : null}
                      </td>

                      <td className="p-3">{getExpiryBadge(product.expiry_date) || "-"}</td>

                      <td className="p-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setLabelProduct(product)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                            title={t("Print barcode labels")}
                            aria-label={t("Print barcode labels for {name}", { name: product.name })}
                          >
                            <Barcode size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditDrawer(product)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                            title={t("Edit product")}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(product)}
                            disabled={deletingProductId === product.id}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors disabled:opacity-50"
                            title={t("Delete product")}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 p-4 text-xs text-slate-500">
          <span>
            {t("Showing {count} of {totalCount} products", { count: products.length, totalCount: pagination.total_count })}
          </span>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-500">
              <span>{t("Per page:")}</span>
              <select
                value={String(pageSize)}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700"
              >
                <option value="15">15</option>
                <option value="25">25</option>
                <option value="50">50</option>
                <option value="100">100</option>
              </select>
            </label>

            <div className="flex items-center gap-1">
              <Button
                size="xs"
                variant="secondary"
                onClick={() => setPage((prev) => Math.max(prev - 1, 1))}
                disabled={page <= 1}
              >
                <ChevronLeft size={13} />
                {t("Prev")}
              </Button>
              <span className="px-2 text-xs font-medium text-slate-700">
                {page} / {pagination.total_pages}
              </span>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => setPage((prev) => Math.min(prev + 1, pagination.total_pages))}
                disabled={page >= pagination.total_pages}
              >
                {t("Next")}
                <ChevronRight size={13} />
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {labelProduct ? (
        <BarcodeLabels key={labelProduct.id} product={labelProduct} onClose={() => setLabelProduct(null)} />
      ) : null}

      <SlideOver
        isOpen={showDrawer}
        onClose={closeDrawer}
        title={isEditMode ? t("Edit Product") : t("Add New Product")}
        description={isEditMode
            ? t("Update pricing, category, and minimum stock threshold.")
            : t("Fill in product specifications to add to inventory.")}
      >
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit((values) => {
            if (editingProduct) {
              updateMutation.mutate({ productId: editingProduct.id, values });
              return;
            }
            createMutation.mutate(values);
          })}
        >
          <div>
            <label htmlFor="products-product-name" className="block text-xs font-medium text-slate-700">{t("Product Name *")}</label>
            <input
              id="products-product-name"
              type="text"
              placeholder={t("e.g., Premium Basmati Rice 5kg")}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              {...form.register("name")}
            />
            {form.formState.errors.name?.message ? (
              <p className="mt-1 text-[11px] text-rose-600">{t(form.formState.errors.name.message)}</p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="products-category" className="block text-xs font-medium text-slate-700">{t("Category *")}</label>
              <input
                id="products-category"
                type="text"
                list="product-categories"
                autoComplete="off"
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                {...form.register("category")}
              />
              <datalist id="product-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              {form.formState.errors.category?.message ? (
                <p className="mt-1 text-[11px] text-rose-600">{t(form.formState.errors.category.message)}</p>
              ) : null}
            </div>

            <div>
              <label htmlFor="products-unit-of-measurement" className="block text-xs font-medium text-slate-700">{t("Unit of Measurement *")}</label>
              <input
                id="products-unit-of-measurement"
                type="text"
                placeholder="pcs / kg / ltr / box"
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                {...form.register("unit", {
                  onChange: (event) => {
                    if (!isEditMode) form.setValue("allow_fraction", isMeasuredUnit(event.target.value));
                  },
                })}
              />
              {form.formState.errors.unit?.message ? (
                <p className="mt-1 text-[11px] text-rose-600">{t(form.formState.errors.unit.message)}</p>
              ) : null}
            </div>
          </div>

          <label className="flex items-start gap-2 text-xs text-slate-700">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-blue-600" {...form.register("allow_fraction")} />
            <span>
              <span className="font-medium">{t("Can be sold in parts")}</span>
              <span className="mt-0.5 block text-[11px] text-slate-500">{t("For goods you weigh or measure, like 1.25 kg or 0.5 liter.")}</span>
            </span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="products-sku-barcode" className="block text-xs font-medium text-slate-700">{t("SKU / Barcode")}</label>
              <input
                id="products-sku-barcode"
                type="text"
                placeholder={t("Auto-generated if blank")}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 font-mono"
                {...form.register("sku")}
              />
            </div>

            <div>
              <label htmlFor="products-supplier-name" className="block text-xs font-medium text-slate-700">{t("Supplier Name")}</label>
              <input
                id="products-supplier-name"
                type="text"
                placeholder={t("e.g., Square Consumer")}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                {...form.register("supplier")}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="products-buy-cost-price-currency-symbol" className="block text-xs font-medium text-slate-700">{t("Buy / Cost Price ({currencySymbol}) *", { currencySymbol: getRuntimeSiteSettings().currency_symbol })}</label>
              <input
                id="products-buy-cost-price-currency-symbol"
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 tabular-nums"
                {...form.register("buy_price", { valueAsNumber: true })}
              />
              {form.formState.errors.buy_price?.message ? (
                <p className="mt-1 text-[11px] text-rose-600">{t(form.formState.errors.buy_price.message)}</p>
              ) : null}
            </div>

            <div>
              <label htmlFor="products-sell-price-currency-symbol" className="block text-xs font-medium text-slate-700">{t("Sell Price ({currencySymbol}) *", { currencySymbol: getRuntimeSiteSettings().currency_symbol })}</label>
              <input
                id="products-sell-price-currency-symbol"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 tabular-nums"
                {...form.register("sell_price", { valueAsNumber: true })}
              />
              {form.formState.errors.sell_price?.message ? (
                <p className="mt-1 text-[11px] text-rose-600">{t(form.formState.errors.sell_price.message)}</p>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="products-initial-stock" className="block text-xs font-medium text-slate-700">
                {t("Initial Stock {value}", { value: isEditMode ? t("(Use Stock module)") : "*" })}
              </label>
              <input
                id="products-initial-stock"
                type="number"
                min="0"
                step={quantityStep}
                disabled={isEditMode}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 tabular-nums"
                {...form.register("stock", { valueAsNumber: true })}
              />
              {form.formState.errors.stock?.message ? (
                <p className="mt-1 text-[11px] text-rose-600">{t(form.formState.errors.stock.message)}</p>
              ) : null}
            </div>

            <div>
              <label htmlFor="products-min-stock-alert" className="block text-xs font-medium text-slate-700">{t("Min Stock Alert *")}</label>
              <input
                id="products-min-stock-alert"
                type="number"
                min="0"
                step={quantityStep}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 tabular-nums"
                {...form.register("min_stock", { valueAsNumber: true })}
              />
              {form.formState.errors.min_stock?.message ? (
                <p className="mt-1 text-[11px] text-rose-600">{t(form.formState.errors.min_stock.message)}</p>
              ) : null}
            </div>
          </div>

          <div>
            <label htmlFor="products-expiry-date" className="block text-xs font-medium text-slate-700">{t("Expiry Date (Optional)")}</label>
            <input
              id="products-expiry-date"
              type="date"
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              {...form.register("expiry_date")}
            />
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={closeDrawer}
              disabled={createMutation.isPending || updateMutation.isPending}
            >
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              className="bg-primary hover:bg-primary-hover text-white"
              disabled={createMutation.isPending || updateMutation.isPending}
              isLoading={createMutation.isPending || updateMutation.isPending}
            >
              {isEditMode ? t("Save Changes") : t("Create Product")}
            </Button>
          </div>
        </form>
      </SlideOver>
    </div>
  );
}
