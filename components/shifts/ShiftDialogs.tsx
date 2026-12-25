"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { useOfflineSales } from "@/components/offline/OfflineStatus";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { ShiftCashTable } from "@/components/shifts/ShiftCashTable";
import { Button } from "@/components/ui/Button";
import { CheckField, SelectField } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { callApi } from "@/lib/api";
import { EXPENSE_CATEGORIES } from "@/lib/expense-categories";
import { createIdempotencyKeys } from "@/lib/idempotency-key";
import { roundMoney } from "@/lib/money";
import type { ShiftDetail } from "@/lib/shifts";
import { formatTaka } from "@/lib/utils";

type DialogProps = { onClose: () => void };

function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["shifts"] });
    void queryClient.invalidateQueries({ queryKey: ["expenses-module"] });
  };
}

export function OpenShiftDialog({ onClose }: DialogProps) {
  const t = useT();
  const refresh = useRefresh();
  const { user } = useSession();
  const [cash, setCash] = useState("");
  const open = useMutation({
    mutationFn: () =>
      callApi("/api/shifts", { method: "POST", body: { opening_cash: Number(cash) || 0 } }),
    onSuccess: () => {
      refresh();
      toast.success(t("Shift opened"));
      onClose();
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    open.mutate();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t("Open shift")}
      description={t("Count the cash in the drawer of {branch} before the first sale.", { branch: user.branch_name })}
      maxWidth="sm"
    >
      <form onSubmit={submit} className="space-y-4 p-5">
        <Input
          label={t("Cash in the drawer now")}
          type="number"
          min={0}
          step="0.01"
          autoFocus
          value={cash}
          onChange={(event) => setCash(event.target.value)}
          placeholder="0.00"
        />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} type="button">
            {t("Cancel")}
          </Button>
          <Button size="sm" type="submit" isLoading={open.isPending}>
            {t("Open shift")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function CashMoveDialog({ shiftId, onClose }: DialogProps & { shiftId: number }) {
  const t = useT();
  const refresh = useRefresh();
  const { can } = useSession();
  const [direction, setDirection] = useState<"in" | "out">("out");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [isExpense, setIsExpense] = useState(false);
  const [category, setCategory] = useState<string>("Other");
  const [requestKeys] = useState(() => createIdempotencyKeys("shift-cash"));

  const move = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({
        direction,
        amount: Number(amount),
        reason: reason.trim(),
        expense_category: direction === "out" && isExpense ? category : null,
      });
      return callApi(`/api/shifts/${shiftId}/cash`, {
        method: "POST",
        body,
        idempotencyKey: requestKeys.keyFor(body),
      });
    },
    onSuccess: () => {
      requestKeys.clear();
      refresh();
      toast.success(t(direction === "in" ? "Cash put in the drawer" : "Cash taken from the drawer"));
      onClose();
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    move.mutate();
  }

  return (
    <Modal isOpen onClose={onClose} title={t("Cash in or out")} maxWidth="sm">
      <form onSubmit={submit} className="space-y-4 p-5">
        <SelectField
          label={t("What happened")}
          value={direction}
          onChange={(event) => setDirection(event.target.value as "in" | "out")}
        >
          <option value="out">{t("Cash taken from the drawer")}</option>
          <option value="in">{t("Cash put in the drawer")}</option>
        </SelectField>
        <Input
          label={t("Amount")}
          type="number"
          min={0.01}
          step="0.01"
          required
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0.00"
        />
        <Input
          label={t("What is it for")}
          required
          minLength={2}
          maxLength={191}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        {direction === "out" && can("expenses", "add") ? (
          <CheckField
            label={t("Save it as an expense too")}
            hint={t("Leave this off for money that goes to the bank or to the owner.")}
            checked={isExpense}
            onChange={setIsExpense}
          />
        ) : null}
        {direction === "out" && isExpense ? (
          <SelectField
            label={t("Expense category")}
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            {EXPENSE_CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {t(item)}
              </option>
            ))}
          </SelectField>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} type="button">
            {t("Cancel")}
          </Button>
          <Button size="sm" type="submit" isLoading={move.isPending}>
            {t("Save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function CloseShiftDialog({ detail, onClose }: DialogProps & { detail: ShiftDetail }) {
  const t = useT();
  const refresh = useRefresh();
  const { user } = useSession();
  const { sales } = useOfflineSales();
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const { shift, cash } = detail;
  const waiting = sales.filter((sale) => sale.user_id === shift.user_id).length;
  const difference = counted === "" ? null : roundMoney(Number(counted) - cash.expected_cash);

  const close = useMutation({
    mutationFn: () =>
      callApi(`/api/shifts/${shift.id}/close`, {
        method: "POST",
        body: { counted_cash: Number(counted), note: note.trim() || null },
      }),
    onSuccess: () => {
      refresh();
      toast.success(t("Shift closed"));
      onClose();
    },
    onError: (error: Error) => {
      refresh();
      toast.error(t(error.message));
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    close.mutate();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={shift.user_id === user.id ? t("Close shift") : t("Close the shift of {name}", { name: shift.user_name })}
      description={t("Count the cash in the drawer and compare it with what should be there.")}
      maxWidth="md"
    >
      <form onSubmit={submit} className="space-y-4 p-5">
        <ShiftCashTable cash={cash} />
        {waiting > 0 ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {t("{count} sales on this device are not on the server yet, so their cash is not counted here. Send them first.", {
              count: waiting,
            })}
          </p>
        ) : null}
        <Input
          label={t("Cash you counted")}
          type="number"
          min={0}
          step="0.01"
          required
          autoFocus
          value={counted}
          onChange={(event) => setCounted(event.target.value)}
          placeholder="0.00"
        />
        {difference !== null ? (
          <p
            role="status"
            className={`text-sm font-semibold ${difference < 0 ? "text-rose-700" : difference > 0 ? "text-amber-700" : "text-emerald-700"}`}
          >
            {difference === 0
              ? t("The drawer is right")
              : difference < 0
                ? t("{amount} is missing", { amount: formatTaka(-difference) })
                : t("{amount} too much", { amount: formatTaka(difference) })}
          </p>
        ) : null}
        <Input
          label={t("Note")}
          maxLength={255}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder={t("Optional")}
        />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} type="button">
            {t("Cancel")}
          </Button>
          <Button size="sm" type="submit" isLoading={close.isPending}>
            {t("Close shift")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
