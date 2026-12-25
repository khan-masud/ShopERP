"use client";

import { useMutation } from "@tanstack/react-query";
import { Building2 } from "lucide-react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { callApi } from "@/lib/api";
import { useBranches } from "@/lib/use-branches";

/** Shows where someone works. An admin can go to another branch. */
export function BranchSwitch() {
  const t = useT();
  const { user, isAdmin } = useSession();
  const { branches } = useBranches();
  const change = useMutation({
    mutationFn: (branchId: string) =>
      callApi("/api/branches/current", { method: "PUT", body: { branch_id: branchId } }),
    // Every page shows numbers of the branch, so all of them have to load again.
    onSuccess: () => window.location.reload(),
    onError: (error: Error) => toast.error(t(error.message)),
  });

  if (branches.length < 2) return null;

  return (
    <label className="flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white px-2 text-slate-500">
      <Building2 size={14} className="shrink-0" />
      {isAdmin ? (
        <select
          aria-label={t("Branch you work in")}
          value={user.branch_id}
          disabled={change.isPending}
          onChange={(event) => change.mutate(event.target.value)}
          className="h-8 max-w-20 truncate bg-transparent text-xs font-medium text-slate-800 focus:outline-none sm:max-w-40"
        >
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </select>
      ) : (
        <span className="flex h-8 max-w-24 items-center truncate text-xs font-medium text-slate-800 sm:max-w-40">
          {user.branch_name}
        </span>
      )}
    </label>
  );
}
