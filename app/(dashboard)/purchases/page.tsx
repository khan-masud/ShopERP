"use client";

import { useQuery } from "@tanstack/react-query";
import { PackagePlus, Plus, Search } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { BranchFilter } from "@/components/common/BranchFilter";
import { Pager, type Pagination } from "@/components/common/Pager";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { NewPurchase } from "@/components/suppliers/NewPurchase";
import { PurchaseView } from "@/components/suppliers/PurchaseView";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { SlideOver } from "@/components/ui/SlideOver";
import { callApi } from "@/lib/api";
import { type Purchase, PURCHASE_STATUS } from "@/lib/purchases";
import { formatDate, formatTaka } from "@/lib/utils";

type PurchaseList = { purchases: Purchase[]; pagination: Pagination };

export default function PurchasesPage() {
  const t = useT();
  const { can } = useSession();
  const opened = Number(useSearchParams().get("open")) || null;
  const [openId, setOpenId] = useState<number | null>(opened);
  const [isAdding, setIsAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [branchId, setBranchId] = useState("all");
  const [page, setPage] = useState(1);

  const { data, isLoading, error } = useQuery({
    queryKey: ["purchases", "list", search, status, branchId, page],
    queryFn: () =>
      callApi<PurchaseList>(
        `/api/purchases?${new URLSearchParams({ q: search, status, branchId, page: String(page) })}`,
      ),
  });

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <div className="w-full sm:w-72">
            <Input
              aria-label={t("Search purchases")}
              placeholder={t("Supplier, bill or purchase number")}
              leftIcon={<Search size={14} />}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            aria-label={t("Status")}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-slate-300/90 bg-white px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
          >
            <option value="">{t("Every status")}</option>
            <option value="open">{t("Still to come")}</option>
            {Object.entries(PURCHASE_STATUS).map(([key, item]) => (
              <option key={key} value={key}>
                {t(item.label)}
              </option>
            ))}
          </select>
          <BranchFilter
            value={branchId}
            onChange={(value) => {
              setBranchId(value);
              setPage(1);
            }}
          />
          {can("suppliers", "add") ? (
            <Button size="sm" className="ml-auto" onClick={() => setIsAdding(true)}>
              <Plus size={14} />
              {t("New purchase")}
            </Button>
          ) : null}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-180 text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Purchase")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Date")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Branch")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Status")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("Order total")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("Received")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {data?.purchases.map((purchase) => (
                <tr key={purchase.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setOpenId(purchase.id)}
                      className="text-left font-semibold text-blue-600 hover:underline"
                    >
                      #{purchase.id} {purchase.supplier_name}
                    </button>
                    <span className="block text-[11px] text-slate-500">
                      {t("{count} products", { count: purchase.item_count })}
                      {purchase.reference ? `, ${purchase.reference}` : ""}
                    </span>
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatDate(purchase.created_at)}</td>
                  <td className="px-4 py-3">{purchase.branch_name}</td>
                  <td className="px-4 py-3">
                    <Badge variant={PURCHASE_STATUS[purchase.status].variant}>
                      {t(PURCHASE_STATUS[purchase.status].label)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatTaka(purchase.order_total)}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {formatTaka(purchase.received_total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {isLoading ? <p className="p-6 text-center text-xs text-slate-500">{t("Loading...")}</p> : null}
        {error ? <p className="p-6 text-center text-xs text-rose-700">{t(error.message)}</p> : null}
        {data?.purchases.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-10 text-center">
            <PackagePlus size={28} className="text-slate-300" />
            <p className="text-sm font-medium text-slate-700">{t("No purchases here yet")}</p>
            <p className="text-xs text-slate-500">
              {t("Save what you buy here, and the stock, the buying price and the supplier's due follow.")}
            </p>
          </div>
        ) : null}
        {data ? <Pager pagination={data.pagination} onChange={setPage} /> : null}
      </Card>

      {isAdding ? (
        <NewPurchase
          onClose={() => setIsAdding(false)}
          onSaved={(id) => {
            setIsAdding(false);
            setOpenId(id);
          }}
        />
      ) : null}
      <SlideOver
        isOpen={openId !== null}
        onClose={() => setOpenId(null)}
        title={openId ? t("Purchase #{id}", { id: openId }) : undefined}
        width="xl"
      >
        {openId ? <PurchaseView key={openId} purchaseId={openId} /> : null}
      </SlideOver>
    </div>
  );
}
