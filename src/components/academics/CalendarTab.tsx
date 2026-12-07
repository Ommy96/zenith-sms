import { useAuth } from "@/contexts/AuthContext";
import { useTenant } from "@/contexts/TenantContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AcademicYearPanel } from "./AcademicYearPanel";
import { TermsPanel } from "./TermsPanel";

export function CalendarTab() {
  const { profile } = useAuth();
  const { tenant } = useTenant();
  const tenantId = profile?.tenant_id;
  const countryCode = tenant?.country_code ?? "KE";

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Academic Years</CardTitle></CardHeader>
        <CardContent><AcademicYearPanel tenantId={tenantId} countryCode={countryCode} /></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Terms</CardTitle></CardHeader>
        <CardContent><TermsPanel tenantId={tenantId} countryCode={countryCode} /></CardContent>
      </Card>
    </div>
  );
}
