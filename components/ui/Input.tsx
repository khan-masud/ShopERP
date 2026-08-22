import { clsx } from "clsx";
import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  error?: string;
  hint?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
};

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, leftIcon, rightIcon, className, disabled, id, ...props }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

    return (
      <div className="flex w-full flex-col gap-1.5">
        {label ? (
          <label htmlFor={inputId} className="text-xs font-medium text-slate-700 select-none">
            {label}
          </label>
        ) : null}
        <div className="relative flex items-center">
          {leftIcon ? (
            <span className="pointer-events-none absolute left-3 flex items-center text-slate-400">
              {leftIcon}
            </span>
          ) : null}
          <input
            id={inputId}
            ref={ref}
            disabled={disabled}
            className={clsx(
              "h-9.5 w-full rounded-lg border border-slate-300/90 bg-white px-3 text-sm text-slate-900 shadow-2xs transition-all",
              "placeholder:text-slate-400",
              "focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10",
              "disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400",
              leftIcon ? "pl-9" : "",
              rightIcon ? "pr-9" : "",
              error
                ? "border-rose-400 focus:border-rose-600 focus:ring-rose-500/10 text-rose-950"
                : "",
              className,
            )}
            {...props}
          />
          {rightIcon ? (
            <span className="absolute right-3 flex items-center text-slate-400">
              {rightIcon}
            </span>
          ) : null}
        </div>
        {error ? (
          <span className="text-[11px] font-medium text-rose-600">{error}</span>
        ) : hint ? (
          <span className="text-[11px] text-slate-500">{hint}</span>
        ) : null}
      </div>
    );
  },
);

Input.displayName = "Input";

