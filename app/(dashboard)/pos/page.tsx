"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { formatDateTime, formatTaka, getRuntimeSiteSettings } from "@/lib/utils";

type CustomerSearchResult = {
  id: string;
  name: string | null;
  phone: string;
  address: string | null;
  type: "VIP" | "Regular" | "Wholesale";
  due: string;
  loyalty_points: number;
};

type Product = {
  id: string;
  name: string;
  category: string;
  sku: string;
  sell_price: string;
  stock: number;
  min_stock: number;
};

type CartItem = {
  product: Product;
  quantity: number;
  addedAt: number;
};

type ProductsApiResponse = {
  products: Product[];
  pagination: {
    page: number;
    page_size: number;
    total_count: number;
    total_pages: number;
  };
};

type CheckoutLineItem = {
  product_id: string;
  product_name: string;
  quantity: number;
  sell_price: number;
  total: number;
};

type CheckoutSuccessResponse = {
  sale_id: number;
  customer_phone: string;
  subtotal: number;
  discount_percent: number;
  discount_amount: number;
  total: number;
  tendered: number;
  paid: number;
  due: number;
  change: number;
  loyalty_earned: number;
  items: CheckoutLineItem[];
};

type CheckoutModalSummary = CheckoutSuccessResponse & {
  customer_name: string | null;
  customer_address: string | null;
  completed_at: string;
};

const CATEGORIES = [
  "All",
  "Food",
  "Beverages",
  "Cleaning",
  "Personal Care",
  "Snacks",
  "Household",
  "Other",
] as const;

