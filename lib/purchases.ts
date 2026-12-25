export type Supplier = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  note: string | null;
  opening_due: string;
  due: string;
  is_active: number;
  open_orders: number;
  last_received_at: string | null;
};

export type SupplierEntry = {
  id: string;
  kind: "receive" | "return" | "payment" | "refund";
  purchase_id: number | null;
  change: number;
  due_after: number;
  method: string | null;
  reference: string | null;
  note: string | null;
  branch_name: string;
  created_by_name: string | null;
  created_at: string;
};

export type PurchaseStatus = "ordered" | "partial" | "received" | "cancelled";

export type Purchase = {
  id: number;
  supplier_id: string;
  supplier_name: string;
  branch_id: string;
  branch_name: string;
  status: PurchaseStatus;
  order_total: string;
  received_total: string;
  reference: string | null;
  expected_date: string | null;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
  item_count: number;
};

export type PurchaseItem = {
  id: string;
  product_id: string;
  product_name: string;
  unit: string;
  allow_fraction: number;
  quantity: number;
  received_quantity: number;
  returned_quantity: number;
  unit_cost: string;
};

export type PurchaseDetail = {
  purchase: Purchase & { supplier_phone: string | null; supplier_address: string | null };
  items: PurchaseItem[];
  receipts: Array<{
    id: string;
    kind: "receive" | "return";
    total: string;
    note: string | null;
    created_at: string;
    created_by_name: string | null;
    items: Array<{ product_name: string; quantity: number; unit_cost: string; total: string }>;
  }>;
};

export const PURCHASE_STATUS: Record<
  PurchaseStatus,
  { label: string; variant: "info" | "warning" | "success" | "default" }
> = {
  ordered: { label: "Ordered", variant: "info" },
  partial: { label: "Partly received", variant: "warning" },
  received: { label: "Received", variant: "success" },
  cancelled: { label: "Cancelled", variant: "default" },
};
