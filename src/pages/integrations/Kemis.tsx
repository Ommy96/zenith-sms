import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Database, Download, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTenant } from "@/contexts/TenantContext";
import { downloadCsv } from "@/lib/downloadCsv";
import { fetchClassNames, fetchKemisStudents, kemisReadiness, missingCsv, type MissingKind } from "@/lib/kemis";

const PAGE_SIZE = 50;
const FILTERS: { value: "all" | MissingKind; label: string }[] = [
  { value: "all", label: "All" }, { value: "UPI", label: "UPI" }, { value: "Birth Cert", label: "Birth Cert" }, { value: "Both", label: "Both" },
];

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums text-foreground">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted-foreground tabular-nums">{sub}</p>}
    </div>
  );
}

export default function KemisPage() {
  const { tenant } = useTenant();
  const tenantId = tenant?.id;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const filter = (params.get("missing") ?? "all") as "all" | MissingKind;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const setParam = (key: string, value: string) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== "page") next.delete("page");
    return next;
  }, { replace: true });

  const q = useQuery({
    queryKey: [tenantId, "kemis-readiness"], enabled: !!tenantId,
    queryFn: async () => {
      const [students, classNames] = await Promise.all([fetchKemisStudents(tenantId!), fetchClassNames(tenantId!)]);
      return kemisReadiness(students, classNames);
    },
  });

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (q.data?.missing ?? []).filter((r) =>
      (filter === "all" || r.missing === filter) &&
      (!term || `${r.student} ${r.admission_number} ${r.class_name}`.toLowerCase().includes(term)));
  }, [q.data, search, filter]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const visible = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const exportCsv = () => {
    const all = q.data?.missing ?? [];
    if (!all.length) return;
    downloadCsv(missingCsv(all), `kemis-missing-data-${new Date().toISOString().slice(0, 10)}.csv`);
    toast.success(`Exported ${all.length} student${all.length === 1 ? "" : "s"}`, { duration: 3000 });
  };

  if (tenant && tenant.country_code !== "KE") {
    return (
      <div className="max-w-2xl p-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Database className="h-5 w-5" /> KEMIS</CardTitle>
            <CardDescription>KEMIS is the Kenyan Ministry of Education learner register. This school's country is set to {tenant.country_code}.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const r = q.data;
  return (
    <div className="space-y-6 max-w-6xl">
      <div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
          <span>Compliance</span><span>›</span><span className="text-foreground">KEMIS</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">KEMIS readiness</h1>
        <p className="text-sm text-muted-foreground mt-1">
          The Ministry's learner register (formerly NEMIS) needs a UPI and a birth certificate number for every learner. Work through the list below to close the gaps.
        </p>
      </div>

      {q.isLoading ? <Skeleton className="h-40 w-full" /> : q.isError || !r ? (
        <Card><CardContent className="space-y-2 p-6">
          <p className="text-sm text-muted-foreground">We couldn't load your students.</p>
          <Button size="sm" variant="outline" onClick={() => q.refetch()}>Try again</Button>
        </CardContent></Card>
      ) : (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Readiness score</CardTitle>
              <CardDescription>Active students with both a KEMIS UPI and a birth certificate number.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <div className="text-4xl font-bold tabular-nums text-foreground" aria-label="Readiness score">{r.score}%</div>
                <div className="text-sm text-muted-foreground tabular-nums">{r.withBoth} of {r.total} students ready</div>
              </div>
              <Progress value={r.score} />
            </CardContent>
          </Card>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Total active students" value={r.total.toLocaleString()} />
            <Stat label="With KEMIS UPI" value={r.withUpi.toLocaleString()} sub={`${r.upiPct}% of active students`} />
            <Stat label="With Birth Certificate No." value={r.withBirthCert.toLocaleString()} sub={`${r.birthCertPct}% of active students`} />
            <Stat label="With both" value={r.withBoth.toLocaleString()} sub={`${r.score}% of active students`} />
          </div>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="text-base">Students missing data</CardTitle>
                  <CardDescription>{r.missing.length} student{r.missing.length === 1 ? "" : "s"} to complete. Click a row to open the student with the missing fields marked.</CardDescription>
                </div>
                <Button size="sm" variant="outline" onClick={exportCsv} disabled={!r.missing.length}>
                  <Download className="h-4 w-4 mr-1.5" />Export to CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {r.total === 0 ? (
                <p className="rounded-md border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">No active students yet. Add or import students first.</p>
              ) : r.missing.length === 0 ? (
                <p className="flex items-center gap-2 rounded-md border border-border bg-success/10 p-4 text-sm text-foreground">
                  <CheckCircle2 className="h-4 w-4 text-success" />Every active student has a KEMIS UPI and a birth certificate number.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 absolute left-2.5 top-3 text-muted-foreground" />
                      <Input aria-label="Search students" placeholder="Search name, admission # or class" value={search} onChange={(e) => setParam("q", e.target.value)} className="pl-8 w-72" />
                    </div>
                    <div className="flex gap-1" role="group" aria-label="What's missing">
                      {FILTERS.map((f) => (
                        <Button key={f.value} size="sm" variant={filter === f.value ? "default" : "outline"} aria-pressed={filter === f.value}
                          onClick={() => setParam("missing", f.value === "all" ? "" : f.value)}>{f.label}</Button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-lg border">
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>Student</TableHead><TableHead>Admission #</TableHead><TableHead>Class</TableHead><TableHead>What's missing</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {visible.length === 0 ? (
                          <TableRow><TableCell colSpan={4} className="py-6 text-center text-sm text-muted-foreground">No students match.</TableCell></TableRow>
                        ) : visible.map((m) => (
                          <TableRow key={m.id} className="cursor-pointer" tabIndex={0}
                            onClick={() => navigate(`/academics/students/${m.id}?missing=${m.fields.join(",")}`)}
                            onKeyDown={(e) => { if (e.key === "Enter") navigate(`/academics/students/${m.id}?missing=${m.fields.join(",")}`); }}>
                            <TableCell className="font-medium text-primary">{m.student}</TableCell>
                            <TableCell className="font-mono text-xs">{m.admission_number || "—"}</TableCell>
                            <TableCell>{m.class_name || "—"}</TableCell>
                            <TableCell><Badge variant="outline" className="border-warning/30 bg-warning/10 text-warning">{m.missing}</Badge></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {pages > 1 && (
                    <div className="flex items-center justify-between text-sm text-muted-foreground">
                      <span className="tabular-nums">Page {current} of {pages} · {rows.length} students</span>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" disabled={current <= 1} onClick={() => setParam("page", String(current - 1))}>Previous</Button>
                        <Button size="sm" variant="outline" disabled={current >= pages} onClick={() => setParam("page", String(current + 1))}>Next</Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
