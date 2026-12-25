"use client";

import { useT } from "@/components/providers/LanguageProvider";
import type { ShiftCash } from "@/lib/shifts";
import { formatTaka } from "@/lib/utils";

/** How the cash that should be in the drawer is made up. */
export function ShiftCashTable({ cash }: { cash: ShiftCash }) {
  const t = useT();
  const rows = [
    { label: t("Cash at the start"), amount: cash.opening_cash, isShown: true },
    { label: t("Cash from sales"), amount: cash.sale_cash, isShown: true },
    { label: t("Dues collected in cash"), amount: cash.due_cash },
    { label: t("Cash put in"), amount: cash.cash_in },
    { label: t("Refunds in cash"), amount: -cash.refund_cash },
    { label: t("Paid to suppliers"), amount: -cash.supplier_cash },
    { label: t("Cash taken out"), amount: -cash.cash_out },
  ].filter((row) => row.isShown || row.amount !== 0);

  return (
    <dl className="space-y-1.5 text-xs tabular-nums">
      {rows.map((row) => (
        <div key={row.label} className="flex justify-between text-slate-600">
          <dt>{row.label}</dt>
          <dd>{formatTaka(row.amount)}</dd>
        </div>
      ))}
      <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold text-slate-900">
        <dt>{t("Should be in the drawer")}</dt>
        <dd>{formatTaka(cash.expected_cash)}</dd>
      </div>
    </dl>
  );
}
