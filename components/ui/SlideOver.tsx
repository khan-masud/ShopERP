"use client";

import { useT } from "@/components/providers/LanguageProvider";
import { useId, useRef, type ReactNode } from "react";
import { clsx } from "clsx";
import { X } from "lucide-react";
import { useDialog } from "@/components/ui/useDialog";

export type SlideOverProps = {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  width?: "md" | "lg" | "xl" | "2xl";
  className?: string;
};

const widthStyles = {
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-xl",
  "2xl": "max-w-2xl",
};

export function SlideOver({
  isOpen,
  onClose,
  title,
  description,
  children,
  width = "lg",
  className,
}: SlideOverProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const t = useT();
  const titleId = useId();
  useDialog(dialogRef, isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end overflow-hidden">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/30 backdrop-blur-xs transition-opacity duration-300"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over Panel */}
      <div
        className={clsx(
          "relative flex h-full outline-none w-full flex-col border-l border-slate-200 bg-white shadow-2xl z-10 transition-transform duration-300 ease-out",
          widthStyles[width],
          className,
        )}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
      >
        {title ? (
          <div className="flex items-start justify-between border-b border-slate-100 p-5">
            <div>
              <h3 id={titleId} className="text-base font-semibold tracking-tight text-slate-900">{title}</h3>
              {description ? (
                <p className="mt-0.5 text-xs text-slate-500">{description}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
              aria-label={t("Close")}
            >
              <X size={18} />
            </button>
          </div>
        ) : null}

        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}
