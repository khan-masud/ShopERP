"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Pencil,
  Plus,
  Receipt,
  Search,
  User,
  Users,
} from "lucide-react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { StatCard } from "@/components/ui/StatCard";
import { PaymentMethodSelect } from "@/components/common/PaymentMethodSelect";
import { createIdempotencyKeys } from "@/lib/idempotency-key";
import { paymentMethodLabel, type PaymentMethod } from "@/lib/payment-methods";
import { formatDateTime, formatTaka, getRuntimeSiteSettings } from "@/lib/utils";

type CustomerListItem = {
  id: string;
  name: string | null;
  phone: string;
  address: string | null;
  note: string | null;
  type: "VIP" | "Regular" | "Wholesale";
  due: string;
  loyalty_points: number;
  sale_count: number;
  total_sales: string;
  total_due_paid: string;
  last_sale_at: string | null;
};

type SaleHistoryItem = {
  id: number;
  total: string;
  paid: string;
  due: string;
  discount_percent: string;
  created_at: string;
};

type DuePaymentItem = {
  id: string;
  method: string;
  sale_id: number | null;
  amount: string;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
};

type CustomerHistoryResponse = {
  customer: {
    id: string;
    name: string | null;
    phone: string;
    address: string | null;
    note: string | null;
    type: "VIP" | "Regular" | "Wholesale";
    due: string;
    loyalty_points: number;
    created_at: string;
    updated_at: string;
  };
  summary: {
    sale_count: number;
    total_sales: string;
    total_paid: string;
    total_due: string;
    total_due_paid: string;
    last_sale_at: string | null;
  };
  sales: SaleHistoryItem[];
  outstanding_sales: SaleHistoryItem[];
  due_payments: DuePaymentItem[];
};

