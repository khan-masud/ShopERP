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
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { ShiftNotice } from "@/components/shifts/ShiftNotice";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { printHtml } from "@/lib/html";
import { ApiRequestError, callApi, ConnectionError } from "@/lib/api";
import { createIdempotencyKeys, saleNumber } from "@/lib/idempotency-key";
import { findProducts, type PosProduct } from "@/lib/offline/catalog";
import { saveOfflineSale } from "@/lib/offline/sales";
import { formatQuantity, parseQuantity, roundQuantity } from "@/lib/quantity";
import { roundMoney } from "@/lib/money";
import { PAYMENT_METHODS, paymentMethodLabel, type PaymentMethod } from "@/lib/payment-methods";
import { priceSale, type VatMode } from "@/lib/pricing";
import { buildReceiptHtml, receiptTotals, type ReceiptData } from "@/lib/receipt";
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

type CartItem = {
  product: PosProduct;
  quantity: number;
  addedAt: number;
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
  customer_phone: string | null;
  subtotal: number;
  discount_amount: number;
  vat_percent: number;
  vat_mode: VatMode;
  vat_amount: number;
  rounding_amount: number;
  total: number;
  paid: number;
  due: number;
  change: number;
  below_cost: boolean;
  payments: Array<{ method: string; amount: number }>;
  items: CheckoutLineItem[];
};

type PaymentRow = { method: PaymentMethod; amount: string; reference: string };

/** Everything typed for one sale. It survives a reload and can be put on hold. */
type SaleDraft = {
  cart: Record<string, CartItem>;
  phone: string;
  name: string;
  address: string;
  discount: string;
  payments: PaymentRow[];
  note: string;
};

type HeldSale = { id: string; heldAt: string; draft: SaleDraft };

const DRAFT_KEY = "shoperp.pos.draft";
const HELD_KEY = "shoperp.pos.held";
const MAX_HELD_SALES = 20;
/** A customer is waiting, so after this the sale is kept on the device and sent later. */
const CHECKOUT_TIMEOUT_MS = 20_000;

const emptyDraft = (): SaleDraft => ({
  cart: {},
  phone: "",
  name: "",
  address: "",
  discount: "",
  payments: [{ method: "cash", amount: "", reference: "" }],
  note: "",
});

