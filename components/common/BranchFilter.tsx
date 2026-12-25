"use client";

import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { useBranches } from "@/lib/use-branches";

/** An admin can look at one branch or at the whole shop. Staff always see their own branch. */
export function BranchFilter({
  value,
  onChange,
  className = "h-9 rounded-lg border border-slate-300/90 bg-white px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none",
}: {
  value: string;
  onChange: (branchId: string) => void;
  className?: string;
}) {
  const t = useT();
  const { isAdmin } = useSession();
  const { branches } = useBranches();
  if (!isAdmin || branches.length < 2) return null;

  return (
    <select
      aria-label={t("Branch")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={className}
    >
      <option value="all">{t("All branches")}</option>
      {branches.map((branch) => (
        <option key={branch.id} value={branch.id}>
          {branch.name}
        </option>
      ))}
    </select>
  );
}
