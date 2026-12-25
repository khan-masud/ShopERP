"use client";

import { useState } from "react";
import { useT } from "@/components/providers/LanguageProvider";
import { OpenShiftDialog } from "@/components/shifts/ShiftDialogs";
import { Button } from "@/components/ui/Button";
import { useCurrentShift } from "@/lib/shifts";

/** Asks for a shift before the first sale, when the shop wants one. */
export function ShiftNotice() {
  const t = useT();
  const { data } = useCurrentShift();
  const [isOpening, setIsOpening] = useState(false);
  if (!data?.is_required || data.current) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5">
      <p className="text-xs font-medium text-slate-800">{t("Open your shift before you take or give money")}</p>
      <Button size="sm" onClick={() => setIsOpening(true)}>
        {t("Open shift")}
      </Button>
      {isOpening ? <OpenShiftDialog onClose={() => setIsOpening(false)} /> : null}
    </div>
  );
}
