"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/Button";

export type Pagination = { page: number; page_size: number; total_count: number; total_pages: number };

export function Pager({
  pagination,
  onChange,
}: {
  pagination: Pagination;
  onChange: (page: number) => void;
}) {
  const t = useT();
  const { page, total_pages: pages, total_count: count } = pagination;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
      <span>{t("Page {page} of {pages}, {count} in total", { page, pages, count })}</span>
      <div className="flex items-center gap-1.5">
        <Button size="xs" variant="secondary" onClick={() => onChange(page - 1)} disabled={page <= 1}>
          <ChevronLeft size={14} />
          {t("Prev")}
        </Button>
        <Button size="xs" variant="secondary" onClick={() => onChange(page + 1)} disabled={page >= pages}>
          {t("Next")}
          <ChevronRight size={14} />
        </Button>
      </div>
    </div>
  );
}
