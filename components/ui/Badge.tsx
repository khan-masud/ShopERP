import { clsx } from "clsx";
import type { HTMLAttributes, ReactNode } from "react";

type BadgeVariant =
  | "default"
  | "slate"
  | "success"
  | "emerald"
  | "warning"
  | "amber"
  | "danger"
  | "rose"
  | "info"
  | "blue"
  | "purple"
  | "outline";

type BadgeSize = "sm" | "md";

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  variant?: BadgeVariant;
  size?: BadgeSize;
  dot?: boolean;
  icon?: ReactNode;
};

const variantStyles: Record<BadgeVariant, string> = {
  default: "bg-slate-100 text-slate-700 border-slate-200",
  slate: "bg-slate-100 text-slate-700 border-slate-200",
  success: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  warning: "bg-amber-50 text-amber-700 border-amber-200/80",
  amber: "bg-amber-50 text-amber-700 border-amber-200/80",
  danger: "bg-rose-50 text-rose-700 border-rose-200/80",
  rose: "bg-rose-50 text-rose-700 border-rose-200/80",
  info: "bg-blue-50 text-blue-700 border-blue-200/80",
  blue: "bg-blue-50 text-blue-700 border-blue-200/80",
  purple: "bg-purple-50 text-purple-700 border-purple-200/80",
  outline: "bg-transparent text-slate-700 border-slate-300",
};

const dotColors: Record<BadgeVariant, string> = {
  default: "bg-slate-500",
  slate: "bg-slate-500",
  success: "bg-emerald-500",
  emerald: "bg-emerald-500",
  warning: "bg-amber-500",
  amber: "bg-amber-500",
  danger: "bg-rose-500",
  rose: "bg-rose-500",
  info: "bg-blue-500",
  blue: "bg-blue-500",
  purple: "bg-purple-500",
  outline: "bg-slate-400",
};

export function Badge({
  className,
  variant = "default",
  size = "sm",
  dot = false,
  icon,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={clsx(
        "inline-flex items-center font-medium border rounded-md select-none transition-colors",
        size === "sm" ? "px-2 py-0.5 text-[11px] gap-1.5" : "px-2.5 py-1 text-xs gap-2",
        variantStyles[variant],
        className,
      )}
      {...props}
    >
      {dot ? (
        <span className={clsx("h-1.5 w-1.5 rounded-full shrink-0", dotColors[variant])} />
      ) : null}
      {icon ? <span className="shrink-0">{icon}</span> : null}
      {children}
    </span>
  );
}