function readStored<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;

  try {
    return (JSON.parse(window.sessionStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

function store(key: string, value: unknown) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing can refuse storage. The sale still works on this page.
  }
}

function parseNonNegativeNumberInput(value: string) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

function toReceipt(
  sale: CheckoutSuccessResponse,
  customerName: string | null,
  products: PosProduct[],
): ReceiptData {
  const units = new Map(products.map((product) => [product.id, product.unit]));
  return {
    saleId: sale.sale_id,
    date: new Date().toISOString(),
    customerName,
    customerPhone: sale.customer_phone,
    items: sale.items.map((item) => ({
      name: item.product_name,
      unit: units.get(item.product_id),
      quantity: item.quantity,
      price: item.sell_price,
      total: item.total,
    })),
    subtotal: sale.subtotal,
    discount: sale.discount_amount,
    vatPercent: sale.vat_percent,
    vatMode: sale.vat_mode,
    vat: sale.vat_amount,
    rounding: sale.rounding_amount,
    total: sale.total,
    payments: sale.payments,
    paid: sale.paid,
    due: sale.due,
    change: sale.change,
  };
}

const fieldClass =
  "mt-1 h-9 w-full rounded-lg border border-slate-300/80 bg-white px-3 text-xs text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10";

function SummaryRow({
  label,
  value,
  className = "text-slate-600",
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className={`flex items-center justify-between ${className}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

/** Takes the quantity when typing is finished, so "0." on the way to 0.25 is no problem. */
function QuantityInput({ item, onChange }: { item: CartItem; onChange: (quantity: number) => void }) {
  const t = useT();
  const [text, setText] = useState(String(item.quantity));
  const { product } = item;

  function finish() {
    const quantity = parseQuantity(text, product.allow_fraction === 1);
    if (quantity === null || quantity <= 0) {
      setText(String(item.quantity));
      return;
    }

    if (quantity > product.stock) {
      toast.error(t("Only {quantity} of {name} in stock", { quantity: formatQuantity(product.stock, product.unit), name: product.name }));
    }
    const next = Math.min(quantity, product.stock);
    setText(String(next));
    onChange(next);
  }

  return (
    <input
      type="number"
      inputMode="decimal"
      min={0}
      step={product.allow_fraction ? 0.001 : 1}
      aria-label={t("Quantity of {name}", { name: product.name })}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === "Enter") finish();
      }}
      className="h-6 w-14 text-center text-xs font-semibold tabular-nums text-slate-900 focus:outline-none"
    />
  );
}

/** The saved sale is only in this browser, so the counter is drawn there and not on the server. */
export default function POSPage() {
  const isInBrowser = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  return isInBrowser ? <SaleCounter /> : null;
}

function SaleCounter() {
  const t = useT();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [productPage, setProductPage] = useState(1);
  const productPageSize = 12;
  const [draft, setDraft] = useState<SaleDraft>(() => ({
    ...emptyDraft(),
    ...readStored<Partial<SaleDraft>>(DRAFT_KEY, {}),
  }));
  const [heldSales, setHeldSales] = useState<HeldSale[]>(() => readStored<HeldSale[]>(HELD_KEY, []));
  const [showHeldSales, setShowHeldSales] = useState(false);
  const [requestKeys] = useState(() => createIdempotencyKeys("checkout", saleNumber));
  const { user, can } = useSession();
  const branchId = user.branch_id;
  const searchRef = useRef<HTMLInputElement>(null);
  const isScanning = useRef(false);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSearchResult | null>(null);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const [showZeroPaidConfirm, setShowZeroPaidConfirm] = useState(false);
  const [checkoutSummary, setCheckoutSummary] = useState<ReceiptData | null>(null);

  const { cart, phone: customerPhone, name: customerName, address: customerAddress } = draft;
  const settings = getRuntimeSiteSettings();

  function updateDraft(changes: Partial<SaleDraft>) {
    setDraft((prev) => ({ ...prev, ...changes }));
  }

  function setCart(update: (cart: SaleDraft["cart"]) => SaleDraft["cart"]) {
    setDraft((prev) => ({ ...prev, cart: update(prev.cart) }));
  }

  function applyLatest(items: SaleDraft["cart"], products: PosProduct[]) {
    const ids = Object.keys(items);
    const latest = new Map(products.map((item) => [item.id, item]));

    setCart((current) =>
      Object.fromEntries(
        Object.entries(current).flatMap(([id, item]) => {
          if (!ids.includes(id)) return [[id, item]];
          const product = latest.get(id);
          if (!product || product.stock <= 0) return [];
          return [[id, { ...item, product, quantity: Math.min(item.quantity, product.stock) }]];
        }),
      ),
    );

    const missing = ids.filter((id) => (latest.get(id)?.stock ?? 0) <= 0);
    if (missing.length > 0) {
      toast.error(t("No longer in stock: {missing}", { missing: missing.map((id) => items[id].product.name).join(", ") }));
    }
  }

  /** Prices and stock may have changed while a sale was waiting. */
  function refreshCart(items: SaleDraft["cart"]) {
    const ids = Object.keys(items);
    if (ids.length === 0) return;

    findProducts(branchId, { ids, page: 1, pageSize: 200 })
      .then(({ products }) => applyLatest(items, products))
      .catch((error: Error) => toast.error(t(error.message)));
  }

  const refreshRestoredCart = useEffectEvent(() => refreshCart(cart));

  useEffect(() => {
    refreshRestoredCart();
  }, []);

  useEffect(() => {
    store(DRAFT_KEY, draft);
  }, [draft]);

  useEffect(() => {
    store(HELD_KEY, heldSales);
  }, [heldSales]);

  function clearSale() {
    setDraft(emptyDraft());
    setSelectedCustomer(null);
    setShowCustomerDropdown(false);
    setShowZeroPaidConfirm(false);
    searchRef.current?.focus();
  }

  function holdSale() {
    if (heldSales.length >= MAX_HELD_SALES) {
      toast.error(t("Finish a held sale first. Up to {limit} can wait", { limit: MAX_HELD_SALES }));
      return;
    }

    const now = new Date();
    setHeldSales((prev) => [...prev, { id: String(now.getTime()), heldAt: now.toISOString(), draft }]);
    clearSale();
    toast.success(t("Sale put on hold"));
  }

  function resumeSale(held: HeldSale) {
    if (cartItems.length > 0) {
      toast.error(t("Finish or hold the current sale first"));
      return;
    }

    setHeldSales((prev) => prev.filter((item) => item.id !== held.id));
    setSelectedCustomer(null);
    setDraft(held.draft);
    setShowHeldSales(false);
    refreshCart(held.draft.cart);
  }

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
    updateDraft({
      phone: customer.phone,
      name: customer.name ?? "",
      address: customer.address ?? "",
    });
    setSelectedCustomer(customer);
    setShowCustomerDropdown(false);
  }

  function handlePhoneChange(val: string) {
    updateDraft({ phone: val });
    if (selectedCustomer && val.trim() !== selectedCustomer.phone) {
      setSelectedCustomer(null);
    }
    setShowCustomerDropdown(true);
  }

  function handleClearCustomer() {
    setSelectedCustomer(null);
    updateDraft({ phone: "", name: "", address: "" });
  }

  const category = selectedCategory === "All" ? undefined : selectedCategory;
  const { data: productsData, isLoading, error: productsError } = useQuery({
    queryKey: ["pos-products", branchId, search, category, productPage, productPageSize],
    queryFn: () =>
      findProducts(branchId, {
        text: search,
        category,
        inStockOnly: !search.trim() && !category,
        page: productPage,
        pageSize: productPageSize,
      }),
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

  const paymentParts = draft.payments
    .map((row) => ({
      method: row.method,
      amount: roundMoney(parseNonNegativeNumberInput(row.amount)),
      reference: row.reference.trim() || null,
    }))
    .filter((part) => part.amount > 0);
  const price = priceSale({
    lines: cartItems.map((item) => ({
      unitPrice: Number(item.product.sell_price),
      quantity: item.quantity,
    })),
    discountAmount: parseNonNegativeNumberInput(draft.discount),
    vatPercent: settings.vat_percent,
    vatMode: settings.vat_mode,
    roundTotal: settings.is_pos_rounding_enabled,
  });
  const { total } = price;
  const paidAmount = roundMoney(paymentParts.reduce((sum, part) => sum + part.amount, 0));
  const due = roundMoney(Math.max(total - paidAmount, 0));
  const change = roundMoney(Math.max(paidAmount - total, 0));

  function updatePayment(index: number, changes: Partial<PaymentRow>) {
    updateDraft({
      payments: draft.payments.map((row, i) => (i === index ? { ...row, ...changes } : row)),
    });
  }

  function payRest(index: number) {
    const others = roundMoney(
      draft.payments.reduce(
        (sum, row, i) => (i === index ? sum : sum + parseNonNegativeNumberInput(row.amount)),
        0,
      ),
    );
    updatePayment(index, { amount: Math.max(roundMoney(total - others), 0).toFixed(2) });
  }

  /** A barcode scanner types the code and then presses Enter. */
  async function addByCode(code: string) {
    const cleanCode = code.trim();
    if (!cleanCode || isScanning.current) return;

    isScanning.current = true;
    try {
      const { products: found } = await findProducts(branchId, { text: cleanCode, page: 1, pageSize: 50 });
      const exact = found.find((item) => item.sku.toLowerCase() === cleanCode.toLowerCase());
      const product = exact ?? (found.length === 1 ? found[0] : undefined);

      if (!product) {
        toast.error(found.length ? t("More than one product matches. Choose one") : t("No product with code {code}", { code: cleanCode }));
        return;
      }

      if (product.stock <= 0) {
        toast.error(t("{name} is out of stock", { name: product.name }));
        return;
      }

      addToCart(product);
      setSearch("");
      setProductPage(1);
    } catch (error) {
      toast.error(t((error as Error).message));
    } finally {
      isScanning.current = false;
    }
  }

  function addToCart(product: PosProduct) {
    if (product.stock <= 0) return;

    if ((cart[product.id]?.quantity ?? 0) >= product.stock) {
      toast.error(t("Only {quantity} of {name} in stock", { quantity: formatQuantity(product.stock, product.unit), name: product.name }));
      return;
    }

    setCart((prev) => {
      const existing = prev[product.id];
      const currentQty = existing?.quantity ?? 0;
      const nextQty = Math.min(roundQuantity(currentQty + 1), product.stock);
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


  async function checkout(): Promise<ReceiptData> {
    const sale = {
      customer_phone: customerPhone.trim() || null,
      customer_name: customerName.trim() || null,
      customer_address: customerAddress.trim() || null,
      discount_amount: price.discountAmount,
      payments: paymentParts,
      expected_total: total,
      note: draft.note.trim() || null,
      items: cartItems.map((item) => ({
        product_id: item.product.id,
        quantity: item.quantity,
        unit_price: Number(item.product.sell_price),
      })),
    };
    const ref = requestKeys.keyFor(JSON.stringify(sale));
    const request = { ...sale, client_ref: ref };

    try {
      const saved = await callApi<CheckoutSuccessResponse>("/api/sales/checkout", {
        method: "POST",
        body: request,
        idempotencyKey: ref,
        timeoutMs: CHECKOUT_TIMEOUT_MS,
      });
      if (saved.below_cost) {
        toast(t("This sale was below the buying price"), { icon: "⚠️" });
      }
      return toReceipt(saved, sale.customer_name, cartItems.map((item) => item.product));
    } catch (error) {
      if (!(error instanceof ConnectionError)) throw error;

      // The number stays the same, so a sale that did reach the server is not saved again.
      const receipt = offlineReceipt(ref);
      await saveOfflineSale({
        ref,
        user_id: user.id,
        user_name: user.name,
        branch_id: branchId,
        sold_at: receipt.date,
        request,
        receipt,
      }).catch(() => {
        throw new Error("There is no connection, and this browser cannot keep the sale. Write it down");
      });
      return receipt;
    }
  }

  function offlineReceipt(ref: string): ReceiptData {
    return {
      saleId: null,
      clientRef: ref,
      date: new Date().toISOString(),
      customerName: customerName.trim() || null,
      customerPhone: customerPhone.trim() || null,
      items: cartItems.map((item) => ({
        name: item.product.name,
        unit: item.product.unit,
        quantity: item.quantity,
        price: Number(item.product.sell_price),
        total: roundMoney(Number(item.product.sell_price) * item.quantity),
      })),
      subtotal: price.subtotal,
      discount: price.discountAmount,
      vatPercent: settings.vat_percent,
      vatMode: settings.vat_mode,
      vat: price.vatAmount,
      rounding: price.roundingAmount,
      total,
      payments: paymentParts.map((part) => ({
        method: part.method,
        amount: part.method === "cash" ? roundMoney(part.amount - change) : part.amount,
      })),
      paid: roundMoney(paidAmount - change),
      due,
      change,
    };
  }

  const checkoutMutation = useMutation({
    mutationFn: checkout,
    onSuccess: (receipt) => {
      requestKeys.clear();
      toast.success(
        receipt.saleId === null
          ? t("Sale kept on this device. It is sent when the connection is back")
          : t("Sale #{saleId} completed", { saleId: receipt.saleId }),
      );
      setCheckoutSummary(receipt);
      clearSale();
      void queryClient.invalidateQueries({ queryKey: ["pos-products"] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      void queryClient.invalidateQueries({ queryKey: ["shifts"] });
    },
    onError: (error: Error) => {
      if (error instanceof ApiRequestError && [400, 404, 409].includes(error.status)) {
        refreshCart(cart);
        void queryClient.invalidateQueries({ queryKey: ["shifts"] });
      }
      toast.error(t(error.message));
    },
  });

  function handlePrintSlip() {
    if (checkoutSummary && !printHtml(buildReceiptHtml(checkoutSummary, t))) {
      toast.error(t("This browser cannot print the receipt"));
    }
  }

  function handleCheckoutClick() {
    if (checkoutMutation.isPending || cartItems.length === 0) return;

    const cash = paymentParts.find((part) => part.method === "cash")?.amount ?? 0;
    if (roundMoney(paidAmount - cash) > total) {
      toast.error(t("Only cash can be more than the bill"));
      return;
    }

    if (due > 0 && !customerPhone.trim()) {
      toast.error(t("Enter the full payment, or add the customer's phone number to sell on due"));
      return;
    }

    if (paidAmount <= 0 && total > 0) {
      setShowZeroPaidConfirm(true);
      return;
    }

    checkoutMutation.mutate();
  }

  function handleStartNewSale() {
    setCheckoutSummary(null);
    searchRef.current?.focus();
  }

  return (
    <div className="space-y-4">
    {can("shifts", "add") ? <ShiftNotice /> : null}
    {productsData?.saved_at ? (
      <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
        {t("No connection. You can keep selling. Prices and stock are from {date}.", { date: formatDateTime(productsData.saved_at) })}
      </p>
    ) : null}
    <div className="grid gap-6 xl:grid-cols-12">
      {/* Left: Product Catalog */}
      <section className="space-y-4 xl:col-span-7">
        {/* Search & Category Filter Bar */}
        <Card className="p-4 space-y-3">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-3 text-slate-400" />
            <input
              type="text"
              ref={searchRef}
              autoFocus
              aria-label={t("Search product by name, or scan a barcode")}
              placeholder={t("Search by name, or scan a barcode...")}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void addByCode(e.currentTarget.value);
                }
              }}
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
                aria-label={t("Clear search")}
                className="absolute right-2.5 top-2.5 rounded-md p-1 text-slate-400 hover:text-slate-600"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>

          {/* Category Chips */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {["All", ...(productsData?.categories ?? [])].map((cat) => {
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
                      ? "bg-primary text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                  }`}
                >
                  {cat === "All" ? t("All") : cat}
                </button>
              );
            })}
          </div>
        </Card>

        {/* Product Grid */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t("Products Available ({totalCount})", { totalCount: productsPagination.total_count })}
            </h2>
            {isLoading ? <span className="text-xs text-slate-400">{t("Loading catalog...")}</span> : null}
          </div>

          {products.length === 0 && !isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <ShoppingCart size={32} className="text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-700">
                {productsError ? t(productsError.message) : t("No products found")}
              </p>
              {productsError ? null : (
                <p className="text-xs text-slate-400">{t("Try adjusting your search or category filter")}</p>
              )}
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
                          <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white">
                            {formatQuantity(inCart)}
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
                          {t("Stock Out")}
                        </Badge>
                      ) : isLowStock ? (
                        <Badge variant="warning" size="sm" dot>
                          {t("{quantity} left", { quantity: formatQuantity(product.stock, product.unit) })}
                        </Badge>
                      ) : (
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {t("{quantity} in stock", { quantity: formatQuantity(product.stock, product.unit) })}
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
              {t("Page {page} of {totalPages}", { page: productsPagination.page, totalPages: productsPagination.total_pages })}
            </span>

            <div className="flex items-center gap-1.5">
              <Button
                size="xs"
                variant="secondary"
                onClick={() => setProductPage((prev) => Math.max(prev - 1, 1))}
                disabled={productsPagination.page <= 1}
              >
                <ChevronLeft size={14} />
                {t("Prev")}
              </Button>
              <Button
                size="xs"
                variant="secondary"
                onClick={() =>
                  setProductPage((prev) => Math.min(prev + 1, productsPagination.total_pages))
                }
                disabled={productsPagination.page >= productsPagination.total_pages}
              >
                {t("Next")}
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
              <h3 className="text-sm font-semibold tracking-tight text-slate-900">{t("Current Order")}</h3>
            </div>
            <div className="flex items-center gap-3">
              {heldSales.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowHeldSales(true)}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700"
                >
                  {t("Held ({count})", { count: heldSales.length })}
                </button>
              ) : null}
              {cartItems.length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={holdSale}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    {t("Hold")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCart(() => ({}))}
                    className="text-xs font-medium text-rose-600 hover:text-rose-700"
                  >
                    {t("Clear Cart")}
                  </button>
                </>
              ) : null}
            </div>
          </div>

          {/* Customer Lookup Form with Live AJAX Search */}
          <div className="mt-4 space-y-2.5">
            <div className="relative" ref={customerDropdownRef}>
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-slate-600">
                  {t("Customer Phone")} <span className="text-slate-400">{t("(needed for due)")}</span>
                </label>
                {selectedCustomer ? (
                  <button
                    type="button"
                    onClick={handleClearCustomer}
                    className="text-[10px] font-medium text-slate-400 hover:text-rose-600 transition-colors"
                  >
                    {t("Clear Customer")}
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
                  placeholder={t("Leave empty for walk-in")}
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
                      <span>{t("Searching customer database...")}</span>
                    </div>
                  ) : customerSearchResults.length === 0 ? (
                    <div className="p-3 text-center">
                      <p className="text-xs font-medium text-slate-700">{t("No registered customer found")}</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        {t("New profile will be registered automatically on checkout")}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {t("Existing Customers ({count})", { count: customerSearchResults.length })}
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
                                      {t("(No name saved)")}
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
                                    {t("VIP")}
                                  </Badge>
                                ) : cust.type === "Wholesale" ? (
                                  <Badge variant="info" size="sm">
                                    {t("Wholesale")}
                                  </Badge>
                                ) : null}

                                {dueAmount > 0 ? (
                                  <Badge variant="danger" size="sm">
                                    {t("Due {amount}", { amount: formatTaka(dueAmount) })}
                                  </Badge>
                                ) : null}

                                {cust.loyalty_points > 0 ? (
                                  <Badge variant="success" size="sm">
                                    {t("★ {loyaltyPoints} pts", { loyaltyPoints: cust.loyalty_points })}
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
                    <span className="text-[10px] text-emerald-700">({t(selectedCustomer.type)})</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    {Number(selectedCustomer.due) > 0 ? (
                      <span className="font-semibold text-rose-700">
                        {t("Due: {amount}", { amount: formatTaka(selectedCustomer.due) })}
                      </span>
                    ) : (
                      <span className="text-emerald-700">{t("No Dues")}</span>
                    )}
                    <span className="text-slate-300">•</span>
                    <span className="font-semibold text-emerald-700">
                      {t("★ {loyaltyPoints} pts", { loyaltyPoints: selectedCustomer.loyalty_points })}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="pos-customer-name" className="text-[11px] font-medium text-slate-600">{t("Customer Name")}</label>
                <input
                  id="pos-customer-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => updateDraft({ name: e.target.value })}
                  placeholder={t("Optional")}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300/80 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
              </div>
              <div>
                <label htmlFor="pos-address-location" className="text-[11px] font-medium text-slate-600">{t("Address / Location")}</label>
                <input
                  id="pos-address-location"
                  type="text"
                  value={customerAddress}
                  onChange={(e) => updateDraft({ address: e.target.value })}
                  placeholder={t("Optional")}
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
                <p className="text-xs text-slate-500">{t("Cart is empty")}</p>
                <p className="text-[11px] text-slate-400">{t("Click on products to add")}</p>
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
                      {formatTaka(item.product.sell_price)} / {item.product.unit}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white shadow-2xs">
                      <button
                        type="button"
                        onClick={() => updateQty(item.product.id, roundQuantity(item.quantity - 1))}
                        className="p-1 text-slate-500 hover:text-slate-800"
                        aria-label={t("Decrease quantity")}
                      >
                        <Minus size={13} />
                      </button>
                      <QuantityInput
                        key={item.quantity}
                        item={item}
                        onChange={(quantity) => updateQty(item.product.id, quantity)}
                      />
                      <button
                        type="button"
                        onClick={() => updateQty(item.product.id, roundQuantity(item.quantity + 1))}
                        className="p-1 text-slate-500 hover:text-slate-800"
                        aria-label={t("Increase quantity")}
                      >
                        <Plus size={13} />
                      </button>
                    </div>

                    <p className="w-16 text-right text-xs font-bold tabular-nums text-slate-900">
                      {formatTaka(roundMoney(Number(item.product.sell_price) * item.quantity))}
                    </p>

                    <button
                      type="button"
                      onClick={() => updateQty(item.product.id, 0)}
                      className="text-slate-400 hover:text-rose-600"
                      aria-label={t("Remove item")}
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
            <div>
              <label htmlFor="pos-discount" className="text-[11px] font-medium text-slate-600">
                {t("Discount ({currencySymbol})", { currencySymbol: settings.currency_symbol })}
              </label>
              <input
                id="pos-discount"
                type="number"
                min={0}
                step="0.01"
                value={draft.discount}
                onChange={(e) => updateDraft({ discount: e.target.value })}
                placeholder="0.00"
                className={fieldClass}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-600">
                  {t("Payment ({currencySymbol})", { currencySymbol: settings.currency_symbol })}
                </span>
                {draft.payments.length < PAYMENT_METHODS.length ? (
                  <button
                    type="button"
                    onClick={() => {
                      const used = draft.payments.map((row) => row.method);
                      const method = PAYMENT_METHODS.find((item) => !used.includes(item)) ?? "cash";
                      updateDraft({ payments: [...draft.payments, { method, amount: "", reference: "" }] });
                    }}
                    className="text-[10px] font-semibold text-blue-600 hover:underline"
                  >
                    {t("Split payment")}
                  </button>
                ) : null}
              </div>

              {draft.payments.map((row, index) => (
                <div key={index} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={t("Payment method")}
                      value={row.method}
                      onChange={(e) => updatePayment(index, { method: e.target.value as PaymentMethod })}
                      className={`${fieldClass} max-w-32`}
                    >
                      {PAYMENT_METHODS.map((method) => (
                        <option
                          key={method}
                          value={method}
                          disabled={draft.payments.some((item, i) => i !== index && item.method === method)}
                        >
                          {t(paymentMethodLabel(method))}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      aria-label={t("Amount paid by {value}", { value: t(paymentMethodLabel(row.method)) })}
                      value={row.amount}
                      onChange={(e) => updatePayment(index, { amount: e.target.value })}
                      placeholder="0.00"
                      className={`${fieldClass} min-w-0 flex-1`}
                    />
                    <button
                      type="button"
                      onClick={() => payRest(index)}
                      disabled={cartItems.length === 0}
                      className="text-[10px] font-semibold text-blue-600 hover:underline disabled:opacity-50"
                    >
                      {draft.payments.length > 1 ? t("Rest") : t("Full")}
                    </button>
                    {draft.payments.length > 1 ? (
                      <button
                        type="button"
                        aria-label={t("Remove {value}", { value: t(paymentMethodLabel(row.method)) })}
                        onClick={() =>
                          updateDraft({ payments: draft.payments.filter((_, i) => i !== index) })
                        }
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <X size={14} />
                      </button>
                    ) : null}
                  </div>
                  {row.method !== "cash" ? (
                    <input
                      type="text"
                      maxLength={100}
                      aria-label={t("{value} transaction number", { value: t(paymentMethodLabel(row.method)) })}
                      value={row.reference}
                      onChange={(e) => updatePayment(index, { reference: e.target.value })}
                      placeholder={t("Transaction number (optional)")}
                      className={fieldClass}
                    />
                  ) : null}
                </div>
              ))}
            </div>

            {/* Financial Ledger Block */}
            <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-xs tabular-nums">
              <SummaryRow label={t("Subtotal")} value={formatTaka(price.subtotal)} />
              {price.discountAmount > 0 ? (
                <SummaryRow label={t("Discount")} value={`-${formatTaka(price.discountAmount)}`} />
              ) : null}
              {price.vatAmount > 0 ? (
                <SummaryRow
                  label={`${settings.vat_mode === "inclusive" ? "Includes VAT" : "VAT"} ${settings.vat_percent}%`}
                  value={formatTaka(price.vatAmount)}
                />
              ) : null}
              {price.roundingAmount !== 0 ? (
                <SummaryRow label={t("Rounding")} value={formatTaka(price.roundingAmount)} />
              ) : null}
              <SummaryRow
                label={t("Grand Total")}
                value={formatTaka(total)}
                className="border-t border-slate-200/80 pt-1.5 text-sm font-bold text-slate-900"
              />
              <SummaryRow label={t("Paid")} value={formatTaka(paidAmount)} />
              {due > 0 ? (
                <SummaryRow label={t("Due to Record")} value={formatTaka(due)} className="font-semibold text-rose-700" />
              ) : null}
              {change > 0 ? (
                <SummaryRow label={t("Change to Return")} value={formatTaka(change)} className="font-semibold text-emerald-700" />
              ) : null}
            </div>

            {/* Checkout CTA */}
            <Button
              onClick={handleCheckoutClick}
              disabled={checkoutMutation.isPending || cartItems.length === 0}
              isLoading={checkoutMutation.isPending}
              size="lg"
              className="w-full bg-primary text-white hover:bg-primary-hover font-semibold shadow-md"
            >
              {t("Complete Sale ({amount})", { amount: formatTaka(total) })}
            </Button>
          </div>
        </Card>
      </section>

      {/* Confirmation Modal for Zero Paid (Full Due) */}
      <Modal
        isOpen={showZeroPaidConfirm && !checkoutSummary}
        onClose={() => setShowZeroPaidConfirm(false)}
        title={t("Confirm Credit / Due Sale")}
        maxWidth="sm"
      >
        <div className="p-5">
          <p className="text-xs text-slate-600 leading-relaxed">
            {t("Nothing has been paid. The full amount of")}{" "}
            <strong className="text-slate-900">{formatTaka(total)}</strong> {t("will be recorded as outstanding customer debt.")}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowZeroPaidConfirm(false)}
              disabled={checkoutMutation.isPending}
            >
              {t("Cancel")}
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
              {t("Confirm Due Sale")}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={showHeldSales} onClose={() => setShowHeldSales(false)} title={t("Held sales")} maxWidth="md">
        <ul className="divide-y divide-slate-100 p-5">
          {heldSales.map((held) => {
            const items = Object.values(held.draft.cart);
            return (
              <li key={held.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900">
                    {held.draft.name || held.draft.phone || t("Walk-in Customer")}
                  </p>
                  <p className="truncate text-slate-500">
                    {formatDateTime(held.heldAt)}: {items.map((item) => item.product.name).join(", ")}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="xs" onClick={() => resumeSale(held)}>
                    {t("Resume")}
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => setHeldSales((prev) => prev.filter((item) => item.id !== held.id))}
                  >
                    {t("Delete")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </Modal>

      <Modal
        isOpen={Boolean(checkoutSummary)}
        onClose={handleStartNewSale}
        title={checkoutSummary?.saleId === null
            ? t("Sale {clientRef} kept on this device", { clientRef: checkoutSummary.clientRef })
            : t("Sale #{saleId} completed", { saleId: checkoutSummary?.saleId ?? "" })}
        maxWidth="lg"
      >
        {checkoutSummary ? (
          <div className="space-y-4 p-5 text-xs">
            <p className="flex justify-between text-slate-600">
              <span>{checkoutSummary.customerName || checkoutSummary.customerPhone || t("Walk-in Customer")}</span>
              <span>{formatDateTime(checkoutSummary.date)}</span>
            </p>

            <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200">
              <table className="min-w-full">
                <thead className="bg-slate-50 text-[10px] font-semibold text-slate-500">
                  <tr>
                    <th className="p-2 text-left">{t("Item")}</th>
                    <th className="p-2 text-right">{t("Qty")}</th>
                    <th className="p-2 text-right">{t("Total")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {checkoutSummary.items.map((item, index) => (
                    <tr key={index}>
                      <td className="p-2 font-medium text-slate-900">{item.name}</td>
                      <td className="p-2 text-right tabular-nums text-slate-600">
                        {formatQuantity(item.quantity, item.unit)}
                      </td>
                      <td className="p-2 text-right font-semibold tabular-nums text-slate-900">
                        {formatTaka(item.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-1 tabular-nums">
              {receiptTotals(checkoutSummary, t).map((row) => (
                <SummaryRow
                  key={row.label}
                  label={row.label}
                  value={row.value}
                  className={
                    row.kind === "due"
                      ? "font-semibold text-rose-600"
                      : row.kind === "change"
                        ? "text-sm font-bold text-emerald-700"
                        : row.kind === "total"
                          ? "text-sm font-bold text-slate-900"
                          : undefined
                  }
                />
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={handlePrintSlip}>
                <Printer size={14} />
                {t("Print Slip")}
              </Button>
              <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={handleStartNewSale}>
                {t("Start New Sale")}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
    </div>
  );
}
