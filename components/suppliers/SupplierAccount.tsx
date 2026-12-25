"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import {
  emptySupplierPayment,
  SupplierPaymentFields,
  toPaymentRequest,
} from "@/components/suppliers/PaymentFields";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { callApi } from "@/lib/api";
import { createIdempotencyKeys } from "@/lib/idempotency-key";
import { paymentMethodLabel } from "@/lib/payment-methods";
import type { Supplier, SupplierEntry } from "@/lib/purchases";
import { formatDateTime, formatTaka } from "@/lib/utils";

const ENTRY_LABELS: Record<SupplierEntry["kind"], string> = {
  receive: "Goods received",
  return: "Goods returned",
  payment: "Paid",
  refund: "Money back from the supplier",
};

function PaymentForm({ supplier }: { supplier: Supplier }) {
  const t = useT();
  const queryClient = useQueryClient();
  const due = Number(supplier.due);
  const [kind, setKind] = useState<"payment" | "refund">("payment");
  const [draft, setDraft] = useState(emptySupplierPayment);
  const [note, setNote] = useState("");
  const [requestKeys] = useState(() => createIdempotencyKeys("supplier-payment"));
  const isAdvance = kind === "payment" && Number(draft.amount) > Math.max(due, 0);

  const pay = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({ ...toPaymentRequest(draft), kind, note: note.trim() || null });
      return callApi(`/api/suppliers/${supplier.id}/payments`, {
        method: "POST",
        body,
        idempotencyKey: requestKeys.keyFor(`${supplier.id} ${body}`),
      });
    },
    onSuccess: () => {
      requestKeys.clear();
      setDraft(emptySupplierPayment);
      setNote("");
      setKind("payment");
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      void queryClient.invalidateQueries({ queryKey: ["shifts"] });
      toast.success(t("Payment saved"));
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    pay.mutate();
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-200 p-4">
      {due < 0 ? (
        <SelectField
          label={t("What happened")}
          value={kind}
          onChange={(event) => setKind(event.target.value as "payment" | "refund")}
        >
          <option value="payment">{t("You paid the supplier")}</option>
          <option value="refund">{t("The supplier gave money back")}</option>
        </SelectField>
      ) : null}
      <SupplierPaymentFields label={t("Amount")} value={draft} onChange={setDraft} isRequired />
      <Input
        label={t("Note")}
        maxLength={255}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder={t("Optional")}
      />
      {isAdvance ? (
        <p className="text-xs text-amber-800">{t("This is more than you owe. The rest is kept as an advance.")}</p>
      ) : null}
      <Button size="sm" type="submit" isLoading={pay.isPending}>
        {t("Save payment")}
      </Button>
    </form>
  );
}

export function SupplierAccount({ supplierId }: { supplierId: string }) {
  const t = useT();
  const { can } = useSession();
  const { data, isLoading, error } = useQuery({
    queryKey: ["suppliers", "account", supplierId],
    queryFn: () =>
      callApi<{ supplier: Supplier; entries: SupplierEntry[] }>(`/api/suppliers/${supplierId}`),
  });

  if (isLoading) return <p className="text-xs text-slate-500">{t("Loading...")}</p>;
  if (error) return <p className="text-xs text-rose-700">{t(error.message)}</p>;
  if (!data) return null;

  const { supplier, entries } = data;
  const due = Number(supplier.due);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-slate-500">{due < 0 ? t("They owe you (advance)") : t("You owe them")}</p>
        <p className={`text-2xl font-semibold tabular-nums ${due > 0 ? "text-rose-700" : "text-emerald-700"}`}>
          {formatTaka(Math.abs(due))}
        </p>
        {supplier.note ? <p className="mt-2 text-xs text-slate-600">{supplier.note}</p> : null}
      </div>

      {can("suppliers", "edit") ? <PaymentForm supplier={supplier} /> : null}

      <section>
        <h3 className="mb-2 text-xs font-semibold text-slate-900">{t("Account")}</h3>
        <ul className="divide-y divide-slate-100 text-xs">
          {entries.map((entry) => (
            <li key={entry.id} className="flex justify-between gap-4 py-2.5">
              <div>
                <p className="font-medium text-slate-900">
                  {t(ENTRY_LABELS[entry.kind])}
                  {entry.method ? `, ${t(paymentMethodLabel(entry.method))}` : ""}
                  {entry.purchase_id ? (
                    <Link href={`/purchases?open=${entry.purchase_id}`} className="ml-1.5 text-blue-600 hover:underline">
                      #{entry.purchase_id}
                    </Link>
                  ) : null}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {[formatDateTime(entry.created_at), entry.branch_name, entry.reference, entry.note]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p className={entry.change > 0 ? "text-rose-700" : "text-emerald-700"}>
                  {entry.change > 0 ? "+" : ""}
                  {formatTaka(entry.change)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {t("Due {amount}", { amount: formatTaka(entry.due_after) })}
                </p>
              </div>
            </li>
          ))}
          <li className="flex justify-between py-2.5 text-slate-600">
            <span>{t("Due at the start")}</span>
            <span className="tabular-nums">{formatTaka(supplier.opening_due)}</span>
          </li>
        </ul>
      </section>
    </div>
  );
}
