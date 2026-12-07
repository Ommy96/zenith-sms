import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchGradeProgrammes, fetchTenantProgrammes, offeredProgrammes, programmeOrder } from "@/lib/programmes";

/** The school's programmes (order, which are offered) and its grade levels with their programme. */
export function useProgrammes(tenantId?: string | null) {
  const qc = useQueryClient();
  const enabled = !!tenantId;
  const rows = useQuery({ queryKey: [tenantId, "tenant_programmes"], enabled, queryFn: () => fetchTenantProgrammes(tenantId!) });
  const grades = useQuery({ queryKey: [tenantId, "grade_programmes"], enabled, queryFn: () => fetchGradeProgrammes(tenantId!) });
  const order = useMemo(() => programmeOrder(rows.data ?? []), [rows.data]);
  const offered = useMemo(() => offeredProgrammes(rows.data ?? [], grades.data ?? []), [rows.data, grades.data]);
  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: [tenantId, "tenant_programmes"] }),
    qc.invalidateQueries({ queryKey: [tenantId, "grade_programmes"] }),
  ]);
  return {
    rows: rows.data ?? [], grades: grades.data ?? [], order, offered, refresh,
    isLoading: rows.isLoading || grades.isLoading, isError: rows.isError || grades.isError,
    refetch: () => { rows.refetch(); grades.refetch(); },
  };
}
