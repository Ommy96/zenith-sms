import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchCalendarDefaults, fetchGradeLevels, fetchTerms, fetchYears } from "@/lib/academicCalendar";

/** Years, terms, grade levels and Ministry calendar defaults for one school. */
export function useCalendarData(tenantId?: string | null, countryCode: string = "KE") {
  const qc = useQueryClient();
  const enabled = !!tenantId;
  const years = useQuery({ queryKey: [tenantId, "academic_years"], enabled, queryFn: () => fetchYears(tenantId!) });
  const terms = useQuery({ queryKey: [tenantId, "terms"], enabled, queryFn: () => fetchTerms(tenantId!) });
  const grades = useQuery({ queryKey: [tenantId, "grade_levels"], enabled, queryFn: () => fetchGradeLevels(tenantId!) });
  const defaults = useQuery({
    queryKey: ["school_calendar_defaults", countryCode], enabled, staleTime: 5 * 60 * 1000,
    queryFn: () => fetchCalendarDefaults(countryCode),
  });
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: [tenantId, "academic_years"] }),
      qc.invalidateQueries({ queryKey: [tenantId, "terms"] }),
      qc.invalidateQueries({ queryKey: [tenantId, "setup_progress"] }),
    ]);
  };
  return { years, terms, grades, defaults, refresh };
}
