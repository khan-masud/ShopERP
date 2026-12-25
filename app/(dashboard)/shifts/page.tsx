"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, LockKeyhole, Wallet } from "lucide-react";
import { useState } from "react";
import { BranchFilter } from "@/components/common/BranchFilter";
import { Pager, type Pagination } from "@/components/common/Pager";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { ShiftCashTable } from "@/components/shifts/ShiftCashTable";
import { CashMoveDialog, CloseShiftDialog, OpenShiftDialog } from "@/components/shifts/ShiftDialogs";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { SlideOver } from "@/components/ui/SlideOver";
import { callApi } from "@/lib/api";
import { roundMoney } from "@/lib/money";
import { paymentMethodLabel } from "@/lib/payment-methods";
import { type Shift, type ShiftDetail, useCurrentShift } from "@/lib/shifts";
import { formatDateTime, formatTaka } from "@/lib/utils";

type ShiftList = {
  shifts: Shift[];
  can_manage: boolean;
  summary: { open_count: number; total_short: number; total_over: number };
  pagination: Pagination;
};

type OpenDialog = "open" | "cash" | "close" | null;

const differenceOf = (shift: Shift) =>
  shift.closed_at ? roundMoney(Number(shift.counted_cash) - Number(shift.expected_cash)) : null;

function Difference({ value }: { value: number | null }) {
  const t = useT();
  if (value === null) return <Badge variant="info">{t("Open")}</Badge>;
  if (value === 0) return <Badge variant="success">{t("Right")}</Badge>;
  return (
    <span className={`font-semibold tabular-nums ${value < 0 ? "text-rose-700" : "text-amber-700"}`}>
      {value > 0 ? "+" : ""}
      {formatTaka(value)}
    </span>
  );
}

