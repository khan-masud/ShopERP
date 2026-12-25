"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { Pager, type Pagination } from "@/components/common/Pager";
import { type PickedProduct, ProductPicker } from "@/components/common/ProductPicker";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SelectField } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { callApi } from "@/lib/api";
import { createIdempotencyKeys } from "@/lib/idempotency-key";
import { formatQuantity } from "@/lib/quantity";
import { useBranches } from "@/lib/use-branches";
import { formatDateTime } from "@/lib/utils";

type Line = { product: PickedProduct; quantity: string };
type Transfer = {
  id: number;
  from_branch: string;
  to_branch: string;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
  items: Array<{ product_name: string; unit: string; quantity: number }>;
};

export function TransferDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { user } = useSession();
  const { branches } = useBranches();
  const others = branches.filter((branch) => branch.id !== user.branch_id);
  const [target, setTarget] = useState(others.length === 1 ? others[0].id : "");
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [requestKeys] = useState(() => createIdempotencyKeys("transfer"));

  const send = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({
        to_branch_id: target,
        note: note.trim() || null,
        items: lines.map((line) => ({ product_id: line.product.id, quantity: Number(line.quantity) })),
      });
      return callApi("/api/stock/transfers", {
        method: "POST",
        body,
        idempotencyKey: requestKeys.keyFor(body),
      });
    },
    onSuccess: () => {
      requestKeys.clear();
      void queryClient.invalidateQueries({ queryKey: ["stock-module"] });
      void queryClient.invalidateQueries({ queryKey: ["transfers"] });
      void queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success(t("Goods sent"));
      onClose();
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function addLine(product: PickedProduct) {
    if (product.stock <= 0) {
      toast.error(t("{name} is out of stock", { name: product.name }));
    } else if (!lines.some((line) => line.product.id === product.id)) {
      setLines([...lines, { product, quantity: "1" }]);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (lines.length === 0) {
      toast.error(t("Add at least one product"));
      return;
    }
    send.mutate();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t("Send goods to another branch")}
      description={t("They leave the stock of {branch} and are in the other branch at once.", { branch: user.branch_name })}
      maxWidth="lg"
    >
      <form onSubmit={submit} className="space-y-4 p-5">
        <SelectField label={t("Send to")} required value={target} onChange={(event) => setTarget(event.target.value)}>
          <option value="">{t("Choose a branch")}</option>
          {others.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </SelectField>
        <ProductPicker label={t("Add products")} onPick={addLine} />
        {lines.map((line) => (
          <div key={line.product.id} className="flex items-end gap-3">
            <div className="min-w-0 flex-1 pb-2 text-xs">
              <p className="truncate font-semibold text-slate-900">{line.product.name}</p>
              <p className="text-slate-500">
                {t("{quantity} here", { quantity: formatQuantity(line.product.stock, line.product.unit) })}
              </p>
            </div>
            <div className="w-32">
              <Input
                label={t("Quantity ({unit})", { unit: line.product.unit })}
                type="number"
                required
                min={line.product.allow_fraction ? 0.001 : 1}
                max={line.product.stock}
                step={line.product.allow_fraction ? 0.001 : 1}
                value={line.quantity}
                onChange={(event) =>
                  setLines(lines.map((item) => (item === line ? { ...line, quantity: event.target.value } : item)))
                }
              />
            </div>
            <button
              type="button"
              onClick={() => setLines(lines.filter((item) => item !== line))}
              aria-label={t("Remove {name}", { name: line.product.name })}
              className="p-2.5 text-slate-400 hover:text-rose-600"
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        <Input
          label={t("Note")}
          maxLength={255}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder={t("Optional")}
        />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" type="button" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button size="sm" type="submit" isLoading={send.isPending}>
            {t("Send goods")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function TransferList() {
  const t = useT();
  const [page, setPage] = useState(1);
  const { data } = useQuery({
    queryKey: ["transfers", page],
    queryFn: () =>
      callApi<{ transfers: Transfer[]; pagination: Pagination }>(`/api/stock/transfers?page=${page}`),
  });

  return (
    <Card className="overflow-hidden">
      <h3 className="border-b border-slate-100 p-4 text-sm font-semibold text-slate-900">
        {t("Goods sent between branches")}
      </h3>
      <ul className="divide-y divide-slate-100 text-xs text-slate-600">
        {data?.transfers.map((transfer) => (
          <li key={transfer.id} className="flex flex-wrap justify-between gap-2 px-4 py-3">
            <div>
              <p className="font-semibold text-slate-900">
                {t("#{id}: {from} to {to}", {
                  id: transfer.id,
                  from: transfer.from_branch,
                  to: transfer.to_branch,
                })}
              </p>
              <p className="mt-0.5">
                {transfer.items
                  .map((item) => `${item.product_name} × ${formatQuantity(item.quantity, item.unit)}`)
                  .join(", ")}
              </p>
              {transfer.note ? <p className="mt-0.5 text-slate-500">{transfer.note}</p> : null}
            </div>
            <p className="text-[11px] tabular-nums text-slate-500">
              {[formatDateTime(transfer.created_at), transfer.created_by_name].filter(Boolean).join(", ")}
            </p>
          </li>
        ))}
        {data?.transfers.length === 0 ? (
          <li className="px-4 py-6 text-center text-slate-500">{t("Nothing was sent yet")}</li>
        ) : null}
      </ul>
      {data && data.pagination.total_pages > 1 ? <Pager pagination={data.pagination} onChange={setPage} /> : null}
    </Card>
  );
}
