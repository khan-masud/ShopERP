"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CheckField } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { callApi } from "@/lib/api";
import type { Branch } from "@/lib/use-branches";

function BranchDialog({ branch, onClose }: { branch: Branch | null; onClose: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [name, setName] = useState(branch?.name ?? "");
  const [phone, setPhone] = useState(branch?.phone ?? "");
  const [address, setAddress] = useState(branch?.address ?? "");
  const [isActive, setIsActive] = useState(branch ? branch.is_active === 1 : true);

  const save = useMutation({
    mutationFn: () =>
      callApi(branch ? `/api/branches/${branch.id}` : "/api/branches", {
        method: branch ? "PUT" : "POST",
        body: { name, phone, address, ...(branch ? { is_active: isActive } : {}) },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["branches"] });
      toast.success(t("Branch saved"));
      onClose();
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Modal isOpen onClose={onClose} title={branch ? t("Edit branch") : t("Add branch")} maxWidth="sm">
      <form onSubmit={submit} className="space-y-4 p-5">
        <Input
          label={t("Name")}
          required
          minLength={2}
          maxLength={120}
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
        {branch && branch.is_default !== 1 ? (
          <CheckField
            label={t("This branch is open")}
            hint={t("A closed branch keeps its history. Move its stock and people first.")}
            checked={isActive}
            onChange={setIsActive}
          />
        ) : null}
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

export default function BranchesPage() {
  const t = useT();
  const [editing, setEditing] = useState<Branch | "new" | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: ["branches", "all"],
    queryFn: () => callApi<{ branches: Branch[] }>("/api/branches?includeInactive=1"),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-sm text-slate-600">
          {t("Every branch has its own stock, sales, cash and people. Products, prices, customers and suppliers are shared.")}
        </p>
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus size={14} />
          {t("Add branch")}
        </Button>
      </div>

      <Card className="divide-y divide-slate-100">
        {isLoading ? <p className="p-6 text-center text-xs text-slate-500">{t("Loading...")}</p> : null}
        {error ? <p className="p-6 text-center text-xs text-rose-700">{t(error.message)}</p> : null}
        {data?.branches.map((branch) => (
          <div key={branch.id} className="flex items-center justify-between gap-4 p-4">
            <div>
              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                {branch.name}
                {branch.is_default === 1 ? <Badge variant="info">{t("Main branch")}</Badge> : null}
                {branch.is_active !== 1 ? <Badge>{t("Closed")}</Badge> : null}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {[branch.address, branch.phone].filter(Boolean).join(", ")}
              </p>
            </div>
            <Button size="xs" variant="secondary" onClick={() => setEditing(branch)}>
              <Pencil size={13} />
              {t("Edit")}
            </Button>
          </div>
        ))}
      </Card>

      {data?.branches.length === 1 ? (
        <p className="text-xs text-slate-500">
          {t("After you add a second branch, you can switch between them at the top of the page and send stock from the Inventory page.")}
        </p>
      ) : null}
      {editing ? (
        <BranchDialog branch={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  );
}