function ShiftDetails({ detail }: { detail: ShiftDetail }) {
  const t = useT();
  const { shift, payments, movements } = detail;

  return (
    <div className="space-y-6">
      <ShiftCashTable cash={detail.cash} />

      {shift.closed_at ? (
        <div className="space-y-1.5 text-xs tabular-nums text-slate-600">
          <div className="flex justify-between">
            <span>{t("Cash counted")}</span>
            <span className="font-semibold text-slate-900">{formatTaka(shift.counted_cash ?? 0)}</span>
          </div>
          <div className="flex justify-between">
            <span>{t("Difference")}</span>
            <Difference value={differenceOf(shift)} />
          </div>
          <div className="flex justify-between">
            <span>{t("Closed by")}</span>
            <span>{shift.closed_by_name}</span>
          </div>
          {shift.note ? <p className="rounded-lg bg-slate-50 p-2.5 text-slate-700">{shift.note}</p> : null}
        </div>
      ) : null}

      <section>
        <h3 className="mb-2 text-xs font-semibold text-slate-900">
          {t("Money by method, {count} sales", { count: detail.sale_count })}
        </h3>
        {payments.length === 0 ? (
          <p className="text-xs text-slate-500">{t("No money was taken yet")}</p>
        ) : (
          payments.map((row) => (
            <div key={row.method} className="flex justify-between py-1 text-xs tabular-nums text-slate-600">
              <span>{t(paymentMethodLabel(row.method))}</span>
              <span>{formatTaka(row.amount)}</span>
            </div>
          ))
        )}
      </section>

      {movements.length > 0 ? (
        <section>
          <h3 className="mb-2 text-xs font-semibold text-slate-900">{t("Cash in and out")}</h3>
          {movements.map((row) => (
            <div key={row.id} className="flex justify-between gap-3 border-t border-slate-100 py-1.5 text-xs text-slate-600">
              <span>
                {row.reason}
                <span className="block text-[11px] text-slate-400">{formatDateTime(row.created_at)}</span>
              </span>
              <span className="tabular-nums">{formatTaka(row.amount)}</span>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

export default function ShiftsPage() {
  const t = useT();
  const { user, can } = useSession();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [closing, setClosing] = useState<ShiftDetail | null>(null);
  const [branchId, setBranchId] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);

  const { data: currentData } = useCurrentShift();
  const current = currentData?.current ?? null;
  const { data, isLoading, error } = useQuery({
    queryKey: ["shifts", "list", branchId, from, to, page],
    queryFn: () => {
      const params = new URLSearchParams({ branchId, page: String(page) });
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      return callApi<ShiftList>(`/api/shifts?${params}`);
    },
  });
  const { data: selected } = useQuery({
    queryKey: ["shifts", "detail", selectedId],
    queryFn: () => callApi<ShiftDetail>(`/api/shifts/${selectedId}`),
    enabled: selectedId !== null,
  });
  const canWork = can("shifts", "add");
  const closeDialog = () => setDialog(null);

  return (
    <div className="space-y-6">
      <Card className="p-5">
        {current ? (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {t("Your shift #{id} is open", { id: current.shift.id })}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {t("Since {time} in {branch}, {count} sales", {
                    time: formatDateTime(current.shift.opened_at),
                    branch: current.shift.branch_name,
                    count: current.sale_count,
                  })}
                </p>
              </div>
              {canWork ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setDialog("close")}>
                    <LockKeyhole size={14} />
                    {t("Close shift")}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setDialog("cash")}>
                    <ArrowLeftRight size={14} />
                    {t("Cash in or out")}
                  </Button>
                </div>
              ) : null}
            </div>
            <ShiftCashTable cash={current.cash} />
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{t("You have no open shift")}</h2>
              <p className="mt-1 text-xs text-slate-500">
                {t("Open one before you sell, and the cash of the day can be checked at closing.")}
              </p>
            </div>
            {canWork ? (
              <Button size="sm" onClick={() => setDialog("open")}>
                <Wallet size={14} />
                {t("Open shift")}
              </Button>
            ) : null}
          </div>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
          <div className="mr-auto">
            <h2 className="text-sm font-semibold text-slate-900">
              {data?.can_manage ? t("All shifts") : t("Your shifts")}
            </h2>
            {data ? (
              <p className="mt-1 text-xs text-slate-500">
                {t("{open} open, {short} missing and {over} too much in this list", {
                  open: data.summary.open_count,
                  short: formatTaka(data.summary.total_short),
                  over: formatTaka(data.summary.total_over),
                })}
              </p>
            ) : null}
          </div>
          {data?.can_manage ? (
            <BranchFilter
              value={branchId}
              onChange={(value) => {
                setBranchId(value);
                setPage(1);
              }}
            />
          ) : null}
          <div className="flex items-end gap-2">
            <Input
              label={t("From")}
              type="date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                setPage(1);
              }}
            />
            <Input
              label={t("To")}
              type="date"
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-170 text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("Shift")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Opened")}</th>
                <th className="px-4 py-2.5 font-medium">{t("Closed")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("Expected")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("Counted")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("Difference")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {data?.shifts.map((shift) => (
                <tr key={shift.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setSelectedId(shift.id)}
                      className="text-left font-semibold text-blue-600 hover:underline"
                    >
                      #{shift.id} {shift.user_name}
                    </button>
                    <span className="block text-[11px] text-slate-500">{shift.branch_name}</span>
                  </td>
                  <td className="px-4 py-3 tabular-nums">{formatDateTime(shift.opened_at)}</td>
                  <td className="px-4 py-3 tabular-nums">
                    {shift.closed_at ? formatDateTime(shift.closed_at) : ""}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {shift.expected_cash === null ? "" : formatTaka(shift.expected_cash)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {shift.counted_cash === null ? "" : formatTaka(shift.counted_cash)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Difference value={differenceOf(shift)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {isLoading ? <p className="p-6 text-center text-xs text-slate-500">{t("Loading...")}</p> : null}
        {error ? <p className="p-6 text-center text-xs text-rose-700">{t(error.message)}</p> : null}
        {data?.shifts.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-500">{t("No shifts here yet")}</p>
        ) : null}
        {data ? <Pager pagination={data.pagination} onChange={setPage} /> : null}
      </Card>

      <SlideOver
        isOpen={selectedId !== null}
        onClose={() => setSelectedId(null)}
        title={selected ? `#${selected.shift.id} ${selected.shift.user_name}` : t("Shift")}
        description={selected ? `${selected.shift.branch_name}, ${formatDateTime(selected.shift.opened_at)}` : undefined}
        width="md"
      >
        {selected ? (
          <div className="space-y-6">
            <ShiftDetails detail={selected} />
            {!selected.shift.closed_at && (selected.shift.user_id === user.id ? canWork : can("shifts", "edit")) ? (
              <Button
                size="sm"
                onClick={() => {
                  setClosing(selected);
                  setSelectedId(null);
                }}
              >
                <LockKeyhole size={14} />
                {t("Close shift")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </SlideOver>

      {dialog === "open" ? <OpenShiftDialog onClose={closeDialog} /> : null}
      {dialog === "cash" && current ? <CashMoveDialog shiftId={current.shift.id} onClose={closeDialog} /> : null}
      {dialog === "close" && current ? <CloseShiftDialog detail={current} onClose={closeDialog} /> : null}
      {closing ? <CloseShiftDialog detail={closing} onClose={() => setClosing(null)} /> : null}
    </div>
  );
}
