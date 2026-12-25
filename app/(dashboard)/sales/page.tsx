"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  CreditCard,
  DollarSign,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  User,
} from "lucide-react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { BranchFilter } from "@/components/common/BranchFilter";
import { useSession } from "@/components/providers/SessionProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatCard } from "@/components/ui/StatCard";
import { PaymentMethodSelect } from "@/components/common/PaymentMethodSelect";
import { printHtml } from "@/lib/html";
import { createIdempotencyKeys } from "@/lib/idempotency-key";
import { roundMoney } from "@/lib/money";
import { paymentMethodLabel, type PaymentMethod } from "@/lib/payment-methods";
import type { VatMode } from "@/lib/pricing";
import { buildReceiptHtml } from "@/lib/receipt";
import type { Translate } from "@/lib/i18n/translate";
import { formatQuantity, parseQuantity } from "@/lib/quantity";
import { useBranches } from "@/lib/use-branches";
import { formatDateTime, formatTaka } from "@/lib/utils";

type SalesSummary = {
  sale_count: number;
  gross_total: string;
  total_paid: string;
  total_due: string;
};

type SaleListItem = {
  id: number;
  branch_name: string;
  client_ref: string | null;
  is_offline: number;
  customer_name: string | null;
  customer_phone: string | null;
  subtotal: string;
  discount_percent: string;
  total: string;
  paid: string;
  due: string;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
  item_count: number;
  total_quantity: number;
  refund_count: number;
  refunded_quantity: string;
};

const PAYMENT_KINDS = { sale: "At sale", due: "Due payment", refund: "Refund" };

type RefundFilter = "all" | "refundable" | "refunded";

type SaleDetailItem = {
  id: number;
  branch_id: string;
  branch_name: string;
  client_ref: string | null;
  is_offline: number;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_address: string | null;
  subtotal: string;
  discount_percent: string;
  total: string;
  tendered: string;
  paid: string;
  due: string;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
  customer_type: "VIP" | "Regular" | "Wholesale" | null;
  discount_amount: string;
  vat_mode: VatMode;
  vat_percent: string;
  vat_amount: string;
  rounding_amount: string;
  customer_due: string | null;
  loyalty_points: number | null;
};

type SaleItem = {
  id: string;
  product_id: string;
  product_name: string;
  unit: string;
  allow_fraction: number;
  quantity: number;
  sell_price: string;
  total: string;
  created_at: string;
};

type DuePayment = {
  id: string;
  amount: string;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
};

type RefundItem = {
  id: string;
  refund_id: string;
  sale_item_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  gross_total: string;
  refund_total: string;
  created_at: string;
};

type SaleRefund = {
  id: string;
  refund_note: string | null;
  gross_amount: string;
  refund_amount: string;
  created_at: string;
  created_by_name: string | null;
  items: RefundItem[];
};

type SaleDetailResponse = {
  sale: SaleDetailItem;
  items: SaleItem[];
  payments: Array<{ kind: "sale" | "due" | "refund"; method: string; amount: string; reference: string | null; created_at: string }>;
  due_payments: DuePayment[];
  payment_summary: {
    total_due_paid: string;
  };
  refunds: SaleRefund[];
  refund_summary: {
    refund_count: number;
    units_refunded: string;
    gross_refunded: string;
    amount_refunded: string;
  };
};

