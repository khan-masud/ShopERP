import { useQuery } from "@tanstack/react-query";
import { callApi } from "@/lib/api";

export type Shift = {
  id: number;
  branch_name: string;
  user_id: string;
  user_name: string;
  opening_cash: string;
  opened_at: string;
  closed_at: string | null;
  closed_by_name: string | null;
  expected_cash: string | null;
  counted_cash: string | null;
  note: string | null;
};

export type ShiftCash = {
  opening_cash: number;
  sale_cash: number;
  due_cash: number;
  refund_cash: number;
  supplier_cash: number;
  cash_in: number;
  cash_out: number;
  expected_cash: number;
};

export type ShiftDetail = {
  shift: Shift;
  cash: ShiftCash;
  payments: Array<{ method: string; entry_count: number; amount: number }>;
  movements: Array<{ id: string; amount: string; reason: string; created_at: string }>;
  sale_count: number;
};

export type CurrentShift = { is_required: boolean; current: ShiftDetail | null };

export function useCurrentShift(isEnabled = true) {
  return useQuery({
    queryKey: ["shifts", "current"],
    queryFn: () => callApi<CurrentShift>("/api/shifts/current"),
    enabled: isEnabled,
    staleTime: 0,
  });
}
