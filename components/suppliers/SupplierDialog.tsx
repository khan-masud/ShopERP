"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/Button";
import { TextAreaField } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { callApi } from "@/lib/api";
import type { Supplier } from "@/lib/purchases";

export function SupplierDialog({
  supplier,
  onClose,
  onSaved,
}: {
  supplier: Supplier | null;
  onClose: () => void;
  onSaved?: (supplier: { id: string; name: string }) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [name, setName] = useState(supplier?.name ?? "");
  const [phone, setPhone] = useState(supplier?.phone ?? "");
  const [address, setAddress] = useState(supplier?.address ?? "");
  const [note, setNote] = useState(supplier?.note ?? "");
  const [openingDue, setOpeningDue] = useState("");

  const save = useMutation({
    mutationFn: () =>
      callApi<{ id: string }>(supplier ? `/api/suppliers/${supplier.id}` : "/api/suppliers", {
        method: supplier ? "PUT" : "POST",
        body: { name, phone, address, note, ...(supplier ? {} : { opening_due: Number(openingDue) || 0 }) },
      }),
    onSuccess: ({ id }) => {
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      toast.success(t("Supplier saved"));
      onSaved?.({ id, name: name.trim() });
      onClose();
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Modal isOpen onClose={onClose} title={supplier ? t("Edit supplier") : t("Add supplier")} maxWidth="sm">
      <form onSubmit={submit} className="space-y-4 p-5">
        <Input
          label={t("Name")}
          required
          minLength={2}
          maxLength={191}
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Input label={t("Phone")} maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} />
        <Input
          label={t("Address")}
          maxLength={255}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />
        {supplier ? null : (
          <Input
            label={t("You already owe them")}
            hint={t("What was unpaid before you started with this list. It cannot be changed later.")}
            type="number"
            min={0}
            step="0.01"
            value={openingDue}
            onChange={(event) => setOpeningDue(event.target.value)}
            placeholder="0.00"
          />
        )}
        <TextAreaField label={t("Note")} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" type="button" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button size="sm" type="submit" isLoading={save.isPending}>
            {t("Save")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
