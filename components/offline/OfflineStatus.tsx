"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CloudOff, CloudUpload, TriangleAlert } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { saveCatalog } from "@/lib/offline/catalog";
import {
  deleteOfflineSale,
  loadOfflineSales,
  type OfflineSale,
  onOfflineChange,
  readOfflineState,
  retryOfflineSale,
  sendOfflineSales,
} from "@/lib/offline/sales";
import { savePosPage } from "@/lib/offline/service-worker";
import { formatDateTime, formatTaka } from "@/lib/utils";

const SEND_EVERY_MS = 30_000;
const CATALOG_EVERY_MS = 10 * 60_000;
const emptyState = { sales: [], isSending: false };

export const useOfflineSales = () =>
  useSyncExternalStore(onOfflineChange, readOfflineState, () => emptyState);

export function useIsOnline() {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener("online", listener);
      window.addEventListener("offline", listener);
      return () => {
        window.removeEventListener("online", listener);
        window.removeEventListener("offline", listener);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

/** Keeps the till ready to work without a connection, and sends what is waiting. */
export function OfflineStatus({ userId }: { userId: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const isPos = usePathname() === "/pos";
  const isOnline = useIsOnline();
  const { sales, isSending } = useOfflineSales();
  const [isOpen, setIsOpen] = useState(false);

  async function send() {
    const sent = await sendOfflineSales(userId);
    if (sent > 0) {
      toast.success(t("{count} offline sales saved", { count: sent }));
      void queryClient.invalidateQueries();
    }
  }

  const sendWaiting = useEffectEvent(() => {
    if (navigator.onLine) void send().catch(() => undefined);
  });

  useEffect(() => {
    // Private browsing can refuse storage. Selling with a connection still works.
    loadOfflineSales().then(sendWaiting, () => undefined);
    window.addEventListener("online", sendWaiting);
    const timer = window.setInterval(() => {
      if (readOfflineState().sales.length > 0) sendWaiting();
    }, SEND_EVERY_MS);

    return () => {
      window.removeEventListener("online", sendWaiting);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!isPos || !isOnline) return;

    const prepare = () => {
      savePosPage().catch(() => undefined);
      saveCatalog().catch(() => undefined);
    };
    prepare();
    const timer = window.setInterval(prepare, CATALOG_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [isPos, isOnline]);

  const problems = sales.filter((sale) => sale.problem).length;
  if (sales.length === 0 && isOnline) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={`flex h-8.5 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${
          problems > 0
            ? "border-rose-200 bg-rose-50 text-rose-700"
            : "border-amber-200 bg-amber-50 text-amber-800"
        }`}
      >
        {problems > 0 ? <TriangleAlert size={14} /> : isOnline ? <CloudUpload size={14} /> : <CloudOff size={14} />}
        <span className={sales.length > 0 ? "hidden sm:inline" : undefined}>
          {isOnline ? t("Waiting sales") : t("Offline")}
        </span>
        {sales.length > 0 ? <span className="tabular-nums">{sales.length}</span> : null}
      </button>

      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={t("Sales waiting on this device")}
        description={t("They are saved on the server as soon as there is a connection. Do not clear the data of this browser before that.")}
        maxWidth="lg"
      >
        <div className="space-y-3 p-5">
          {sales.length === 0 ? (
            <p className="text-sm text-slate-600">
              {t("Nothing is waiting. You can keep selling without a connection.")}
            </p>
          ) : (
            sales.map((sale) => <WaitingSale key={sale.ref} sale={sale} isOwn={sale.user_id === userId} onRetry={send} />)
          )}
          {sales.length > 0 ? (
            <div className="flex justify-end">
              <Button
                size="sm"
                isLoading={isSending}
                disabled={!isOnline}
                onClick={() => void send().catch((error: Error) => toast.error(t(error.message)))}
              >
                {t("Send now")}
              </Button>
            </div>
          ) : null}
        </div>
      </Modal>
    </>
  );
}

function WaitingSale({
  sale,
  isOwn,
  onRetry,
}: {
  sale: OfflineSale;
  isOwn: boolean;
  onRetry: () => Promise<void>;
}) {
  const t = useT();
  const [isDeleting, setIsDeleting] = useState(false);

  return (
    <div className={`rounded-lg border p-3 text-xs ${sale.problem ? "border-rose-200 bg-rose-50/50" : "border-slate-200"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-mono font-semibold text-slate-900">{sale.ref}</p>
          <p className="mt-0.5 text-slate-500">
            {formatDateTime(sale.sold_at)}, {sale.user_name}
          </p>
          <p className="mt-0.5 text-slate-600">
            {sale.receipt.items.map((item) => item.name).join(", ")}
          </p>
        </div>
        <p className="font-semibold tabular-nums text-slate-900">{formatTaka(sale.receipt.total)}</p>
      </div>

      {!isOwn ? (
        <p className="mt-2 text-amber-800">
          {t("{name} has to sign in on this device to send it", { name: sale.user_name })}
        </p>
      ) : null}
      {sale.problem ? (
        <div className="mt-2 space-y-2">
          <p className="font-medium text-rose-700">{t(sale.problem)}</p>
          {isOwn ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="xs"
                variant="secondary"
                onClick={() => void retryOfflineSale(sale.ref).then(onRetry).catch(() => undefined)}
              >
                {t("Try again")}
              </Button>
              {isDeleting ? (
                <Button size="xs" variant="danger" onClick={() => void deleteOfflineSale(sale.ref)}>
                  {t("Yes, delete this sale")}
                </Button>
              ) : (
                <Button size="xs" variant="ghost" onClick={() => setIsDeleting(true)}>
                  {t("Delete")}
                </Button>
              )}
              {isDeleting ? (
                <span className="text-slate-600">{t("Write it down first. It cannot be brought back.")}</span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