type SalesListResponse = {
  sales: SaleListItem[];
  summary: SalesSummary;
  stats: {
    total_sells_30d: number;
    pending_dues_count: number;
    total_customers: number;
    new_customers_30d: number;
  };
  pagination: {
    page: number;
    page_size: number;
    total_count: number;
    total_pages: number;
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

function parseNumber(value: string | number | null | undefined) {
  const numeric = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(numeric) ? numeric : 0;
}

function resolveRefundBadge(sale: SaleListItem, t: Translate) {
  // total_quantity is what the customer still has.
  const refundedQty = parseNumber(sale.refunded_quantity);
  const remainingQty = parseNumber(sale.total_quantity);

  if (refundedQty > 0 && remainingQty <= 0) {
    return <Badge variant="danger" size="sm" dot>{t("Refunded")}</Badge>;
  }

  if (refundedQty > 0 && remainingQty > 0) {
    return <Badge variant="warning" size="sm" dot>{t("Partial Return")}</Badge>;
  }

  return null;
}

async function fetchSalesList(filters: {
  search: string;
  fromDate: string;
  toDate: string;
  dueOnly: boolean;
  refundFilter: RefundFilter;
  branchId: string;
  page: number;
  pageSize: number;
}) {
  const params = new URLSearchParams();
  if (filters.search.trim()) params.set("q", filters.search.trim());
  if (filters.fromDate) params.set("from", filters.fromDate);
  if (filters.toDate) params.set("to", filters.toDate);
  if (filters.dueOnly) params.set("dueOnly", "1");
  if (filters.refundFilter !== "all") params.set("refundFilter", filters.refundFilter);
  params.set("branchId", filters.branchId);
  params.set("page", String(filters.page));
  params.set("pageSize", String(filters.pageSize));

  const query = params.toString();
  const res = await fetch(query ? `/api/sales?${query}` : "/api/sales", { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<SalesListResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to load sales");
  return payload.data;
}

async function fetchSaleDetails(saleId: number) {
  const res = await fetch(`/api/sales/${saleId}`, { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<SaleDetailResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to load sale details");
  return payload.data;
}

/** The receipt as the sale stands now, after any returns. */
function printReceipt({ sale, items, payments, refund_summary: refunds }: SaleDetailResponse, hasBranches: boolean, t: Translate) {
  const paidByMethod = new Map<string, number>();
  for (const payment of payments) {
    const amount = roundMoney((paidByMethod.get(payment.method) ?? 0) + Number(payment.amount));
    paidByMethod.set(payment.method, amount);
  }

  const printed = printHtml(
    buildReceiptHtml({
      saleId: sale.id,
      date: sale.created_at,
      customerName: sale.customer_name,
      customerPhone: sale.customer_phone,
      cashier: sale.created_by_name,
      branchName: hasBranches ? sale.branch_name : null,
      items: items.map((item) => ({
        name: item.product_name,
        unit: item.unit,
        quantity: item.quantity,
        price: Number(item.sell_price),
        total: Number(item.total),
      })),
      subtotal: Number(sale.subtotal),
      discount: Number(sale.discount_amount),
      vatPercent: Number(sale.vat_percent),
      vatMode: sale.vat_mode,
      vat: Number(sale.vat_amount),
      rounding: Number(sale.rounding_amount),
      total: Number(sale.total),
      payments: [...paidByMethod]
        .filter(([, amount]) => amount !== 0)
        .map(([method, amount]) => ({ method, amount })),
      paid: Number(sale.paid),
      due: Number(sale.due),
      change: 0,
      refunded: Number(refunds.amount_refunded),
    }, t),
  );

  if (!printed) {
    toast.error(t("This browser cannot print the receipt"));
  }
}

export default function SalesPage() {
  const t = useT();
  const queryClient = useQueryClient();
  const initialRouteSaleId = useMemo(() => {
    if (typeof window === "undefined") return null;
    const routeSaleIdText = new URLSearchParams(window.location.search).get("saleId")?.trim() ?? "";
    if (!/^\d+$/.test(routeSaleIdText)) return null;
    const routeSaleId = Number(routeSaleIdText);
    return Number.isFinite(routeSaleId) && routeSaleId > 0 ? routeSaleId : null;
  }, []);

  const [search, setSearch] = useState(initialRouteSaleId ? String(initialRouteSaleId) : "");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [dueOnly, setDueOnly] = useState(false);
  const [refundFilter, setRefundFilter] = useState<RefundFilter>("all");
  const [branchId, setBranchId] = useState("all");
  const { user } = useSession();
  const { branches } = useBranches();
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [selectedSaleId, setSelectedSaleId] = useState<number | null>(initialRouteSaleId);
  const [dueAmount, setDueAmount] = useState("");
  const [dueNote, setDueNote] = useState("");
  const [dueMethod, setDueMethod] = useState<PaymentMethod>("cash");
  const [dueReference, setDueReference] = useState("");
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>("cash");
  const [dueKeys] = useState(() => createIdempotencyKeys("sale-due"));
  const [refundKeys] = useState(() => createIdempotencyKeys("sale-refund"));
  const [refundNote, setRefundNote] = useState("");
  const [refundQuantities, setRefundQuantities] = useState<Record<string, string>>({});

  const { data: salesData, isLoading: salesLoading } = useQuery({
    queryKey: ["sales-history", search, fromDate, toDate, dueOnly, refundFilter, branchId, page, pageSize],
    queryFn: () =>
      fetchSalesList({
        search,
        fromDate,
        toDate,
        dueOnly,
        refundFilter,
        branchId,
        page,
        pageSize,
      }),
  });

  const sales = useMemo(() => salesData?.sales ?? [], [salesData]);
  const stats = useMemo(
    () =>
      salesData?.stats ?? {
        total_sells_30d: 0,
        pending_dues_count: 0,
        total_customers: 0,
        new_customers_30d: 0,
      },
    [salesData],
  );

  const pagination = useMemo(
    () =>
      salesData?.pagination ?? {
        page,
        page_size: pageSize,
        total_count: sales.length,
        total_pages: 1,
      },
    [salesData, page, pageSize, sales.length],
  );

  const activeSaleId = useMemo(() => {
    if (sales.length === 0) return null;
    if (selectedSaleId && sales.some((sale) => sale.id === selectedSaleId)) return selectedSaleId;
    return sales[0].id;
  }, [sales, selectedSaleId]);

  const { data: saleDetail } = useQuery({
    queryKey: ["sale-detail", activeSaleId],
    queryFn: () => fetchSaleDetails(activeSaleId as number),
    enabled: Boolean(activeSaleId),
  });

  // Calculate already refunded units per sale item
  const refundedQuantityByItemId = useMemo(() => {
    const map: Record<string, number> = {};
    if (!saleDetail?.refunds) return map;
    for (const refund of saleDetail.refunds) {
      for (const rItem of refund.items ?? []) {
        map[rItem.sale_item_id] = (map[rItem.sale_item_id] ?? 0) + Number(rItem.quantity);
      }
    }
    return map;
  }, [saleDetail]);

  const selectedRefundItems = useMemo(() => {
    if (!saleDetail) return [];
    const selected: Array<{ sale_item_id: string; quantity: number }> = [];

    for (const item of saleDetail.items) {
      const rawValue = refundQuantities[item.id] ?? "";
      // What is left can always go back, also when it is not a whole number any more.
      const parsed = Number(rawValue) === item.quantity ? item.quantity : parseQuantity(rawValue, item.allow_fraction === 1);
      if (parsed === null) continue;

      const safeQuantity = Math.min(Math.max(parsed, 0), item.quantity);
      if (safeQuantity > 0) {
        selected.push({ sale_item_id: item.id, quantity: safeQuantity });
      }
    }
    return selected;
  }, [refundQuantities, saleDetail]);

  const collectDueMutation = useMutation({
    mutationFn: async () => {
      if (!activeSaleId) throw new Error("Select a sale first");
      const parsedAmount = Number(dueAmount);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        throw new Error("Enter a valid payment amount");
      }

      const body = JSON.stringify({
        amount: parsedAmount,
        method: dueMethod,
        reference: dueReference.trim() || null,
        note: dueNote.trim() || null,
      });
      const res = await fetch(`/api/sales/${activeSaleId}/due-payment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": dueKeys.keyFor(`${activeSaleId}:${body}`),
        },
        body,
      });

      const payload = (await res.json()) as ApiSuccess<unknown> | ApiErrorPayload;
      if (!res.ok || !payload.success) {
        throw new Error((payload as ApiErrorPayload).message ?? "Failed to collect due");
      }
    },
    onSuccess: async () => {
      toast.success(t("Due payment collected successfully"));
      dueKeys.clear();
      setDueAmount("");
      setDueNote("");
      setDueReference("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["sales-history"] }),
        queryClient.invalidateQueries({ queryKey: ["sale-detail", activeSaleId] }),
        queryClient.invalidateQueries({ queryKey: ["customers"] }),
      ]);
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  const refundMutation = useMutation({
    mutationFn: async () => {
      if (!activeSaleId) throw new Error("Select a sale first");
      if (selectedRefundItems.length === 0) throw new Error("Select at least one item to refund");

      const body = JSON.stringify({
        note: refundNote.trim() || null,
        method: refundMethod,
        items: selectedRefundItems,
      });
      const res = await fetch(`/api/sales/${activeSaleId}/refund`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": refundKeys.keyFor(`${activeSaleId}:${body}`),
        },
        body,
      });

      const payload = (await res.json()) as ApiSuccess<unknown> | ApiErrorPayload;
      if (!res.ok || !payload.success) {
        throw new Error((payload as ApiErrorPayload).message ?? "Failed to process refund");
      }
    },
    onSuccess: async () => {
      toast.success(t("Refund processed and inventory stock restored"));
      refundKeys.clear();
      setRefundNote("");
      setRefundQuantities({});
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["sales-history"] }),
        queryClient.invalidateQueries({ queryKey: ["sale-detail", activeSaleId] }),
        queryClient.invalidateQueries({ queryKey: ["stock-module"] }),
        queryClient.invalidateQueries({ queryKey: ["products"] }),
      ]);
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  return (
    <div className="space-y-6">
      {/* Top Stat Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title={t("30-Day Transactions")}
          value={String(stats.total_sells_30d)}
          accent="blue"
          icon={<Receipt size={15} />}
          hint={t("Completed checkout orders")}
        />
        <button
          type="button"
          onClick={() => {
            setDueOnly((prev) => !prev);
            setPage(1);
          }}
          className="block w-full cursor-pointer text-left"
        >
          <StatCard
            title={t("Pending Due Invoices")}
            value={String(stats.pending_dues_count)}
            accent={stats.pending_dues_count > 0 ? "orange" : "slate"}
            icon={<CreditCard size={15} />}
            hint={dueOnly ? t("Filter active (Showing dues)") : t("Click to show due invoices")}
          />
        </button>
        <StatCard
          title={t("Total Registered Clients")}
          value={String(stats.total_customers)}
          accent="slate"
          icon={<User size={15} />}
          hint={t("+{newCustomers30d} new in 30 days", { newCustomers30d: stats.new_customers_30d })}
        />
        <StatCard
          title={t("Period Revenue")}
          value={formatTaka(salesData?.summary?.gross_total ?? 0)}
          accent="green"
          icon={<DollarSign size={15} />}
          hint={t("Total sales in current scope")}
        />
      </div>

      {/* 2-Column Ledger & Inspector */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Sales Transactions Ledger (7 cols) */}
        <section className="space-y-3 xl:col-span-7">
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                  {t("Sales Ledger")}
                </h3>

                {/* Filter Pills */}
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      setRefundFilter("all");
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors ${
                      refundFilter === "all"
                        ? "bg-primary text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {t("All Orders")}
                  </button>
                  <button
                    onClick={() => {
                      setRefundFilter("refunded");
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors flex items-center gap-1 ${
                      refundFilter === "refunded"
                        ? "bg-rose-600 text-white"
                        : "bg-rose-50 text-rose-700 hover:bg-rose-100"
                    }`}
                  >
                    <RotateCcw size={11} />
                    {t("Returns / Refunds")}
                  </button>
                  <button
                    onClick={() => {
                      setRefundFilter("refundable");
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors ${
                      refundFilter === "refundable"
                        ? "bg-blue-600 text-white"
                        : "bg-blue-50 text-blue-700 hover:bg-blue-100"
                    }`}
                  >
                    {t("Refundable")}
                  </button>
                </div>
              </div>

              {/* Search and Date Range Toolbar */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder={t("Invoice, slip number, name or phone")}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    className="h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
                  />
                </div>

                <BranchFilter
                  value={branchId}
                  onChange={(value) => {
                    setBranchId(value);
                    setPage(1);
                  }}
                />

                <div className="flex items-center gap-1">
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => {
                      setFromDate(e.target.value);
                      setPage(1);
                    }}
                    className="h-9 rounded-lg border border-slate-200/90 bg-slate-50/60 px-2 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
                  />
                  <span className="text-xs text-slate-400">{t("to")}</span>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => {
                      setToDate(e.target.value);
                      setPage(1);
                    }}
                    className="h-9 rounded-lg border border-slate-200/90 bg-slate-50/60 px-2 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="p-3 text-left">{t("Invoice")}</th>
                    <th className="p-3 text-left">{t("Customer")}</th>
                    <th className="p-3 text-right">{t("Total")}</th>
                    <th className="p-3 text-right">{t("Due")}</th>
                    <th className="p-3 text-left">{t("Status")}</th>
                    <th className="p-3 text-right">{t("Date")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {salesLoading ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400">
                        {t("Loading sales transactions...")}
                      </td>
                    </tr>
                  ) : sales.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400">
                        {t("No transactions match your search.")}
                      </td>
                    </tr>
                  ) : (
                    sales.map((sale) => {
                      const isSelected = sale.id === activeSaleId;
                      const hasDue = parseNumber(sale.due) > 0;
                      const refundBadge = resolveRefundBadge(sale, t);

                      return (
                        <tr
                          key={sale.id}
                          onClick={() => {
                            setSelectedSaleId(sale.id);
                            setDueAmount("");
                            setDueNote("");
                            setRefundNote("");
                            setRefundQuantities({});
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? "bg-blue-50/70" : "hover:bg-slate-50/60"
                          }`}
                        >
                          <td className="p-3 font-semibold text-slate-900">
                            <button type="button" className="hover:underline">
                              #{sale.id}
                            </button>
                          </td>
                          <td className="p-3">
                            <p className="font-medium text-slate-900">
                              {sale.customer_name || t("Walk-in")}
                            </p>
                            <p className="font-mono text-[10px] text-slate-400">{sale.customer_phone}</p>
                          </td>
                          <td className="p-3 text-right font-bold text-slate-900 tabular-nums">
                            {formatTaka(sale.total)}
                          </td>
                          <td className="p-3 text-right tabular-nums">
                            {hasDue ? (
                              <span className="font-bold text-rose-600">{formatTaka(sale.due)}</span>
                            ) : (
                              <span className="text-slate-400">{formatTaka(0)}</span>
                            )}
                          </td>
                          <td className="p-3">
                            <div className="flex flex-col gap-1 items-start">
                              {hasDue ? (
                                <Badge variant="warning" size="sm" dot>
                                  {t("Due")}
                                </Badge>
                              ) : (
                                <Badge variant="success" size="sm">
                                  {t("Paid")}
                                </Badge>
                              )}
                              {refundBadge}
                            </div>
                          </td>
                          <td className="p-3 text-right text-slate-400 tabular-nums text-[11px]">
                            {formatDateTime(sale.created_at)}
                            {branches.length > 1 ? <span className="block">{sale.branch_name}</span> : null}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between border-t border-slate-100 p-3 text-xs text-slate-500">
              <span>{t("{totalCount} total sales", { totalCount: pagination.total_count })}</span>
              <div className="flex items-center gap-1">
                <Button
                  size="xs"
                  aria-label={t("Previous page")}
                  variant="secondary"
                  onClick={() => setPage((p) => Math.max(p - 1, 1))}
                  disabled={page <= 1}
                >
                  <ChevronLeft size={12} />
                </Button>
                <span className="px-2 font-mono text-[11px]">
                  {page} / {pagination.total_pages}
                </span>
                <Button
                  size="xs"
                  aria-label={t("Next page")}
                  variant="secondary"
                  onClick={() => setPage((p) => Math.min(p + 1, pagination.total_pages))}
                  disabled={page >= pagination.total_pages}
                >
                  <ChevronRight size={12} />
                </Button>
              </div>
            </div>
          </Card>
        </section>

        {/* Invoice Breakdown, Refund History & Actions (5 cols) */}
        <section className="space-y-4 xl:col-span-5">
          {!saleDetail ? (
            <Card className="p-12 text-center text-slate-400 text-xs">
              {t("Select an invoice from the ledger to inspect line items, collect dues, or process refunds.")}
            </Card>
          ) : (
            <>
              {/* Invoice Summary Card */}
              <Card className="p-4 space-y-3">
                <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {t("Invoice #{id}", { id: saleDetail.sale.id })}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {t("{date} • By {createdByName}", { date: formatDateTime(saleDetail.sale.created_at), createdByName: saleDetail.sale.created_by_name || t("Staff") })}
                    </p>
                    {branches.length > 1 ? (
                      <p className="mt-0.5 text-xs text-slate-500">{saleDetail.sale.branch_name}</p>
                    ) : null}
                    {saleDetail.sale.is_offline ? (
                      <p className="mt-0.5 text-xs text-slate-500">
                        {t("Sold without a connection, slip {clientRef}", { clientRef: saleDetail.sale.client_ref })}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Button size="xs" variant="secondary" onClick={() => printReceipt(saleDetail, branches.length > 1, t)}>
                      <Printer size={12} />
                      {t("Print receipt")}
                    </Button>
                    {parseNumber(saleDetail.sale.due) > 0 ? (
                      <Badge variant="warning" dot>
                        {t("Due {amount}", { amount: formatTaka(saleDetail.sale.due) })}
                      </Badge>
                    ) : (
                      <Badge variant="success">{t("Fully Settled")}</Badge>
                    )}
                    {saleDetail.refunds && saleDetail.refunds.length > 0 ? (
                      <Badge variant="danger" size="sm" dot>
                        {t("Refunds: {count}", { count: saleDetail.refunds.length })}
                      </Badge>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1 text-slate-600">
                  <div className="flex justify-between">
                    <span>{t("Customer:")}</span>
                    <span className="font-semibold text-slate-900">
                      {saleDetail.sale.customer_name || t("Walk-in Customer")}
                      {saleDetail.sale.customer_phone ? ` (${saleDetail.sale.customer_phone})` : ""}
                    </span>
                  </div>
                  {saleDetail.sale.note ? (
                    <div className="flex justify-between">
                      <span>{t("Note:")}</span>
                      <span className="text-slate-800">{saleDetail.sale.note}</span>
                    </div>
                  ) : null}
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-slate-200 bg-white p-2">
                    <p className="text-[10px] uppercase font-semibold text-slate-400">{t("Total Net")}</p>
                    <p className="font-bold text-slate-900 tabular-nums text-xs mt-0.5">
                      {formatTaka(saleDetail.sale.total)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-2">
                    <p className="text-[10px] uppercase font-semibold text-slate-400">{t("Paid Amount")}</p>
                    <p className="font-bold text-emerald-600 tabular-nums text-xs mt-0.5">
                      {formatTaka(saleDetail.sale.paid)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-2">
                    <p className="text-[10px] uppercase font-semibold text-slate-400">{t("Due Amount")}</p>
                    <p className="font-bold text-rose-600 tabular-nums text-xs mt-0.5">
                      {formatTaka(saleDetail.sale.due)}
                    </p>
                  </div>
                </div>
              </Card>

              {/* Due Payment Collection Box */}
              {parseNumber(saleDetail.sale.due) > 0 ? (
                <Card className="p-4 border-amber-200/80 bg-amber-50/30">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-900">
                    {t("Collect Due For Invoice #{id}", { id: saleDetail.sale.id })}
                  </h4>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <PaymentMethodSelect value={dueMethod} onChange={setDueMethod} />
                    <input
                      type="number"
                      aria-label={t("Payment amount")}
                      placeholder="0.00"
                      min="0.01"
                      step="0.01"
                      value={dueAmount}
                      onChange={(e) => setDueAmount(e.target.value)}
                      className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 font-bold focus:border-slate-900 focus:outline-none tabular-nums"
                    />
                    <Button
                      onClick={() => collectDueMutation.mutate()}
                      disabled={collectDueMutation.isPending || !dueAmount}
                      isLoading={collectDueMutation.isPending}
                      size="sm"
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs shrink-0"
                    >
                      {t("Receive Payment")}
                    </Button>
                  </div>
                  {dueMethod !== "cash" ? (
                    <input
                      type="text"
                      maxLength={100}
                      aria-label={t("Transaction number")}
                      placeholder={t("Transaction number (optional)")}
                      value={dueReference}
                      onChange={(e) => setDueReference(e.target.value)}
                      className="mt-2 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  ) : null}
                </Card>
              ) : null}

              {/* Purchased Items Table & Return Processor */}
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {t("Purchased Items ({count})", { count: saleDetail.items.length })}
                  </h4>
                  <span className="text-[11px] text-slate-400">{t("Specify return qty to process refund")}</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="min-w-full text-xs">
                    <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="p-2 text-left">{t("Item")}</th>
                        <th className="p-2 text-right">{t("Qty")}</th>
                        <th className="p-2 text-right">{t("Unit Price")}</th>
                        <th className="p-2 text-right">{t("Return Qty")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {saleDetail.items.map((item) => {
                        const alreadyRefunded = refundedQuantityByItemId[item.id] ?? 0;
                        const availableToRefund = item.quantity;

                        return (
                          <tr key={item.id}>
                            <td className="p-2">
                              <p className="font-medium text-slate-900">{item.product_name}</p>
                              {alreadyRefunded > 0 ? (
                                <p className="text-[10px] text-rose-600 font-medium">
                                  {t("{quantity} already refunded", { quantity: formatQuantity(alreadyRefunded, item.unit) })}
                                </p>
                              ) : null}
                            </td>
                            <td className="p-2 text-right font-mono tabular-nums text-slate-600">
                              {formatQuantity(item.quantity, item.unit)}
                            </td>
                            <td className="p-2 text-right tabular-nums text-slate-600">
                              {formatTaka(item.sell_price)}
                            </td>
                            <td className="p-2 text-right">
                              {saleDetail.sale.branch_id !== user.branch_id ? null : availableToRefund <= 0 ? (
                                <Badge variant="danger" size="sm">
                                  {t("Returned")}
                                </Badge>
                              ) : (
                                <input
                                  type="number"
                                  min="0"
                                  max={availableToRefund}
                                  step={item.allow_fraction ? 0.001 : 1}
                                  placeholder="0"
                                  value={refundQuantities[item.id] ?? ""}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setRefundQuantities((prev) => ({
                                      ...prev,
                                      [item.id]: val,
                                    }));
                                  }}
                                  className="h-7 w-16 rounded border border-slate-300 px-1 text-center text-xs font-bold text-rose-600 focus:border-slate-900 focus:outline-none"
                                />
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {saleDetail.sale.branch_id !== user.branch_id ? (
                  <p className="text-xs text-slate-500">
                    {t("Goods can only come back in {branchName}, where they were sold.", { branchName: saleDetail.sale.branch_name })}
                  </p>
                ) : selectedRefundItems.length > 0 ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs text-rose-900">
                      <span className="font-semibold">
                        {t("Refund these goods and put them back in stock")}
                      </span>
                    </div>

                    <input
                      type="text"
                      placeholder={t("Reason for return / refund note...")}
                      value={refundNote}
                      onChange={(e) => setRefundNote(e.target.value)}
                      className="h-8 w-full rounded-lg border border-rose-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
                    />

                    <div className="flex items-center gap-2 text-xs text-rose-900">
                      <span>{t("Return money by")}</span>
                      <PaymentMethodSelect value={refundMethod} onChange={setRefundMethod} />
                    </div>
                    <p className="text-[11px] text-slate-600">
                      {t("The refund first lowers any due on this invoice. Only the rest is paid back.")}
                    </p>

                    <Button
                      onClick={() => refundMutation.mutate()}
                      disabled={refundMutation.isPending}
                      isLoading={refundMutation.isPending}
                      size="sm"
                      className="w-full bg-rose-600 hover:bg-rose-700 text-white font-semibold shadow-xs"
                    >
                      {t("Process Stock Return & Refund")}
                    </Button>
                  </div>
                ) : null}
              </Card>

              {/* Refund & Return Event Records */}
              {saleDetail.refunds && saleDetail.refunds.length > 0 ? (
                <Card className="p-4 space-y-3.5 border-rose-200/80 bg-rose-50/20">
                  <div className="flex items-center justify-between border-b border-rose-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 text-rose-700">
                        <RotateCcw size={14} />
                      </div>
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-rose-950">
                          {t("Refund & Return History")}
                        </h4>
                        <p className="text-[10px] text-slate-500">
                          {t("Returns: {count}", { count: saleDetail.refunds.length })}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{t("Total Refunded")}</p>
                      <p className="text-xs font-extrabold text-rose-600 tabular-nums">
                        -{formatTaka(saleDetail.refund_summary.amount_refunded || saleDetail.refunds.reduce((s, r) => s + Number(r.refund_amount), 0))}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {saleDetail.refunds.map((refund, idx) => (
                      <div
                        key={refund.id || idx}
                        className="rounded-xl border border-rose-200/70 bg-white p-3.5 space-y-2.5 text-xs shadow-xs"
                      >
                        {/* Refund Header */}
                        <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-100 pb-2">
                          <div className="flex items-center gap-2 text-slate-600 text-[11px]">
                            <span className="font-mono font-bold text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
                              {t("Return #{value}", { value: refund.id ? refund.id.slice(0, 8) : idx + 1 })}
                            </span>
                            <span>&bull;</span>
                            <span className="text-slate-500">{formatDateTime(refund.created_at)}</span>
                            <span>&bull;</span>
                            <span className="text-slate-600">{t("By {createdByName}", { createdByName: refund.created_by_name || t("Staff") })}</span>
                          </div>
                          <Badge variant="rose" size="sm" className="font-mono font-bold">
                            -{formatTaka(refund.refund_amount)}
                          </Badge>
                        </div>

                        {/* Refund Reason / Note */}
                        <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-3 py-2 text-xs">
                          <span className="font-semibold text-slate-700">{t("Reason / Note:")} </span>
                          <span className={refund.refund_note ? "text-slate-900 font-medium" : "italic text-slate-400"}>
                            {refund.refund_note || t("General stock return / No note provided")}
                          </span>
                        </div>

                        {/* Returned Items */}
                        {refund.items && refund.items.length > 0 ? (
                          <div className="space-y-1.5 pt-1">
                            <p className="text-[10px] uppercase font-bold text-slate-400">
                              {t("Returned Items & Inventory Restock:")}
                            </p>
                            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/60 overflow-hidden">
                              {refund.items.map((rItem, rIdx) => (
                                <div
                                  key={rItem.id || rIdx}
                                  className="flex items-center justify-between bg-slate-50/40 px-3 py-2 text-xs"
                                >
                                  <div className="min-w-0 flex-1 pr-2">
                                    <p className="font-medium text-slate-900 truncate">{rItem.product_name}</p>
                                    <p className="text-[10px] text-rose-600 font-medium">
                                      {t("Back in stock: {quantity}", { quantity: formatQuantity(rItem.quantity) })}
                                    </p>
                                  </div>
                                  <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                                    -{formatTaka(rItem.refund_total || rItem.gross_total)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </Card>
              ) : null}

              {/* Payment Timeline / Due Receipts */}
              {saleDetail.payments.length > 0 ? (
                <Card className="p-4 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {t("Payment Timeline")}
                  </h4>
                  <div className="divide-y divide-slate-100 text-xs">
                    {saleDetail.payments.map((payment, index) => {
                      const amount = Number(payment.amount);
                      return (
                        <div key={index} className="flex items-center justify-between gap-2 py-2">
                          <div>
                            <span className={`font-bold ${amount < 0 ? "text-rose-600" : "text-emerald-600"}`}>
                              {amount < 0 ? "-" : "+"}
                              {formatTaka(Math.abs(amount))}
                            </span>
                            <span className="ml-2 text-slate-500">
                              {t(PAYMENT_KINDS[payment.kind])}, {t(paymentMethodLabel(payment.method))}
                              {payment.reference ? ` (${payment.reference})` : ""}
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-400">
                            {formatDateTime(payment.created_at)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
