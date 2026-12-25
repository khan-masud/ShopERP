"use client";

import { PaymentMethodSelect } from "@/components/common/PaymentMethodSelect";
import { useT } from "@/components/providers/LanguageProvider";
import { CheckField } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import type { PaymentMethod } from "@/lib/payment-methods";
import { useCurrentShift } from "@/lib/shifts";

export type SupplierPaymentDraft = {
  amount: string;
  method: PaymentMethod;
  reference: string;
  fromDrawer: boolean;
};

export const emptySupplierPayment: SupplierPaymentDraft = {
  amount: "",
  method: "cash",
  reference: "",
  fromDrawer: false,
};

/** Null when nothing is paid. */
export function toPaymentRequest(draft: SupplierPaymentDraft) {
  const amount = Number(draft.amount);
  if (!draft.amount.trim() || amount === 0) return null;

  return {
    amount,
    method: draft.method,
    reference: draft.reference.trim() || null,
    from_drawer: draft.method === "cash" && draft.fromDrawer,
  };
}

export function SupplierPaymentFields({
  label,
  value,
  onChange,
  isRequired = false,
}: {
  label: string;
  value: SupplierPaymentDraft;
  onChange: (draft: SupplierPaymentDraft) => void;
  isRequired?: boolean;
}) {
  const t = useT();
  const { data } = useCurrentShift();
  const change = (changes: Partial<SupplierPaymentDraft>) => onChange({ ...value, ...changes });

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-2">
        <Input
          label={label}
          type="number"
          min={isRequired ? 0.01 : 0}
          step="0.01"
          required={isRequired}
          value={value.amount}
          onChange={(event) => change({ amount: event.target.value })}
          placeholder="0.00"
        />
        <PaymentMethodSelect value={value.method} onChange={(method) => change({ method })} />
      </div>
      {value.method === "cash" ? (
        data?.current ? (
          <CheckField
            label={t("From the cash drawer")}
            hint={t("The amount is then counted when you close your shift.")}
            checked={value.fromDrawer}
            onChange={(fromDrawer) => change({ fromDrawer })}
          />
        ) : null
      ) : (
        <Input
          label={t("Transaction number")}
          maxLength={100}
          value={value.reference}
          onChange={(event) => change({ reference: event.target.value })}
          placeholder={t("Optional")}
        />
      )}
    </div>
  );
}
