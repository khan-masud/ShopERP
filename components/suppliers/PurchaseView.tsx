"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { type FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { type Translate } from "@/lib/i18n/translate";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import {
  emptySupplierPayment,
  SupplierPaymentFields,
  toPaymentRequest,
} from "@/components/suppliers/PaymentFields";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { callApi } from "@/lib/api";
import { escapeHtml, printHtml } from "@/lib/html";
import { createIdempotencyKeys } from "@/lib/idempotency-key";
import { PURCHASE_STATUS, type PurchaseDetail, type PurchaseItem } from "@/lib/purchases";
import { formatQuantity, roundQuantity } from "@/lib/quantity";
import { formatDate, formatDateTime, formatTaka, getRuntimeSiteSettings } from "@/lib/utils";

const openQuantity = (item: PurchaseItem) =>
  Math.max(roundQuantity(item.quantity - item.received_quantity), 0);
const keptQuantity = (item: PurchaseItem) =>
  roundQuantity(item.received_quantity - item.returned_quantity);

function orderHtml({ purchase, items }: PurchaseDetail, t: Translate) {
  const shop = getRuntimeSiteSettings();
  const cells = (values: string[], tag: "td" | "th") =>
    values.map((value) => `<${tag}>${escapeHtml(value)}</${tag}>`).join("");

  return `<!doctype html><html><head><meta charset="utf-8" /><title>${escapeHtml(t("Purchase order"))} #${purchase.id}</title>
<style>
  @page { margin: 14mm; }
  body { font-family: "Noto Sans Bengali", "Nirmala UI", "Segoe UI", Roboto, sans-serif; color: #000; font-size: 13px; }
  h1 { font-size: 20px; margin: 0 0 4px; } p { margin: 2px 0; }
  .parties { display: flex; justify-content: space-between; gap: 32px; margin: 24px 0; }
  table { width: 100%; border-collapse: collapse; } th, td { border-bottom: 1px solid #999; padding: 7px 4px; text-align: right; }
  th:first-child, td:first-child { text-align: left; } tfoot td { font-weight: 700; border: 0; }
</style></head><body>
<h1>${escapeHtml(t("Purchase order"))} #${purchase.id}</h1>
<p>${escapeHtml(formatDate(purchase.created_at))}</p>
<div class="parties">
  <div><strong>${escapeHtml(shop.site_name)}</strong><p>${escapeHtml(purchase.branch_name)}</p><p>${escapeHtml(shop.address ?? "")}</p><p>${escapeHtml(shop.phone_number ?? "")}</p></div>
  <div><strong>${escapeHtml(purchase.supplier_name)}</strong><p>${escapeHtml(purchase.supplier_address ?? "")}</p><p>${escapeHtml(purchase.supplier_phone ?? "")}</p></div>
</div>
${purchase.expected_date ? `<p>${escapeHtml(t("Expected on"))}: ${escapeHtml(formatDate(purchase.expected_date))}</p>` : ""}
<table><thead><tr>${cells([t("Product"), t("Quantity"), t("Cost"), t("Total")], "th")}</tr></thead><tbody>
${items
  .map(
    (item) =>
      `<tr>${cells([item.product_name, formatQuantity(item.quantity, item.unit), formatTaka(item.unit_cost), formatTaka(item.quantity * Number(item.unit_cost))], "td")}</tr>`,
  )
  .join("")}
</tbody><tfoot><tr><td colspan="3">${escapeHtml(t("Total"))}</td><td>${escapeHtml(formatTaka(purchase.order_total))}</td></tr></tfoot></table>
${purchase.note ? `<p style="margin-top:20px">${escapeHtml(purchase.note)}</p>` : ""}
</body></html>`;
}

