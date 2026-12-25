"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Search, Trash2, Truck } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";
import { Pager, type Pagination } from "@/components/common/Pager";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { SupplierAccount } from "@/components/suppliers/SupplierAccount";
import { SupplierDialog } from "@/components/suppliers/SupplierDialog";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CheckField } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { SlideOver } from "@/components/ui/SlideOver";
import { StatCard } from "@/components/ui/StatCard";
import { callApi } from "@/lib/api";
import type { Supplier } from "@/lib/purchases";
import { formatDate, formatTaka } from "@/lib/utils";

type SupplierList = {
  suppliers: Supplier[];
  summary: { total_due: number; due_count: number; total_advance: number };
  pagination: Pagination;
};

export default function SuppliersPage() {
  const t = useT();
  const { can } = useSession();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [isDueOnly, setIsDueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const [opened, setOpened] = useState<Supplier | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["suppliers", "list", search, isDueOnly, page],
    queryFn: () => {
      const params = new URLSearchParams({ q: search, page: String(page) });
      if (isDueOnly) params.set("dueOnly", "1");
      return callApi<SupplierList>(`/api/suppliers?${params}`);
    },
  });

  const remove = useMutation({
    mutationFn: (supplier: Supplier) => callApi(`/api/suppliers/${supplier.id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      toast.success(t("Supplier removed from the list"));
    },
    onError: (failure: Error) => toast.error(t(failure.message)),
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          title={t("You owe suppliers")}
          value={formatTaka(data?.summary.total_due ?? 0)}
          valueClassName="text-lg font-semibold text-rose-700"
        />
        <StatCard title={t("Suppliers to pay")} value={String(data?.summary.due_count ?? 0)} />
        <StatCard title={t("Paid in advance")} value={formatTaka(data?.summary.total_advance ?? 0)} />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-4 border-b border-slate-100 p-4">
          <div className="w-full sm:w-72">
            <Input
              aria-label={t("Search suppliers")}
              placeholder={t("Search by name or phone")}
              leftIcon={<Search size={14} />}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
          <CheckField
            label={t("Only with a due")}
            checked={isDueOnly}
            onChange={(value) => {
              setIsDueOnly(value);
              setPage(1);
            }}
          />
          {can("suppliers", "add") ? (
            <Button size="sm" className="ml-auto" onClick={() => setEditing("new")}>
              <Plus size={14} />
              {t("Add supplier")}
            </Button>
          ) : null}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-160 text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Supplier")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Last goods")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("Open orders")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("Due")}</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {data?.suppliers.map((supplier) => {
                const due = Number(supplier.due);
                return (
                  <tr key={supplier.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setOpened(supplier)}
                        className="text-left font-semibold text-blue-600 hover:underline"
                      >
                        {supplier.name}
                      </button>
                      <span className="block text-[11px] text-slate-500">
                        {[supplier.phone, supplier.address].filter(Boolean).join(", ")}
                      </span>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {supplier.last_received_at ? formatDate(supplier.last_received_at) : ""}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{supplier.open_orders}</td>
                    <td
                      className={`px-4 py-3 text-right font-semibold tabular-nums ${due > 0 ? "text-rose-700" : due < 0 ? "text-emerald-700" : "text-slate-500"}`}
                    >
                      {due < 0 ? t("Advance {amount}", { amount: formatTaka(-due) }) : formatTaka(due)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5">
                        {can("suppliers", "edit") ? (
                          <Button
                            size="xs"
                            variant="secondary"
                            aria-label={t("Edit {name}", { name: supplier.name })}
                            onClick={() => setEditing(supplier)}
                          >
                            <Pencil size={13} />
                          </Button>
                        ) : null}
                        {can("suppliers", "delete") ? (
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-label={t("Remove {name}", { name: supplier.name })}
                            onClick={() => {
                              if (window.confirm(t("Remove {name} from the list? The history stays.", { name: supplier.name }))) {
                                remove.mutate(supplier);
                              }
                            }}
                          >
                            <Trash2 size={13} />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {isLoading ? <p className="p-6 text-center text-xs text-slate-500">{t("Loading...")}</p> : null}
        {error ? <p className="p-6 text-center text-xs text-rose-700">{t(error.message)}</p> : null}
        {data?.suppliers.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-10 text-center">
            <Truck size={28} className="text-slate-300" />
            <p className="text-sm font-medium text-slate-700">
              {search || isDueOnly ? t("No supplier found") : t("No suppliers yet")}
            </p>
            {search || isDueOnly ? null : (
              <p className="text-xs text-slate-500">
                {t("Add the people you buy from, with what you owe them today.")}
              </p>
            )}
          </div>
        ) : null}
        {data ? <Pager pagination={data.pagination} onChange={setPage} /> : null}
      </Card>

      {editing ? (
        <SupplierDialog supplier={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
      <SlideOver
        isOpen={opened !== null}
        onClose={() => setOpened(null)}
        title={opened?.name}
        description={opened ? [opened.phone, opened.address].filter(Boolean).join(", ") : undefined}
      >
        {opened ? <SupplierAccount key={opened.id} supplierId={opened.id} /> : null}
      </SlideOver>
    </div>
  );
}
