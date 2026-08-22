import { Card } from "@/components/ui/Card";
import { clsx } from "clsx";
import type { ReactNode } from "react";

type StatCardProps = {
  title: string;
  value: string;
  valueClassName?: string;
  accent?: "blue" | "green" | "emerald" | "orange" | "amber" | "red" | "rose" | "purple" | "slate";
  hint?: string;
  helperText?: string;
  icon?: ReactNode;
  trend?: {
    value: string;
    isPositive?: boolean;
    neutral?: boolean;
  };
};

const accentStyles = {
  blue: "bg-blue-50 text-blue-600 border-blue-100",
  green: "bg-emerald-50 text-emerald-600 border-emerald-100",
  emerald: "bg-emerald-50 text-emerald-600 border-emerald-100",
  orange: "bg-amber-50 text-amber-600 border-amber-100",
  amber: "bg-amber-50 text-amber-600 border-amber-100",
  red: "bg-rose-50 text-rose-600 border-rose-100",
  rose: "bg-rose-50 text-rose-600 border-rose-100",
  purple: "bg-purple-50 text-purple-600 border-purple-100",
  slate: "bg-slate-100 text-slate-700 border-slate-200",
};

export function StatCard({
  title,
  value,
  valueClassName,
  accent = "slate",
  hint,
  helperText,
  icon,
  trend,
}: StatCardProps) {
  const displayHint = helperText ?? hint;
  const isLongText = value.length > 10;

  return (
    <Card className="relative overflow-hidden p-4 transition-all hover:border-slate-300">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{title}</p>
        {icon ? (
          <div
            className={clsx(
              "flex h-7 w-7 items-center justify-center rounded-lg border text-sm font-medium",
              accentStyles[accent],
            )}
          >
            {icon}
          </div>
        ) : null}
      </div>

      <div className="mt-2 flex items-baseline justify-between gap-2">
        <p
          className={clsx(
            "tracking-tight text-slate-900 tabular-nums",
            valueClassName ?? (isLongText ? "text-base font-medium" : "text-lg font-medium"),
          )}
        >
          {value}
        </p>
        {trend ? (
          <span
            className={clsx(
              "inline-flex items-center text-xs font-semibold px-2 py-0.5 rounded-full",
              trend.neutral
                ? "bg-slate-100 text-slate-600"
                : trend.isPositive
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200/60"
                  : "bg-rose-50 text-rose-700 border border-rose-200/60",
            )}
          >
            {trend.value}
          </span>
        ) : null}
      </div>

      {displayHint ? <p className="mt-1 text-[11px] text-slate-400 truncate">{displayHint}</p> : null}
    </Card>
  );
}