function generateIdempotencyKey(prefix: string) {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function parseNonNegativeNumberInput(value: string) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildSlipHtml(summary: CheckoutModalSummary) {
  const siteSettings = getRuntimeSiteSettings();
  const itemRows = summary.items
    .map(
      (item, index) => `
        <tr>
          <td>${index + 1}</td>
          <td>${escapeHtml(item.product_name)}</td>
          <td style="text-align:right;">${item.quantity}</td>
          <td style="text-align:right;">${escapeHtml(formatTaka(item.sell_price))}</td>
          <td style="text-align:right;">${escapeHtml(formatTaka(item.total))}</td>
        </tr>`,
    )
    .join("");

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(siteSettings.site_name)} Sale #${summary.sale_id}</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 20px; color: #0f172a; max-width: 380px; margin: 0 auto; font-size: 12px; }
      .header { text-align: center; margin-bottom: 16px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 12px; }
      .header h1 { margin: 0 0 4px; font-size: 18px; font-weight: 700; }
      .header p { margin: 2px 0; color: #64748b; font-size: 11px; }
      .meta { margin-bottom: 12px; font-size: 11px; }
      .meta-row { display: flex; justify-content: space-between; margin: 2px 0; }
      table { width: 100%; border-collapse: collapse; margin: 12px 0; }
      th, td { border-bottom: 1px solid #f1f5f9; padding: 6px 2px; font-size: 11px; }
      th { text-align: left; color: #475569; font-weight: 600; text-transform: uppercase; font-size: 10px; }
      .totals { border-top: 1px dashed #cbd5e1; padding-top: 8px; margin-top: 8px; }
      .row { display: flex; justify-content: space-between; font-size: 11px; margin: 3px 0; }
      .bold { font-weight: 700; font-size: 13px; color: #0f172a; border-top: 1px solid #e2e8f0; padding-top: 4px; }
      .footer { margin-top: 20px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 12px; }
    </style>
  </head>
  <body>
    <div class="header">
      <h1>${escapeHtml(siteSettings.site_name)}</h1>
      ${siteSettings.phone_number ? `<p>Phone: ${escapeHtml(siteSettings.phone_number)}</p>` : ""}
      ${siteSettings.address ? `<p>${escapeHtml(siteSettings.address)}</p>` : ""}
    </div>
    <div class="meta">
      <div class="meta-row"><span>Invoice:</span><strong>#${summary.sale_id}</strong></div>
      <div class="meta-row"><span>Date:</span><span>${escapeHtml(formatDateTime(summary.completed_at))}</span></div>
      <div class="meta-row"><span>Customer:</span><span>${escapeHtml(summary.customer_name || "Walk-in Customer")}</span></div>
      <div class="meta-row"><span>Phone:</span><span>${escapeHtml(summary.customer_phone)}</span></div>
    </div>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Item</th>
          <th style="text-align:right;">Qty</th>
          <th style="text-align:right;">Rate</th>
          <th style="text-align:right;">Total</th>
        </tr>
      </thead>
      <tbody>
        ${itemRows || '<tr><td colspan="5">No items</td></tr>'}
      </tbody>
    </table>
    <div class="totals">
      <div class="row"><span>Subtotal</span><span>${escapeHtml(formatTaka(summary.subtotal))}</span></div>
      ${summary.discount_amount > 0 ? `<div class="row"><span>Discount</span><span>-${escapeHtml(formatTaka(summary.discount_amount))}</span></div>` : ""}
      <div class="row bold"><span>Grand Total</span><span>${escapeHtml(formatTaka(summary.total))}</span></div>
      <div class="row"><span>Paid Amount</span><span>${escapeHtml(formatTaka(summary.paid))}</span></div>
      ${summary.due > 0 ? `<div class="row" style="color:#b45309;font-weight:600;"><span>Outstanding Due</span><span>${escapeHtml(formatTaka(summary.due))}</span></div>` : ""}
      ${summary.change > 0 ? `<div class="row" style="color:#047857;"><span>Change Returned</span><span>${escapeHtml(formatTaka(summary.change))}</span></div>` : ""}
    </div>
    <div class="footer">
      <p>Thank you for your business.</p>
    </div>
  </body>
</html>`;
}

async function fetchProducts(search: string, category: string, page: number, pageSize: number) {
  const params = new URLSearchParams();
  const searchQuery = search.trim();

  if (searchQuery) params.set("q", searchQuery);
  if (category && category !== "All") params.set("category", category);
  params.set("sort", "top_selling");

  if (!searchQuery && (!category || category === "All")) {
    params.set("inStockOnly", "1");
  }

  params.set("page", String(page));
  params.set("pageSize", String(pageSize));

  const res = await fetch(`/api/products?${params.toString()}`, {
    cache: "no-store",
  });

  const payload = (await res.json()) as {
    success: boolean;
    data?: ProductsApiResponse;
    message?: string;
  };

  if (!res.ok || !payload.success) {
    throw new Error(payload.message ?? "Failed to load products");
  }

  return (
    payload.data ?? {
      products: [],
      pagination: {
        page,
        page_size: pageSize,
        total_count: 0,
        total_pages: 1,
      },
    }
  );
}

export default function POSPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [productPage, setProductPage] = useState(1);
  const [productPageSize, setProductPageSize] = useState(12);
  const [cart, setCart] = useState<Record<string, CartItem>>({});

  const [customerPhone, setCustomerPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSearchResult | null>(null);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const [discountAmountInput, setDiscountAmountInput] = useState("");
  const [paidAmountInput, setPaidAmountInput] = useState("");
  const [showZeroPaidConfirm, setShowZeroPaidConfirm] = useState(false);
  const [checkoutSummary, setCheckoutSummary] = useState<CheckoutModalSummary | null>(null);

  const cleanPhoneInput = customerPhone.trim();

  // Live AJAX search for existing customers
  const { data: customerSearchResults = [], isFetching: isSearchingCustomer } = useQuery({
    queryKey: ["pos-customer-search", cleanPhoneInput],
    queryFn: async () => {
      if (cleanPhoneInput.length < 3) return [];
      const res = await fetch(`/api/customers?q=${encodeURIComponent(cleanPhoneInput)}&pageSize=6`, {
        cache: "no-store",
      });
      if (!res.ok) return [];
      const json = await res.json();
      return (json?.data?.customers ?? []) as CustomerSearchResult[];
    },
    enabled: cleanPhoneInput.length >= 3 && !selectedCustomer,
    staleTime: 5_000,
  });

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        customerDropdownRef.current &&
        !customerDropdownRef.current.contains(e.target as Node)
      ) {
        setShowCustomerDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function handleSelectCustomer(customer: CustomerSearchResult) {
    setCustomerPhone(customer.phone);
    setCustomerName(customer.name ?? "");
    setCustomerAddress(customer.address ?? "");
    setSelectedCustomer(customer);
    setShowCustomerDropdown(false);
  }

  function handlePhoneChange(val: string) {
    setCustomerPhone(val);
    if (selectedCustomer && val.trim() !== selectedCustomer.phone) {
      setSelectedCustomer(null);
    }
    setShowCustomerDropdown(true);
  }

  function handleClearCustomer() {
    setSelectedCustomer(null);
    setCustomerPhone("");
    setCustomerName("");
    setCustomerAddress("");
  }

  const { data: productsData, isLoading } = useQuery({
    queryKey: ["pos-products", search, selectedCategory, productPage, productPageSize],
    queryFn: () => fetchProducts(search, selectedCategory, productPage, productPageSize),
  });

  const products = productsData?.products ?? [];
  const productsPagination = productsData?.pagination ?? {
    page: productPage,
    page_size: productPageSize,
    total_count: products.length,
    total_pages: 1,
  };

  const cartItems = useMemo(
    () => Object.values(cart).sort((left, right) => right.addedAt - left.addedAt),
    [cart],
  );

  const subtotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + Number(item.product.sell_price) * item.quantity, 0),
    [cartItems],
  );

  const discountAmount = Math.min(parseNonNegativeNumberInput(discountAmountInput), subtotal);
  const paidAmount = parseNonNegativeNumberInput(paidAmountInput);
  const total = Math.max(subtotal - discountAmount, 0);
  const due = Math.max(total - paidAmount, 0);
  const change = Math.max(paidAmount - total, 0);

  function addToCart(product: Product) {
    if (product.stock <= 0) return;

    setCart((prev) => {
      const existing = prev[product.id];
      const currentQty = existing?.quantity ?? 0;
      const nextQty = Math.min(currentQty + 1, product.stock);
      return {
        ...prev,
        [product.id]: {
          product,
          quantity: nextQty,
          addedAt: Date.now(),
        },
      };
    });
  }

  function updateQty(productId: string, qty: number) {
    setCart((prev) => {
      const existing = prev[productId];
      if (!existing) return prev;

      if (qty <= 0) {
        const clone = { ...prev };
        delete clone[productId];
        return clone;
      }

      return {
        ...prev,
        [productId]: {
          ...existing,
          quantity: Math.min(qty, existing.product.stock),
        },
      };
    });
  }

  function updateQtyFromInput(productId: string, rawQty: string) {
    if (rawQty.trim() === "") return;
    const parsed = Number(rawQty);
    if (!Number.isFinite(parsed)) return;
    updateQty(productId, Math.floor(parsed));
  }

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      if (!customerPhone.trim()) {
        throw new Error("Customer phone number is required");
      }
      if (cartItems.length === 0) {
        throw new Error("Cannot checkout with an empty cart");
      }

      const res = await fetch("/api/sales/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": generateIdempotencyKey("checkout"),
        },
        body: JSON.stringify({
          customer_phone: customerPhone.trim(),
          customer_name: customerName.trim() || null,
          customer_address: customerAddress.trim() || null,
          discount_amount: discountAmount,
          paid: paidAmount,
          items: cartItems.map((item) => ({
            product_id: item.product.id,
            quantity: item.quantity,
          })),
        }),
      });

      const payload = (await res.json()) as {
        success: boolean;
        message?: string;
        data?: CheckoutSuccessResponse;
      };

      if (!res.ok || !payload.success) {
        throw new Error(payload.message ?? "Checkout failed");
      }

      return payload.data;
    },
    onSuccess: (data) => {
      toast.success(`Sale #${data?.sale_id ?? ""} completed successfully`);
      setShowZeroPaidConfirm(false);

      if (data) {
        setCheckoutSummary({
          ...data,
          customer_name: customerName.trim() || null,
          customer_address: customerAddress.trim() || null,
          completed_at: new Date().toISOString(),
        });
      }

      setCart({});
      setSelectedCustomer(null);
      setShowCustomerDropdown(false);
      setCustomerPhone("");
      setCustomerName("");
      setCustomerAddress("");
      setDiscountAmountInput("");
      setPaidAmountInput("");
      queryClient.invalidateQueries({ queryKey: ["pos-products"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  function handlePrintSlip() {
    if (!checkoutSummary) return;

    const printFrame = document.createElement("iframe");
    printFrame.style.position = "fixed";
    printFrame.style.right = "0";
    printFrame.style.bottom = "0";
    printFrame.style.width = "0";
    printFrame.style.height = "0";
    printFrame.style.border = "0";
    printFrame.setAttribute("aria-hidden", "true");

    document.body.appendChild(printFrame);
    const frameWindow = printFrame.contentWindow;
    const frameDocument = frameWindow?.document;

    if (!frameWindow || !frameDocument) {
      if (printFrame.parentNode) printFrame.parentNode.removeChild(printFrame);
      toast.error("Unable to generate receipt print window.");
      return;
    }

    frameDocument.open();
    frameDocument.write(buildSlipHtml(checkoutSummary));
    frameDocument.close();

    const cleanup = () => {
      if (printFrame.parentNode) printFrame.parentNode.removeChild(printFrame);
    };

    frameWindow.onafterprint = cleanup;
    frameWindow.focus();
    window.setTimeout(() => {
      frameWindow.print();
    }, 100);
    window.setTimeout(cleanup, 60_000);
  }

  function handleCheckoutClick() {
    if (checkoutMutation.isPending || cartItems.length === 0) return;

    if (paidAmount <= 0 && total > 0) {
      setShowZeroPaidConfirm(true);
      return;
    }

    checkoutMutation.mutate();
  }

  function handleStartNewSale() {
    setCheckoutSummary(null);
    setShowZeroPaidConfirm(false);
    setSelectedCustomer(null);
    setShowCustomerDropdown(false);
    setCustomerPhone("");
    setCustomerName("");
    setCustomerAddress("");
    setDiscountAmountInput("");
    setPaidAmountInput("");
  }

  return (
    <div className="grid gap-6 xl:grid-cols-12">
      {/* Left: Product Catalog */}
      <section className="space-y-4 xl:col-span-7">
        {/* Search & Category Filter Bar */}
        <Card className="p-4 space-y-3">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-3 text-slate-400" />
            <input
              type="text"
              placeholder="Search product by name or SKU..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setProductPage(1);
              }}
              className="h-10 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
            {search ? (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setProductPage(1);
                }}
                className="absolute right-2.5 top-2.5 rounded-md p-1 text-slate-400 hover:text-slate-600"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>

          {/* Category Chips */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {CATEGORIES.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat);
                    setProductPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                    active
                      ? "bg-slate-900 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </Card>

        {/* Product Grid */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Products Available ({productsPagination.total_count})
            </h2>
            {isLoading ? <span className="text-xs text-slate-400">Loading catalog...</span> : null}
          </div>

          {products.length === 0 && !isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <ShoppingCart size={32} className="text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-700">No products found</p>
              <p className="text-xs text-slate-400">Try adjusting your search or category filter</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((product) => {
                const isOutOfStock = product.stock <= 0;
                const isLowStock = product.stock > 0 && product.stock <= product.min_stock;
                const inCart = cart[product.id]?.quantity ?? 0;

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => addToCart(product)}
                    disabled={isOutOfStock}
                    className={`group relative flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all duration-150 ${
                      isOutOfStock
                        ? "cursor-not-allowed border-slate-200/60 bg-slate-50/70 opacity-60"
                        : inCart > 0
                          ? "border-blue-500 bg-blue-50/20 ring-1 ring-blue-500/20 shadow-xs"
                          : "border-slate-200/80 bg-white hover:border-slate-300 hover:shadow-xs"
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <p className="line-clamp-1 text-xs font-semibold text-slate-900 group-hover:text-blue-600">
                          {product.name}
                        </p>
                        {inCart > 0 ? (
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                            {inCart}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">{product.category}</p>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                      <span className="font-bold text-slate-900 tabular-nums">
                        {formatTaka(product.sell_price)}
                      </span>
                      {isOutOfStock ? (
                        <Badge variant="danger" size="sm">
                          Stock Out
                        </Badge>
                      ) : isLowStock ? (
                        <Badge variant="warning" size="sm" dot>
                          {product.stock} left
                        </Badge>
                      ) : (
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {product.stock} in stock
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Pagination Controls */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <span>
              Page {productsPagination.page} of {productsPagination.total_pages}
            </span>

            <div className="flex items-center gap-1.5">
              <Button
                size="xs"
                variant="secondary"
                onClick={() => setProductPage((prev) => Math.max(prev - 1, 1))}
                disabled={productsPagination.page <= 1}
              >
                <ChevronLeft size={14} />
                Prev
              </Button>
              <Button
                size="xs"
                variant="secondary"
                onClick={() =>
                  setProductPage((prev) => Math.min(prev + 1, productsPagination.total_pages))
                }
                disabled={productsPagination.page >= productsPagination.total_pages}
              >
                Next
                <ChevronRight size={14} />
              </Button>
            </div>
          </div>
        </Card>
      </section>

      {/* Right: Checkout & Cart Panel */}
      <section className="space-y-4 xl:col-span-5">
        <Card className="p-4 sm:p-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Receipt size={18} className="text-slate-700" />
              <h3 className="text-sm font-semibold tracking-tight text-slate-900">Current Order</h3>
            </div>
            {cartItems.length > 0 ? (
              <button
                type="button"
                onClick={() => setCart({})}
                className="text-xs font-medium text-rose-600 hover:text-rose-700"
              >
                Clear Cart
              </button>
            ) : null}
          </div>

          {/* Customer Lookup Form with Live AJAX Search */}
          <div className="mt-4 space-y-2.5">
            <div className="relative" ref={customerDropdownRef}>
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-slate-600">
                  Customer Phone <span className="text-rose-500">*</span>
                </label>
                {selectedCustomer ? (
                  <button
                    type="button"
                    onClick={handleClearCustomer}
                    className="text-[10px] font-medium text-slate-400 hover:text-rose-600 transition-colors"
                  >
                    Clear Customer
                  </button>
                ) : null}
              </div>

              <div className="relative mt-1">
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  onFocus={() => {
                    if (cleanPhoneInput.length >= 3 && !selectedCustomer) {
                      setShowCustomerDropdown(true);
                    }
                  }}
                  placeholder="01XXXXXXXXX"
                  className="h-9 w-full rounded-lg border border-slate-300/80 bg-white px-3 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
                {isSearchingCustomer ? (
                  <span className="absolute right-2.5 top-2.5 text-slate-400">
                    <Loader2 size={14} className="animate-spin" />
                  </span>
                ) : selectedCustomer ? (
                  <span className="absolute right-2.5 top-2.5 text-emerald-500">
                    <CheckCircle2 size={14} />
                  </span>
                ) : null}
              </div>

              {/* Autocomplete Dropdown List */}
              {showCustomerDropdown && cleanPhoneInput.length >= 3 && !selectedCustomer ? (
                <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                  {isSearchingCustomer ? (
                    <div className="flex items-center gap-2 p-3 text-xs text-slate-500">
                      <Loader2 size={13} className="animate-spin text-blue-600" />
                      <span>Searching customer database...</span>
                    </div>
                  ) : customerSearchResults.length === 0 ? (
                    <div className="p-3 text-center">
                      <p className="text-xs font-medium text-slate-700">No registered customer found</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        New profile will be registered automatically on checkout
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Existing Customers ({customerSearchResults.length})
                      </p>
                      {customerSearchResults.map((cust) => {
                        const dueAmount = Number(cust.due ?? 0);
                        return (
                          <button
                            key={cust.id}
                            type="button"
                            onClick={() => handleSelectCustomer(cust)}
                            className="w-full rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-blue-50 focus:bg-blue-50 focus:outline-none"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-slate-900">
                                    {cust.phone}
                                  </span>
                                  {cust.name ? (
                                    <span className="truncate text-xs font-medium text-slate-700">
                                      {cust.name}
                                    </span>
                                  ) : (
                                    <span className="text-[11px] italic text-slate-400">
                                      (No name saved)
                                    </span>
                                  )}
                                </div>
                                {cust.address ? (
                                  <p className="truncate text-[10px] text-slate-500 mt-0.5">
                                    {cust.address}
                                  </p>
                                ) : null}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {cust.type === "VIP" ? (
                                  <Badge variant="purple" size="sm">
                                    VIP
                                  </Badge>
                                ) : cust.type === "Wholesale" ? (
                                  <Badge variant="info" size="sm">
                                    Wholesale
                                  </Badge>
                                ) : null}

                                {dueAmount > 0 ? (
                                  <Badge variant="danger" size="sm">
                                    Due {formatTaka(dueAmount)}
                                  </Badge>
                                ) : null}

                                {cust.loyalty_points > 0 ? (
                                  <Badge variant="success" size="sm">
                                    ★ {cust.loyalty_points} pts
                                  </Badge>
                                ) : null}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}

              {/* Verified Existing Customer Badge Pill */}
              {selectedCustomer ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2 text-xs text-emerald-900">
                  <div className="flex items-center gap-1.5">
                    <UserCheck size={14} className="text-emerald-600 shrink-0" />
                    <span className="font-semibold">{selectedCustomer.name || selectedCustomer.phone}</span>
                    <span className="text-[10px] text-emerald-700">({selectedCustomer.type})</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    {Number(selectedCustomer.due) > 0 ? (
                      <span className="font-semibold text-rose-700">
                        Due: {formatTaka(selectedCustomer.due)}
                      </span>
                    ) : (
                      <span className="text-emerald-700">No Dues</span>
                    )}
                    <span className="text-slate-300">•</span>
                    <span className="font-semibold text-emerald-700">
                      ★ {selectedCustomer.loyalty_points} pts
                    </span>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-medium text-slate-600">Customer Name</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300/80 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-slate-600">Address / Location</label>
                <input
                  type="text"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300/80 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
              </div>
            </div>
          </div>

          {/* Cart Items List */}
          <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1">
            {cartItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-8 text-center">
                <ShoppingCart size={24} className="text-slate-300 mb-1" />
                <p className="text-xs text-slate-500">Cart is empty</p>
                <p className="text-[11px] text-slate-400">Click on products to add</p>
              </div>
            ) : (
              cartItems.map((item) => (
                <div
                  key={item.product.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5"
                >
                  <div className="min-w-0 flex-1 pr-2">
                    <p className="truncate text-xs font-medium text-slate-900">
                      {item.product.name}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {formatTaka(item.product.sell_price)} / unit
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white shadow-2xs">
                      <button
                        type="button"
                        onClick={() => updateQty(item.product.id, item.quantity - 1)}
                        className="p-1 text-slate-500 hover:text-slate-800"
                        aria-label="Decrease quantity"
                      >
                        <Minus size={13} />
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={item.product.stock}
                        value={item.quantity}
                        onChange={(e) => updateQtyFromInput(item.product.id, e.target.value)}
                        className="h-6 w-10 text-center text-xs font-semibold tabular-nums text-slate-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => updateQty(item.product.id, item.quantity + 1)}
                        className="p-1 text-slate-500 hover:text-slate-800"
                        aria-label="Increase quantity"
                      >
                        <Plus size={13} />
                      </button>
                    </div>

                    <p className="w-16 text-right text-xs font-bold tabular-nums text-slate-900">
                      {formatTaka(Number(item.product.sell_price) * item.quantity)}
                    </p>

                    <button
                      type="button"
                      onClick={() => updateQty(item.product.id, 0)}
                      className="text-slate-400 hover:text-rose-600"
                      aria-label="Remove item"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Payment & Summary Calculation */}
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-medium text-slate-600">Discount (৳)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={discountAmountInput}
                  onChange={(e) => setDiscountAmountInput(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300/80 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 tabular-nums"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-slate-600">Paid (৳)</label>
                  <button
                    type="button"
                    onClick={() => setPaidAmountInput(total.toFixed(2))}
                    disabled={cartItems.length === 0}
                    className="text-[10px] font-semibold text-blue-600 hover:underline disabled:opacity-50"
                  >
                    Full Payment
                  </button>
                </div>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={paidAmountInput}
                  onChange={(e) => setPaidAmountInput(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300/80 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 tabular-nums"
                />
              </div>
            </div>

            {/* Financial Ledger Block */}
            <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-xs tabular-nums">
              <div className="flex items-center justify-between text-slate-600">
                <span>Subtotal</span>
                <span>{formatTaka(subtotal)}</span>
              </div>
              {discountAmount > 0 ? (
                <div className="flex items-center justify-between text-slate-600">
                  <span>Discount</span>
                  <span>-{formatTaka(discountAmount)}</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between border-t border-slate-200/80 pt-1.5 text-sm font-bold text-slate-900">
                <span>Grand Total</span>
                <span>{formatTaka(total)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-700">
                <span>Paid</span>
                <span>{formatTaka(paidAmount)}</span>
              </div>
              {due > 0 ? (
                <div className="flex items-center justify-between font-semibold text-rose-700">
                  <span>Due to Record</span>
                  <span>{formatTaka(due)}</span>
                </div>
              ) : null}
              {change > 0 ? (
                <div className="flex items-center justify-between font-semibold text-emerald-700">
                  <span>Change to Return</span>
                  <span>{formatTaka(change)}</span>
                </div>
              ) : null}
            </div>

            {/* Checkout CTA */}
            <Button
              onClick={handleCheckoutClick}
              disabled={checkoutMutation.isPending || cartItems.length === 0}
              isLoading={checkoutMutation.isPending}
              size="lg"
              className="w-full bg-slate-950 text-white hover:bg-slate-800 font-semibold shadow-md"
            >
              Complete Sale ({formatTaka(total)})
            </Button>
          </div>
        </Card>
      </section>

      {/* Confirmation Modal for Zero Paid (Full Due) */}
      <Modal
        isOpen={showZeroPaidConfirm && !checkoutSummary}
        onClose={() => setShowZeroPaidConfirm(false)}
        title="Confirm Credit / Due Sale"
        maxWidth="sm"
      >
        <div className="p-5">
          <p className="text-xs text-slate-600 leading-relaxed">
            The paid amount is ৳0.00. The full amount of{" "}
            <strong className="text-slate-900">{formatTaka(total)}</strong> will be recorded as
            outstanding customer debt.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowZeroPaidConfirm(false)}
              disabled={checkoutMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setShowZeroPaidConfirm(false);
                checkoutMutation.mutate();
              }}
              disabled={checkoutMutation.isPending}
            >
              Confirm Due Sale
            </Button>
          </div>
        </div>
      </Modal>

      {/* Checkout Success Receipt Modal */}
      <Modal
        isOpen={Boolean(checkoutSummary)}
        onClose={() => setCheckoutSummary(null)}
        maxWidth="lg"
      >
        {checkoutSummary ? (
          <div className="p-6">
            <div className="flex flex-col items-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200 mb-3">
                <CheckCircle2 size={26} />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Sale Completed Successfully</h3>
              <p className="text-xs text-slate-500">Invoice #{checkoutSummary.sale_id}</p>
            </div>

            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-xs space-y-3">
              <div className="grid grid-cols-2 gap-2 text-slate-600">
                <p>
                  Date: <span className="font-semibold text-slate-900">{formatDateTime(checkoutSummary.completed_at)}</span>
                </p>
                <p>
                  Customer: <span className="font-semibold text-slate-900">{checkoutSummary.customer_phone}</span>
                </p>
              </div>

              {/* Items Table */}
              <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="p-2 text-left">Item</th>
                      <th className="p-2 text-right">Qty</th>
                      <th className="p-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {checkoutSummary.items.map((item) => (
                      <tr key={`${item.product_id}-${item.product_name}`}>
                        <td className="p-2 font-medium text-slate-900">{item.product_name}</td>
                        <td className="p-2 text-right tabular-nums text-slate-600">{item.quantity}</td>
                        <td className="p-2 text-right tabular-nums font-semibold text-slate-900">
                          {formatTaka(item.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Financials */}
              <div className="space-y-1 rounded-lg bg-white p-3 border border-slate-200/80 tabular-nums">
                <div className="flex justify-between text-slate-600">
                  <span>Grand Total</span>
                  <span className="font-bold text-slate-900">{formatTaka(checkoutSummary.total)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Paid</span>
                  <span>{formatTaka(checkoutSummary.paid)}</span>
                </div>
                {checkoutSummary.due > 0 ? (
                  <div className="flex justify-between text-rose-600 font-semibold">
                    <span>Due</span>
                    <span>{formatTaka(checkoutSummary.due)}</span>
                  </div>
                ) : null}
                {checkoutSummary.change > 0 ? (
                  <div className="flex justify-between text-emerald-600 font-semibold">
                    <span>Change</span>
                    <span>{formatTaka(checkoutSummary.change)}</span>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={handlePrintSlip}>
                <Printer size={14} />
                Print Slip
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="bg-blue-600 hover:bg-blue-700"
                onClick={handleStartNewSale}
              >
                Start New Sale
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

