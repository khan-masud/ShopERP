import { ApiRequestError, callApi } from "@/lib/api";
import { takeFromCatalog } from "@/lib/offline/catalog";
import { deleteRecord, readAll, readRecord, saveRecord } from "@/lib/offline/database";
import type { ReceiptData } from "@/lib/receipt";

/** The request for a sale, as POST /api/sales/checkout takes it. */
export type SaleRequest = {
  client_ref: string;
  customer_phone: string | null;
  customer_name: string | null;
  customer_address: string | null;
  discount_amount: number;
  payments: Array<{ method: string; amount: number; reference: string | null }>;
  expected_total: number;
  note: string | null;
  items: Array<{ product_id: string; quantity: number; unit_price: number }>;
};

/** A sale that happened while the server could not be reached. */
export type OfflineSale = {
  ref: string;
  user_id: string;
  user_name: string;
  branch_id: string;
  sold_at: string;
  request: SaleRequest;
  receipt: ReceiptData;
  /** Why the server did not take it. Someone has to look at this sale. */
  problem?: string;
};

export type OfflineState = { sales: OfflineSale[]; isSending: boolean };

let state: OfflineState = { sales: [], isSending: false };
const listeners = new Set<() => void>();

function setState(changes: Partial<OfflineState>) {
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
}

export const readOfflineState = () => state;
export function onOfflineChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export async function loadOfflineSales() {
  const sales = await readAll<OfflineSale>("sales");
  setState({ sales: sales.sort((left, right) => left.sold_at.localeCompare(right.sold_at)) });
}

export async function saveOfflineSale(sale: OfflineSale) {
  await saveRecord("sales", sale);

  const sold = new Map<string, number>();
  for (const item of sale.request.items) {
    sold.set(item.product_id, (sold.get(item.product_id) ?? 0) + item.quantity);
  }
  await takeFromCatalog(sale.branch_id, sold).catch(() => undefined);
  await loadOfflineSales();
}

export async function deleteOfflineSale(ref: string) {
  await deleteRecord("sales", ref);
  await loadOfflineSales();
}

export async function retryOfflineSale(ref: string) {
  const sale = await readRecord<OfflineSale>("sales", ref);
  if (sale) {
    await saveRecord("sales", { ...sale, problem: undefined });
    await loadOfflineSales();
  }
}

/** No connection, not signed in, or too many requests: the other sales have to wait too. */
const stopsAll = (error: unknown) =>
  !(error instanceof ApiRequestError) || [401, 408, 429].includes(error.status);

/** Sends the waiting sales in the order they were made. Returns how many were saved. */
export async function sendOfflineSales(userId: string) {
  if (state.isSending) return 0;

  setState({ isSending: true });
  let sent = 0;
  try {
    await loadOfflineSales();
    for (const sale of state.sales) {
      if (sale.user_id !== userId || sale.problem) continue;

      try {
        await callApi("/api/sales/checkout", {
          method: "POST",
          idempotencyKey: sale.ref,
          body: { ...sale.request, offline: { sold_at: sale.sold_at, branch_id: sale.branch_id } },
        });
        await deleteRecord("sales", sale.ref);
        sent += 1;
      } catch (error) {
        if (stopsAll(error)) break;
        if ((error as ApiRequestError).status >= 500) continue;
        await saveRecord("sales", { ...sale, problem: (error as Error).message });
      }
    }
  } finally {
    await loadOfflineSales().catch(() => undefined);
    setState({ isSending: false });
  }

  return sent;
}