function MoveGoods({
  detail,
  kind,
  onDone,
}: {
  detail: PurchaseDetail;
  kind: "receive" | "return";
  onDone: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const isReceive = kind === "receive";
  const items = detail.items.filter((item) =>
    isReceive ? openQuantity(item) > 0 : keptQuantity(item) > 0,
  );
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    isReceive ? Object.fromEntries(items.map((item) => [item.id, String(openQuantity(item))])) : {},
  );
  const [costs, setCosts] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((item) => [item.id, item.unit_cost])),
  );
  const [note, setNote] = useState("");
  const [payment, setPayment] = useState(emptySupplierPayment);
  const [requestKeys] = useState(() => createIdempotencyKeys(`purchase-${kind}`));
  const purchaseId = detail.purchase.id;

  const save = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({
        note: note.trim() || null,
        ...(isReceive ? { payment: toPaymentRequest(payment) } : {}),
        items: items
          .filter((item) => Number(quantities[item.id]) > 0)
          .map((item) => ({
            product_id: item.product_id,
            quantity: Number(quantities[item.id]),
            ...(isReceive ? { unit_cost: Number(costs[item.id]) } : {}),
          })),
      });
      return callApi(`/api/purchases/${purchaseId}/${kind}`, {
        method: "POST",
        body,
        idempotencyKey: requestKeys.keyFor(`${purchaseId} ${body}`),
      });
    },
    onSuccess: () => {
      requestKeys.clear();
      for (const queryKey of [["purchases"], ["suppliers"], ["shifts"], ["products"]]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      toast.success(t(isReceive ? "Goods added to stock" : "Goods taken out of stock"));
      onDone();
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-slate-200 p-4">
      <h3 className="text-sm font-semibold text-slate-900">
        {isReceive ? t("What came in") : t("What goes back")}
      </h3>
      {items.map((item) => (
        <div key={item.id} className="grid grid-cols-2 items-end gap-2">
          <p className="col-span-2 text-xs font-medium text-slate-900">
            {item.product_name}
            <span className="ml-1.5 font-normal text-slate-500">
              {isReceive
                ? t("{quantity} still to come", { quantity: formatQuantity(openQuantity(item), item.unit) })
                : t("up to {quantity}", { quantity: formatQuantity(keptQuantity(item), item.unit) })}
            </span>
          </p>
          <Input
            label={t("Quantity ({unit})", { unit: item.unit })}
            type="number"
            min={0}
            max={isReceive ? undefined : keptQuantity(item)}
            step={item.allow_fraction ? 0.001 : 1}
            value={quantities[item.id] ?? ""}
            onChange={(event) => setQuantities({ ...quantities, [item.id]: event.target.value })}
            placeholder="0"
          />
          {isReceive ? (
            <Input
              label={t("Cost per {unit}", { unit: item.unit })}
              type="number"
              min={0}
              step="0.01"
              required
              value={costs[item.id] ?? ""}
              onChange={(event) => setCosts({ ...costs, [item.id]: event.target.value })}
            />
          ) : null}
        </div>
      ))}
      {isReceive ? (
        <SupplierPaymentFields label={t("Paid now")} value={payment} onChange={setPayment} />
      ) : null}
      <Input
        label={t("Note")}
        maxLength={255}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder={t("Optional")}
      />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" type="button" onClick={onDone}>
          {t("Cancel")}
        </Button>
        <Button size="sm" type="submit" isLoading={save.isPending}>
          {isReceive ? t("Add to stock") : t("Send back")}
        </Button>
      </div>
    </form>
  );
}

