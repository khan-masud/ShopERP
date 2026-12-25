import { useQuery } from "@tanstack/react-query";
import { callApi } from "@/lib/api";

export type Branch = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  is_default: number;
  is_active: number;
};

export function useBranches() {
  const { data } = useQuery({
    queryKey: ["branches"],
    queryFn: () => callApi<{ branches: Branch[] }>("/api/branches"),
    staleTime: 5 * 60_000,
  });
  return { branches: data?.branches ?? [] };
}