type CustomersResponse = {
  customers: CustomerListItem[];
  stats: {
    total_customers: number;
    total_regular_customers: number;
    customers_with_due: number;
    total_sell_30d: number;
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

type PermissionFlags = {
  can_view: boolean;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
};

type AuthMeResponse = {
  user: {
    id: string;
    name: string;
    email: string;
    role: "admin" | "staff";
  };
  permission_map: Record<string, PermissionFlags>;
};

type UpdateCustomerPayload = {
  phone: string;
  name: string | null;
  address: string | null;
  note: string | null;
  type: CreateCustomerForm["type"];
};

type CreateCustomerPayload = {
  phone: string;
  name: string | null;
  address: string | null;
  note: string | null;
  type: "VIP" | "Regular" | "Wholesale";
};

type CreateCustomerForm = {
  phone: string;
  name: string;
  address: string;
  note: string;
  type: "VIP" | "Regular" | "Wholesale";
};

type UpdateCustomerResponse = {
  customer: CustomerHistoryResponse["customer"];
};

async function fetchCustomers(search: string, page: number, pageSize: number, dueOnly: boolean) {
  const params = new URLSearchParams();
  if (search.trim()) params.set("q", search.trim());
  if (dueOnly) params.set("dueOnly", "1");
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));

  const res = await fetch(`/api/customers?${params.toString()}`, { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<CustomersResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to load customers");
  return payload.data;
}

async function fetchCustomerHistory(phone: string) {
  const res = await fetch(`/api/customers/phone/${encodeURIComponent(phone)}`, { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<CustomerHistoryResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to load customer history");
  return payload.data;
}

async function updateCustomerByPhone(currentPhone: string, payloadBody: UpdateCustomerPayload) {
  const res = await fetch(`/api/customers/phone/${encodeURIComponent(currentPhone)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payloadBody),
  });

  const payload = (await res.json()) as ApiSuccess<UpdateCustomerResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to update customer");
  return payload.data;
}

async function createCustomerApi(payloadBody: CreateCustomerPayload) {
  const res = await fetch("/api/customers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payloadBody),
  });

  const payload = (await res.json()) as ApiSuccess<{ customer: CustomerListItem }> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to create customer");
  return payload.data;
}

async function fetchAuthMe() {
  const res = await fetch("/api/auth/me", { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<AuthMeResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to load user session");
  return payload.data;
}

export default function CustomersPage() {
  const t = useT();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [dueOnly, setDueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [selectedPhone, setSelectedPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [saleId, setSaleId] = useState("");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [requestKeys] = useState(() => createIdempotencyKeys("customer-due"));

  /** What was typed for one customer must never be collected from another. */
  function selectCustomer(phone: string) {
    setSelectedPhone(phone);
    setAmount("");
    setSaleId("");
    setNote("");
    setReference("");
  }

  // Edit Customer Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editFormData, setEditFormData] = useState<CreateCustomerForm>({
    phone: "",
    name: "",
    address: "",
    note: "",
    type: "Regular",
  });

  // Create Customer Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createFormData, setCreateFormData] = useState<CreateCustomerForm>({
    phone: "",
    name: "",
    address: "",
    note: "",
    type: "Regular",
  });

  const { data: customersData, isLoading: customersLoading } = useQuery({
    queryKey: ["customers", search, dueOnly, page, pageSize],
    queryFn: () => fetchCustomers(search, page, pageSize, dueOnly),
  });

  const { data: authMe } = useQuery({
    queryKey: ["auth-me-permissions"],
    queryFn: fetchAuthMe,
    staleTime: 60 * 1000,
    retry: 0,
  });

  const customers = useMemo(() => customersData?.customers ?? [], [customersData]);
  const customersStats = customersData?.stats ?? {
    total_customers: 0,
    total_regular_customers: 0,
    customers_with_due: 0,
    total_sell_30d: 0,
  };
  const customersPagination = customersData?.pagination ?? {
    page,
    page_size: pageSize,
    total_count: customers.length,
    total_pages: 1,
  };

  const canEditCustomer = authMe?.permission_map?.customers?.can_edit ?? true;
  const canAddCustomer = authMe?.permission_map?.customers?.can_add ?? true;

  const selectedCustomerExists = useMemo(
    () => customers.some((item) => item.phone === selectedPhone),
    [customers, selectedPhone],
  );

  const fallbackPhone = customers[0]?.phone ?? "";
  const activePhone = selectedCustomerExists ? selectedPhone : (selectedPhone || fallbackPhone);

  const { data: history } = useQuery({
    queryKey: ["customer-history", activePhone],
    queryFn: () => fetchCustomerHistory(activePhone),
    enabled: Boolean(activePhone),
  });

  const collectDueMutation = useMutation({
    mutationFn: async () => {
      if (!activePhone) throw new Error("Select a customer first");
      const parsedAmount = Number(amount);
      if (!parsedAmount || parsedAmount <= 0) throw new Error("Enter a valid payment amount");

      const body = JSON.stringify({
        amount: parsedAmount,
        sale_id: saleId ? Number(saleId) : null,
        method,
        reference: reference.trim() || null,
        note: note.trim() || null,
      });
      const res = await fetch(`/api/customers/phone/${encodeURIComponent(activePhone)}/due-payment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": requestKeys.keyFor(`${activePhone}:${body}`),
        },
        body,
      });

      const payload = (await res.json()) as ApiSuccess<unknown> | ApiErrorPayload;
      if (!res.ok || !payload.success) {
        throw new Error((payload as ApiErrorPayload).message ?? "Failed to collect due payment");
      }
    },
    onSuccess: async () => {
      toast.success(t("Due payment collected successfully"));
      requestKeys.clear();
      setAmount("");
      setSaleId("");
      setNote("");
      setReference("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["customers"] }),
        queryClient.invalidateQueries({ queryKey: ["customer-history", activePhone] }),
      ]);
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  const updateCustomerMutation = useMutation({
    mutationFn: async () => {
      if (!activePhone) throw new Error("Select a customer first");
      const nextPhone = editFormData.phone.trim();
      if (!nextPhone) throw new Error("Phone number is required");

      return updateCustomerByPhone(activePhone, {
        phone: nextPhone,
        name: editFormData.name.trim() || null,
        address: editFormData.address.trim() || null,
        note: editFormData.note.trim() || null,
        type: editFormData.type,
      });
    },
    onSuccess: async (data) => {
      const updatedPhone = data.customer.phone;
      setSelectedPhone(updatedPhone);
      setIsEditModalOpen(false);
      toast.success(t("Customer profile updated successfully"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["customers"] }),
        queryClient.invalidateQueries({ queryKey: ["customer-history", activePhone] }),
        queryClient.invalidateQueries({ queryKey: ["customer-history", updatedPhone] }),
      ]);
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  const createCustomerMutation = useMutation({
    mutationFn: async () => {
      const phone = createFormData.phone.trim();
      if (!phone) throw new Error("Phone number is required");

      return createCustomerApi({
        phone,
        name: createFormData.name.trim() || null,
        address: createFormData.address.trim() || null,
        note: createFormData.note.trim() || null,
        type: createFormData.type,
      });
    },
    onSuccess: async (data) => {
      const newPhone = data.customer.phone;
      setSelectedPhone(newPhone);
      setIsCreateModalOpen(false);
      setCreateFormData({
        phone: "",
        name: "",
        address: "",
        note: "",
        type: "Regular",
      });
      toast.success(t("Customer created successfully"));
      await queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function handleOpenEditModal() {
    if (!history) return;
    setEditFormData({
      phone: history.customer.phone,
      name: history.customer.name ?? "",
      address: history.customer.address ?? "",
      note: history.customer.note ?? "",
      type: history.customer.type,
    });
    setIsEditModalOpen(true);
  }

  return (
    <div className="space-y-6">
      {/* Top Stat Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title={t("Total Customers")}
          value={String(customersStats.total_customers)}
          accent="slate"
          icon={<Users size={15} />}
          hint={t("Registered customer base")}
        />
        <StatCard
          title={t("Regular Accounts")}
          value={String(customersStats.total_regular_customers)}
          accent="blue"
          icon={<User size={15} />}
          hint={t("Active regular shoppers")}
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
            title={t("Due Accounts")}
            value={String(customersStats.customers_with_due)}
            accent={customersStats.customers_with_due > 0 ? "orange" : "slate"}
            icon={<CreditCard size={15} />}
            hint={dueOnly ? t("Filter active (Showing due)") : t("Click to view due accounts")}
          />
        </button>
        <StatCard
          title={t("30-Day Orders")}
          value={String(customersStats.total_sell_30d)}
          accent="green"
          icon={<Receipt size={15} />}
          hint={t("Invoices in last 30 days")}
        />
      </div>

      {/* 2-Column Main Layout: Directory & Selected Ledger */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Customer Directory (5 cols) */}
        <section className="xl:col-span-5">
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                    {t("Customer Directory")}
                  </h3>
                  <p className="text-[11px] text-slate-500">{t("Search and manage client profiles")}</p>
                </div>
                {canAddCustomer ? (
                  <Button
                    size="xs"
                    onClick={() => setIsCreateModalOpen(true)}
                    className="inline-flex items-center gap-1 bg-primary hover:bg-primary-hover text-white font-medium shadow-xs"
                  >
                    <Plus size={12} />
                    {t("Add Customer")}
                  </Button>
                ) : null}
              </div>

              <div className="relative">
                <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder={t("Filter by name or phone...")}
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                />
              </div>

              {dueOnly ? (
                <div className="flex items-center justify-between bg-amber-50/80 px-2.5 py-1.5 rounded-lg border border-amber-200/80">
                  <span className="text-[11px] font-semibold text-amber-800">{t("Showing only accounts with due")}</span>
                  <button
                    onClick={() => setDueOnly(false)}
                    className="text-[10px] font-bold uppercase text-amber-900 hover:underline"
                  >
                    {t("Clear Filter")}
                  </button>
                </div>
              ) : null}
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="p-3 text-left">{t("Customer")}</th>
                    <th className="p-3 text-left">{t("Type")}</th>
                    <th className="p-3 text-right">{t("Due Balance")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customersLoading ? (
                    <tr>
                      <td colSpan={3} className="p-8 text-center text-slate-400">
                        {t("Loading directory...")}
                      </td>
                    </tr>
                  ) : customers.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="p-8 text-center text-slate-400">
                        {t("No customers matched criteria.")}
                      </td>
                    </tr>
                  ) : (
                    customers.map((c) => {
                      const isSelected = c.phone === activePhone;
                      const hasDue = Number(c.due) > 0;

                      return (
                        <tr
                          key={c.id}
                          onClick={() => selectCustomer(c.phone)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? "bg-blue-50/70" : "hover:bg-slate-50/60"
                          }`}
                        >
                          <td className="p-3">
                            <button type="button" className="font-semibold text-slate-900 hover:underline">
                              {c.name || t("No name")}
                            </button>
                            <p className="font-mono text-[11px] text-slate-500">{c.phone}</p>
                          </td>
                          <td className="p-3">
                            {c.type === "VIP" ? (
                              <Badge variant="purple" size="sm">
                                {t("VIP")}
                              </Badge>
                            ) : c.type === "Wholesale" ? (
                              <Badge variant="info" size="sm">
                                {t("Wholesale")}
                              </Badge>
                            ) : (
                              <span className="text-slate-500 text-[11px]">{t("Regular")}</span>
                            )}
                          </td>
                          <td className="p-3 text-right">
                            {hasDue ? (
                              <span className="font-bold text-rose-600 tabular-nums">
                                {formatTaka(c.due)}
                              </span>
                            ) : (
                              <span className="text-slate-400 tabular-nums">{formatTaka(0)}</span>
                            )}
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
              <span>{t("{totalCount} total", { totalCount: customersPagination.total_count })}</span>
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
                  {page} / {customersPagination.total_pages}
                </span>
                <Button
                  size="xs"
                  aria-label={t("Next page")}
                  variant="secondary"
                  onClick={() => setPage((p) => Math.min(p + 1, customersPagination.total_pages))}
                  disabled={page >= customersPagination.total_pages}
                >
                  <ChevronRight size={12} />
                </Button>
              </div>
            </div>
          </Card>
        </section>

        {/* Selected Customer Ledger & Due Collection (7 cols) */}
        <section className="space-y-4 xl:col-span-7">
          {!history ? (
            <Card className="p-12 text-center text-slate-400 text-xs">
              {t("Select a customer from the left directory to view transaction ledger and collect dues.")}
            </Card>
          ) : (
            <>
              {/* Profile Card with Edit CTA */}
              <Card className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">
                        {history.customer.name || t("No name")}
                      </h3>
                      {history.customer.type === "VIP" ? (
                        <Badge variant="purple" size="sm">
                          {t("VIP Customer")}
                        </Badge>
                      ) : history.customer.type === "Wholesale" ? (
                        <Badge variant="info" size="sm">
                          {t("Wholesale")}
                        </Badge>
                      ) : (
                        <Badge variant="slate" size="sm">
                          {t("Regular")}
                        </Badge>
                      )}

                      {canEditCustomer ? (
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={handleOpenEditModal}
                          className="ml-1 inline-flex items-center gap-1 text-[11px] text-slate-600 hover:text-slate-900"
                        >
                          <Pencil size={11} />
                          {t("Edit Profile")}
                        </Button>
                      ) : null}
                    </div>

                    <p className="font-mono text-xs text-slate-500 mt-0.5">
                      {history.customer.phone}
                    </p>

                    {history.customer.address ? (
                      <p className="text-xs text-slate-500 mt-1">{history.customer.address}</p>
                    ) : null}

                    {history.customer.note ? (
                      <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200/60 rounded px-2 py-1 mt-2">
                        <span className="font-semibold text-slate-700">{t("Note:")}</span> {history.customer.note}
                      </p>
                    ) : null}
                  </div>

                  <div className="text-right">
                    <p className="text-[10px] uppercase font-semibold text-slate-400 tracking-wider">
                      {t("Outstanding Due")}
                    </p>
                    <p
                      className={`text-lg font-extrabold tabular-nums ${
                        Number(history.customer.due) > 0 ? "text-rose-600" : "text-emerald-600"
                      }`}
                    >
                      {formatTaka(history.customer.due)}
                    </p>
                  </div>
                </div>

                {/* KPI Metrics */}
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-lg bg-slate-50 p-2.5 text-center">
                    <p className="text-[10px] uppercase font-semibold text-slate-400">{t("Total Spent")}</p>
                    <p className="font-bold text-slate-900 tabular-nums text-xs mt-0.5">
                      {formatTaka(history.summary.total_sales)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 text-center">
                    <p className="text-[10px] uppercase font-semibold text-slate-400">{t("Due Recovered")}</p>
                    <p className="font-bold text-emerald-600 tabular-nums text-xs mt-0.5">
                      {formatTaka(history.summary.total_due_paid)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 text-center">
                    <p className="text-[10px] uppercase font-semibold text-slate-400">{t("Loyalty Points")}</p>
                    <p className="font-bold text-slate-900 tabular-nums text-xs mt-0.5">
                      {history.customer.loyalty_points}
                    </p>
                  </div>
                </div>
              </Card>

              {/* Due Collection Action Box */}
              {canEditCustomer && Number(history.customer.due) > 0 ? (
                <Card className="p-4 border-amber-200/80 bg-amber-50/30">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-900">
                    {t("Collect Due Payment")}
                  </h4>

                  <div className="mt-3 grid gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-4">
                      <label htmlFor="customers-amount-currency-symbol" className="block text-xs font-medium text-slate-700">{t("Amount ({currencySymbol}) *", { currencySymbol: getRuntimeSiteSettings().currency_symbol })}</label>
                      <input
                        id="customers-amount-currency-symbol"
                        type="number"
                        min="0.01"
                        step="0.01"
                        placeholder="0.00"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 font-bold focus:border-slate-900 focus:outline-none tabular-nums"
                      />
                    </div>

                    <div className="sm:col-span-5">
                      <label htmlFor="customers-apply-to-sale" className="block text-xs font-medium text-slate-700">
                        {t("Apply To Sale")}
                      </label>
                      <select
                        id="customers-apply-to-sale"
                        value={saleId}
                        onChange={(e) => setSaleId(e.target.value)}
                        className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
                      >
                        <option value="">{t("Auto-allocate (Oldest first)")}</option>
                        {history.outstanding_sales.map((s) => (
                          <option key={s.id} value={s.id}>
                            {t("Invoice #{id} - Due {amount}", { id: s.id, amount: formatTaka(s.due) })}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-3">
                      <label htmlFor="customer-due-method" className="mb-1 block text-xs font-medium text-slate-700">
                        {t("Method")}
                      </label>
                      <PaymentMethodSelect id="customer-due-method" value={method} onChange={setMethod} />
                    </div>

                    <div className="sm:col-span-5">
                      <label htmlFor="customers-note" className="block text-xs font-medium text-slate-700">{t("Note")}</label>
                      <input
                        id="customers-note"
                        type="text"
                        maxLength={255}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder={t("Optional")}
                        className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <label htmlFor="customers-transaction-number" className="block text-xs font-medium text-slate-700">{t("Transaction number")}</label>
                      <input
                        id="customers-transaction-number"
                        type="text"
                        maxLength={100}
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder={t("Optional")}
                        className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-3 flex items-end">
                      <Button
                        onClick={() => collectDueMutation.mutate()}
                        disabled={collectDueMutation.isPending || !amount}
                        isLoading={collectDueMutation.isPending}
                        size="sm"
                        className="h-9 w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs"
                      >
                        {t("Collect Due")}
                      </Button>
                    </div>
                  </div>
                </Card>
              ) : null}

              {/* Sales Ledger History */}
              <Card className="overflow-hidden">
                <div className="border-b border-slate-100 p-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t("Purchase Order History")}
                  </h4>
                </div>

                <div className="overflow-x-auto">
                  <table className="min-w-full text-xs">
                    <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500 border-b border-slate-100">
                      <tr>
                        <th className="p-2.5 text-left">{t("Invoice")}</th>
                        <th className="p-2.5 text-right">{t("Total")}</th>
                        <th className="p-2.5 text-right">{t("Paid")}</th>
                        <th className="p-2.5 text-right">{t("Due")}</th>
                        <th className="p-2.5 text-right">{t("Date")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {history.sales.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-6 text-center text-slate-400">
                            {t("No purchases recorded.")}
                          </td>
                        </tr>
                      ) : (
                        history.sales.map((sale) => (
                          <tr key={sale.id} className="hover:bg-slate-50/60 transition-colors">
                            <td className="p-2.5 font-semibold text-blue-600">
                              <Link href={`/sales?saleId=${sale.id}`} className="hover:underline">
                                #{sale.id}
                              </Link>
                            </td>
                            <td className="p-2.5 text-right font-bold text-slate-900 tabular-nums">
                              {formatTaka(sale.total)}
                            </td>
                            <td className="p-2.5 text-right tabular-nums text-slate-600">
                              {formatTaka(sale.paid)}
                            </td>
                            <td className="p-2.5 text-right tabular-nums font-semibold">
                              {Number(sale.due) > 0 ? (
                                <span className="text-rose-600">{formatTaka(sale.due)}</span>
                              ) : (
                                <span className="text-slate-400">{formatTaka(0)}</span>
                              )}
                            </td>
                            <td className="p-2.5 text-right text-slate-400 tabular-nums text-[11px]">
                              {formatDateTime(sale.created_at)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Due Payments Recovery Log */}
              {history.due_payments.length > 0 ? (
                <Card className="overflow-hidden">
                  <div className="border-b border-slate-100 p-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      {t("Due Recovery Records")}
                    </h4>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="min-w-full text-xs">
                      <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="p-2.5 text-left">{t("Invoice Ref")}</th>
                          <th className="p-2.5 text-right">{t("Amount Paid")}</th>
                          <th className="p-2.5 text-left">{t("Method")}</th>
                          <th className="p-2.5 text-left">{t("Collected By")}</th>
                          <th className="p-2.5 text-right">{t("Date")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {history.due_payments.map((p) => (
                          <tr key={p.id} className="hover:bg-slate-50/60 transition-colors">
                            <td className="p-2.5 font-medium text-slate-700">
                              {p.sale_id ? `#${p.sale_id}` : t("Account Credit")}
                            </td>
                            <td className="p-2.5 text-right font-bold text-emerald-600 tabular-nums">
                              +{formatTaka(p.amount)}
                            </td>
                            <td className="p-2.5 text-slate-500">{t(paymentMethodLabel(p.method))}</td>
                            <td className="p-2.5 text-slate-500">{p.created_by_name || t("Staff")}</td>
                            <td className="p-2.5 text-right text-slate-400 tabular-nums text-[11px]">
                              {formatDateTime(p.created_at)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              ) : null}
            </>
          )}
        </section>
      </div>

      {/* Edit Customer Profile Modal */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title={t("Edit Customer Profile")}
        description={t("Update customer contact information, address, and remarks.")}
        maxWidth="md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateCustomerMutation.mutate();
          }}
          className="space-y-4 p-5"
        >
          <div>
            <label htmlFor="customers-phone-number" className="block text-xs font-semibold text-slate-700">{t("Phone Number *")}</label>
            <input
              id="customers-phone-number"
              type="text"
              required
              value={editFormData.phone}
              onChange={(e) => setEditFormData((prev) => ({ ...prev, phone: e.target.value }))}
              placeholder={t("e.g. {example}", { example: "01712345678" })}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 font-mono focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="customers-full-name" className="block text-xs font-semibold text-slate-700">{t("Full Name")}</label>
            <input
              id="customers-full-name"
              type="text"
              value={editFormData.name}
              onChange={(e) => setEditFormData((prev) => ({ ...prev, name: e.target.value }))}
              placeholder={t("e.g. Masud Rana")}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="customers-customer-type" className="block text-xs font-semibold text-slate-700">{t("Customer Type")}</label>
            <select
              id="customers-customer-type"
              value={editFormData.type}
              onChange={(e) =>
                setEditFormData((prev) => ({
                  ...prev,
                  type: e.target.value as "VIP" | "Regular" | "Wholesale",
                }))
              }
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="Regular">{t("Regular Customer")}</option>
              <option value="VIP">{t("VIP Customer")}</option>
              <option value="Wholesale">{t("Wholesale Customer")}</option>
            </select>
          </div>

          <div>
            <label htmlFor="customers-address" className="block text-xs font-semibold text-slate-700">{t("Address")}</label>
            <input
              id="customers-address"
              type="text"
              value={editFormData.address}
              onChange={(e) => setEditFormData((prev) => ({ ...prev, address: e.target.value }))}
              placeholder={t("e.g. House 12, Road 4, Dhanmondi, Dhaka")}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="customers-remarks-customer-notes" className="block text-xs font-semibold text-slate-700">{t("Remarks / Customer Notes")}</label>
            <textarea
              id="customers-remarks-customer-notes"
              rows={3}
              value={editFormData.note}
              onChange={(e) => setEditFormData((prev) => ({ ...prev, note: e.target.value }))}
              placeholder={t("Special credit limits, instructions, or notes...")}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsEditModalOpen(false)}
            >
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              isLoading={updateCustomerMutation.isPending}
              disabled={updateCustomerMutation.isPending || !editFormData.phone.trim()}
              className="bg-primary hover:bg-primary-hover text-white font-semibold"
            >
              {t("Save Changes")}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create New Customer Modal */}
      <Modal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        title={t("Add New Customer")}
        description={t("Register a new customer profile.")}
        maxWidth="md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createCustomerMutation.mutate();
          }}
          className="space-y-4 p-5"
        >
          <div>
            <label htmlFor="customers-phone-number-2" className="block text-xs font-semibold text-slate-700">{t("Phone Number *")}</label>
            <input
              id="customers-phone-number-2"
              type="text"
              required
              value={createFormData.phone}
              onChange={(e) => setCreateFormData((prev) => ({ ...prev, phone: e.target.value }))}
              placeholder={t("e.g. {example}", { example: "01712345678" })}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 font-mono focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="customers-full-name-2" className="block text-xs font-semibold text-slate-700">{t("Full Name")}</label>
            <input
              id="customers-full-name-2"
              type="text"
              value={createFormData.name}
              onChange={(e) => setCreateFormData((prev) => ({ ...prev, name: e.target.value }))}
              placeholder={t("e.g. Rahim Ahmed")}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="customers-customer-type-2" className="block text-xs font-semibold text-slate-700">{t("Customer Type")}</label>
            <select
              id="customers-customer-type-2"
              value={createFormData.type}
              onChange={(e) =>
                setCreateFormData((prev) => ({
                  ...prev,
                  type: e.target.value as "VIP" | "Regular" | "Wholesale",
                }))
              }
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              <option value="Regular">{t("Regular Customer")}</option>
              <option value="VIP">{t("VIP Customer")}</option>
              <option value="Wholesale">{t("Wholesale Customer")}</option>
            </select>
          </div>

          <div>
            <label htmlFor="customers-address-2" className="block text-xs font-semibold text-slate-700">{t("Address")}</label>
            <input
              id="customers-address-2"
              type="text"
              value={createFormData.address}
              onChange={(e) => setCreateFormData((prev) => ({ ...prev, address: e.target.value }))}
              placeholder={t("e.g. Mirpur 10, Dhaka")}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="customers-remarks-note" className="block text-xs font-semibold text-slate-700">{t("Remarks / Note")}</label>
            <textarea
              id="customers-remarks-note"
              rows={3}
              value={createFormData.note}
              onChange={(e) => setCreateFormData((prev) => ({ ...prev, note: e.target.value }))}
              placeholder={t("Optional notes or references...")}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsCreateModalOpen(false)}
            >
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              isLoading={createCustomerMutation.isPending}
              disabled={createCustomerMutation.isPending || !createFormData.phone.trim()}
              className="bg-primary hover:bg-primary-hover text-white font-semibold"
            >
              {t("Create Customer")}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