export function PurchaseView({ purchaseId }: { purchaseId: number }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { user, can } = useSession();
  const [moving, setMoving] = useState<"receive" | "return" | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: ["purchases", "detail", purchaseId],
    queryFn: () => callApi<PurchaseDetail>(`/api/purchases/${purchaseId}`),
  });

  const finish = useMutation({
    mutationFn: (action: "cancel" | "close") =>
      callApi(`/api/purchases/${purchaseId}`, { method: "PATCH", body: { action } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["purchases"] });
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      toast.success(t("Purchase updated"));
    },
    onError: (failure: Error) => toast.error(t(failure.message)),
  });

  if (isLoading) return <p className="text-xs text-slate-500">{t("Loading...")}</p>;
  if (error) return <p className="text-xs text-rose-700">{t(error.message)}</p>;
  if (!data) return null;

  const { purchase, items, receipts } = data;
  const status = PURCHASE_STATUS[purchase.status];
  const isOpen = purchase.status === "ordered" || purchase.status === "partial";
  const isHere = purchase.branch_id === user.branch_id;
  const canReturn = items.some((item) => keptQuantity(item) > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={status.variant}>{t(status.label)}</Badge>
        <span className="text-xs text-slate-500">
          {[
            formatDateTime(purchase.created_at),
            purchase.branch_name,
            purchase.created_by_name,
            purchase.reference,
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      </div>
      {purchase.expected_date && isOpen ? (
        <p className="text-xs text-slate-600">
          {t("Expected on")}: {formatDate(purchase.expected_date)}
        </p>
      ) : null}
      {purchase.note ? <p className="text-xs text-slate-600">{purchase.note}</p> : null}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-slate-500">
            <tr>
              <th className="py-2 font-medium">{t("Product")}</th>
              <th className="py-2 text-right font-medium">{t("Ordered")}</th>
              <th className="py-2 text-right font-medium">{t("Received")}</th>
              <th className="py-2 text-right font-medium">{t("Cost")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums text-slate-700">
            {items.map((item) => (
              <tr key={item.id}>
                <td className="py-2.5 font-medium text-slate-900">{item.product_name}</td>
                <td className="py-2.5 text-right">{formatQuantity(item.quantity, item.unit)}</td>
                <td className="py-2.5 text-right">
                  {formatQuantity(item.received_quantity)}
                  {item.returned_quantity > 0 ? (
                    <span className="block text-[11px] text-slate-500">
                      {t("{quantity} returned", { quantity: formatQuantity(item.returned_quantity) })}
                    </span>
                  ) : null}
                </td>
                <td className="py-2.5 text-right">{formatTaka(item.unit_cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="flex justify-between border-t border-slate-200 pt-2.5 text-sm font-semibold text-slate-900">
          <span>{t("Order total")}</span>
          <span className="tabular-nums">{formatTaka(purchase.order_total)}</span>
        </p>
      </div>

      {moving ? (
        <MoveGoods key={moving} detail={data} kind={moving} onDone={() => setMoving(null)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {isHere && isOpen && can("suppliers", "edit") ? (
            <Button size="sm" onClick={() => setMoving("receive")}>
              {t("Receive goods")}
            </Button>
          ) : null}
          {isHere && canReturn && can("suppliers", "edit") ? (
            <Button size="sm" variant="secondary" onClick={() => setMoving("return")}>
              {t("Return goods")}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              if (!printHtml(orderHtml(data, t))) toast.error(t("This browser cannot print"));
            }}
          >
            <Printer size={14} />
            {t("Print order")}
          </Button>
          {isHere && purchase.status === "partial" && can("suppliers", "edit") ? (
            <Button
              size="sm"
              variant="ghost"
              isLoading={finish.isPending}
              onClick={() => {
                if (window.confirm(t("Close this order without the rest of the goods?"))) finish.mutate("close");
              }}
            >
              {t("The rest will not come")}
            </Button>
          ) : null}
          {isHere && purchase.status === "ordered" && can("suppliers", "delete") ? (
            <Button
              size="sm"
              variant="ghost"
              isLoading={finish.isPending}
              onClick={() => {
                if (window.confirm(t("Cancel this order?"))) finish.mutate("cancel");
              }}
            >
              {t("Cancel order")}
            </Button>
          ) : null}
        </div>
      )}
      {!isHere && (isOpen || canReturn) ? (
        <p className="text-xs text-slate-500">
          {t("Switch to {branch} to receive or return these goods.", { branch: purchase.branch_name })}
        </p>
      ) : null}

      {receipts.length > 0 ? (
        <section>
          <h3 className="mb-2 text-xs font-semibold text-slate-900">{t("Goods in and out")}</h3>
          <ul className="divide-y divide-slate-100 text-xs text-slate-600">
            {receipts.map((receipt) => (
              <li key={receipt.id} className="flex justify-between gap-4 py-2.5">
                <div>
                  <p className="font-medium text-slate-900">
                    {receipt.kind === "receive" ? t("Goods received") : t("Goods returned")}
                  </p>
                  <p className="mt-0.5">
                    {receipt.items
                      .map((item) => `${item.product_name} × ${formatQuantity(item.quantity)}`)
                      .join(", ")}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {[formatDateTime(receipt.created_at), receipt.created_by_name, receipt.note]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                </div>
                <span className="shrink-0 tabular-nums text-slate-900">
                  {receipt.kind === "return" ? "-" : ""}
                  {formatTaka(receipt.total)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
