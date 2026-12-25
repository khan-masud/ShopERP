"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { type PickedProduct, ProductPicker } from "@/components/common/ProductPicker";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import {
  emptySupplierPayment,
  SupplierPaymentFields,
  toPaymentRequest,
} from "@/components/suppliers/PaymentFields";
import { SupplierDialog } from "@/components/suppliers/SupplierDialog";
import { Button } from "@/components/ui/Button";
import { CheckField, SelectField, TextAreaField } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { SlideOver } from "@/components/ui/SlideOver";
import { callApi } from "@/lib/api";
import { createIdempotencyKeys } from "@/lib/idempotency-key";
import { roundMoney } from "@/lib/money";
import type { Supplier } from "@/lib/purchases";
import { formatTaka } from "@/lib/utils";

type Line = { product: PickedProduct; quantity: string; cost: string };

const lineTotal = (line: Line) =>
  roundMoney((Number(line.quantity) || 0) * (Number(line.cost) || 0));

export function NewPurchase({ onClose, onSaved }: { onClose: () => void; onSaved: (id: number) => void }) {
  const t = useT();
  const { user, can } = useSession();
  const queryClient = useQueryClient();
  const canReceive = can("suppliers", "edit");
  const [supplierId, setSupplierId] = useState("");
  const [isAddingSupplier, setIsAddingSupplier] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [isReceived, setIsReceived] = useState(canReceive);
  const [reference, setReference] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [note, setNote] = useState("");
  const [payment, setPayment] = useState(emptySupplierPayment);
  const [requestKeys] = useState(() => createIdempotencyKeys("purchase"));

  const { data } = useQuery({
    queryKey: ["suppliers", "choices"],
    queryFn: () => callApi<{ suppliers: Supplier[] }>("/api/suppliers?pageSize=500"),
  });
  const suppliers = [...(data?.suppliers ?? [])].sort((left, right) => left.name.localeCompare(right.name));
  const total = roundMoney(lines.reduce((sum, line) => sum + lineTotal(line), 0));

  const save = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({
        supplier_id: supplierId,
        reference: reference.trim() || null,
        expected_date: isReceived ? null : expectedDate || null,
        note: note.trim() || null,
        receive_now: isReceived,
        payment: canReceive ? toPaymentRequest(payment) : null,
        items: lines.map((line) => ({
          product_id: line.product.id,
          quantity: Number(line.quantity),
          unit_cost: Number(line.cost),
        })),
      });
      return callApi<{ purchase_id: number }>("/api/purchases", {
        method: "POST",
        body,
        idempotencyKey: requestKeys.keyFor(body),
      });
    },
    onSuccess: ({ purchase_id: id }) => {
      requestKeys.clear();
      for (const queryKey of [["purchases"], ["suppliers"], ["shifts"], ["products"]]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      toast.success(t("Purchase #{id} saved", { id }));
      onSaved(id);
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function addLine(product: PickedProduct) {
    if (lines.some((line) => line.product.id === product.id)) {
      toast(t("{name} is already in the list", { name: product.name }));
      return;
    }
    setLines([...lines, { product, quantity: "1", cost: product.buy_price ?? "" }]);
  }

  function changeLine(id: string, changes: Partial<Line>) {
    setLines(lines.map((line) => (line.product.id === id ? { ...line, ...changes } : line)));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (lines.length === 0) {
      toast.error(t("Add at least one product"));
      return;
    }
    save.mutate();
  }

  return (
    <>
      <SlideOver
        isOpen
        onClose={onClose}
        title={t("New purchase")}
        description={t("The goods go to {branch}.", { branch: user.branch_name })}
        width="2xl"
      >
        <form onSubmit={submit} className="space-y-5">
          <div className="flex items-end gap-2">
            <SelectField
              label={t("Supplier")}
              required
              value={supplierId}
              onChange={(event) => setSupplierId(event.target.value)}
            >
              <option value="">{t("Choose a supplier")}</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </SelectField>
            <Button variant="secondary" type="button" onClick={() => setIsAddingSupplier(true)}>
              <Plus size={14} />
              {t("New")}
            </Button>
          </div>

          <ProductPicker label={t("Add products")} onPick={addLine} />

          {lines.length > 0 ? (
            <div className="space-y-2">
              {lines.map((line) => (
                <div key={line.product.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900">{line.product.name}</p>
                    <button
                      type="button"
                      onClick={() => setLines(lines.filter((item) => item !== line))}
                      aria-label={t("Remove {name}", { name: line.product.name })}
                      className="p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-3 items-end gap-2">
                    <Input
                      label={t("Quantity ({unit})", { unit: line.product.unit })}
                      type="number"
                      required
                      min={line.product.allow_fraction ? 0.001 : 1}
                      step={line.product.allow_fraction ? 0.001 : 1}
                      value={line.quantity}
                      onChange={(event) => changeLine(line.product.id, { quantity: event.target.value })}
                    />
                    <Input
                      label={t("Cost per {unit}", { unit: line.product.unit })}
                      type="number"
                      required
                      min={0}
                      step="0.01"
                      value={line.cost}
                      onChange={(event) => changeLine(line.product.id, { cost: event.target.value })}
                    />
                    <p className="pb-2.5 text-right text-sm font-semibold tabular-nums text-slate-900">
                      {formatTaka(lineTotal(line))}
                    </p>
                  </div>
                </div>
              ))}
              <div className="flex justify-between px-3 text-sm font-semibold text-slate-900">
                <span>{t("Total")}</span>
                <span className="tabular-nums">{formatTaka(total)}</span>
              </div>
            </div>
          ) : null}

          {canReceive ? (
            <CheckField
              label={t("The goods are here now")}
              hint={t("They go into stock right away. Leave it off for an order that comes later.")}
              checked={isReceived}
              onChange={setIsReceived}
            />
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label={t("Bill number of the supplier")}
              maxLength={100}
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder={t("Optional")}
            />
            {isReceived ? null : (
              <Input
                label={t("Expected on")}
                type="date"
                value={expectedDate}
                onChange={(event) => setExpectedDate(event.target.value)}
              />
            )}
          </div>

          {canReceive ? (
            <SupplierPaymentFields label={t("Paid now")} value={payment} onChange={setPayment} />
          ) : null}
          <TextAreaField label={t("Note")} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />

          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" type="button" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button size="sm" type="submit" isLoading={save.isPending}>
              {isReceived ? t("Save and add to stock") : t("Save order")}
            </Button>
          </div>
        </form>
      </SlideOver>
      {isAddingSupplier ? (
        <SupplierDialog
          supplier={null}
          onClose={() => setIsAddingSupplier(false)}
          onSaved={async ({ id }) => {
            await queryClient.refetchQueries({ queryKey: ["suppliers", "choices"] });
            setSupplierId(id);
          }}
        />
      ) : null}
    </>
  );
}
