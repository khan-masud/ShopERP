"use client";

import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";

export function ChangePassword({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const t = useT();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeated, setRepeated] = useState("");
  const mismatch = repeated.length > 0 && next !== repeated;

  function close() {
    setCurrent("");
    setNext("");
    setRepeated("");
    onClose();
  }

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: current, new_password: next }),
      });
      const payload = (await res.json()) as { success: boolean; message?: string };
      if (!res.ok || !payload.success) {
        throw new Error(payload.message ?? "Failed to change the password");
      }
    },
    onSuccess: () => {
      toast.success(t("Password changed. Other devices were signed out"));
      close();
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate();
  }

  return (
    <Modal isOpen={isOpen} onClose={close} title={t("Change password")} maxWidth="sm">
      <form onSubmit={submit} className="space-y-4 p-5">
        <Input
          label={t("Current password")}
          type="password"
          autoComplete="current-password"
          required
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
        />
        <Input
          label={t("New password")}
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={100}
          hint={t("At least 8 characters")}
          value={next}
          onChange={(event) => setNext(event.target.value)}
        />
        <Input
          label={t("Repeat new password")}
          type="password"
          autoComplete="new-password"
          required
          error={mismatch ? "The two passwords are different" : undefined}
          value={repeated}
          onChange={(event) => setRepeated(event.target.value)}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={close}>
            {t("Cancel")}
          </Button>
          <Button
            type="submit"
            size="sm"
            isLoading={mutation.isPending}
            disabled={mutation.isPending || !current || next.length < 8 || next !== repeated}
          >
            {t("Change password")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
