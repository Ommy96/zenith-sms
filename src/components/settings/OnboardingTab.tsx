import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Download, Loader2, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DatePicker } from "@/components/finance/DatePicker";
import { kes, numericInput, refreshSetup } from "@/lib/finance/format";
import {
  buildOpeningBalanceTemplate, readOpeningBalanceCsv, validateOpeningBalances,
  type ObInputRow, type ObProblem, type ObValidRow,
} from "@/lib/finance/openingBalances";

const PAGE_SIZE = 50;
const MAX_CSV_BYTES = 1024 * 1024;
/** Today in Nairobi, as YYYY-MM-DD, so the default date matches the school's calendar day. */
const todayNairobi = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date());

interface Draft { amount: string; date: string; notes: string }
interface StudentRow { id: string; name: string; admission_number: string | null; class_name: string | null }
type Pending = { source: "manual" | "csv"; rows: ObValidRow[] };

function useOnboardingStudents(tenantId?: string) {
  return useQuery({
    queryKey: [tenantId, "opening-balance-students"], enabled: !!tenantId,
    queryFn: async () => {
      const students: StudentRow[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("students")
          .select("id, first_name, last_name, admission_number, classes:current_class_id(name)")
          .eq("tenant_id", tenantId!).eq("enrollment_status", "active")
          .order("admission_number").range(from, from + 999);
        if (error) throw error;
        (data ?? []).forEach((s: any) => students.push({
          id: s.id, name: [s.first_name, s.last_name].filter(Boolean).join(" "),
          admission_number: s.admission_number, class_name: s.classes?.name ?? null,
        }));
        if (!data || data.length < 1000) break;
      }
      const { data: existing, error: invError } = await supabase.from("invoices")
        .select("student_id, total, issue_date")
        .eq("tenant_id", tenantId!).eq("is_opening_balance", true)
        .not("status", "in", "(cancelled,written_off)");
      if (invError) throw invError;
      const entered = new Map<string, { total: number; date: string }>();
      (existing ?? []).forEach((i: any) => entered.set(i.student_id, { total: Number(i.total), date: i.issue_date }));
      return { students, entered };
    },
  });
}

export function OnboardingTab() {
  const { tenant, can } = useTenant();
  const qc = useQueryClient();
  const editable = can("tenant.settings.edit");
  const q = useOnboardingStudents(tenant?.id);
  const today = todayNairobi();
  const fileRef = useRef<HTMLInputElement>(null);

  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const [saving, setSaving] = useState(false);
  const [manualProblems, setManualProblems] = useState<ObProblem[]>([]);
  const [csv, setCsv] = useState<{ file: string; valid: ObValidRow[]; problems: ObProblem[] } | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);

  const students = q.data?.students ?? [];
  const entered = q.data?.entered ?? new Map<string, { total: number; date: string }>();
  const enteredIds = useMemo(() => new Set(entered.keys()), [entered]);
  const lookup = useMemo(() => students.map((s) => ({ id: s.id, admission_number: s.admission_number, name: s.name })), [students]);

  const filtered = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? students.filter((s) => `${s.name} ${s.admission_number ?? ""} ${s.class_name ?? ""}`.toLowerCase().includes(n)) : students;
  }, [students, search]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = filtered.slice(Math.min(page, pages - 1) * PAGE_SIZE, (Math.min(page, pages - 1) + 1) * PAGE_SIZE);

  const draftOf = (id: string): Draft => drafts[id] ?? { amount: "", date: today, notes: "" };
  const setDraft = (id: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [id]: { ...draftOf(id), ...patch } }));
  const filledCount = students.filter((s) => !enteredIds.has(s.id) && draftOf(s.id).amount.trim() !== "").length;

  const reviewManual = () => {
    const rows: ObInputRow[] = students
      .filter((s) => !enteredIds.has(s.id) && draftOf(s.id).amount.trim() !== "")
      .map((s, i) => ({ line: i + 1, admission_number: s.admission_number ?? "", amount: draftOf(s.id).amount, as_of_date: draftOf(s.id).date, notes: draftOf(s.id).notes }));
    const { valid, problems } = validateOpeningBalances(rows, lookup, enteredIds, today);
    const blocking = problems.filter((p) => !p.skipped);
    setManualProblems(blocking);
    if (blocking.length) return toast.error("Some rows need fixing before anything is saved.");
    if (!valid.length) return toast.error("Enter at least one amount above zero.");
    setPending({ source: "manual", rows: valid });
  };

  const onFile = async (file?: File) => {
    setCsvError(null); setCsv(null);
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) return setCsvError("This file is larger than 1 MB. Split it into smaller files.");
    try {
      const rows = readOpeningBalanceCsv(await file.text());
      if (rows.length > 2000) throw new Error("This file has more than 2,000 rows. Split it into smaller files.");
      setCsv({ file: file.name, ...validateOpeningBalances(rows, lookup, enteredIds, today) });
    } catch (e: any) {
      setCsvError(e?.message ?? "The file could not be read.");
    }
  };

  const downloadTemplate = () => {
    const adms = students.filter((s) => !enteredIds.has(s.id) && s.admission_number).map((s) => s.admission_number as string);
    const blob = new Blob([buildOpeningBalanceTemplate(adms, today)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "opening-balances-template.csv";
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  };

  const commit = async () => {
    if (!tenant?.id || !pending) return;
    setSaving(true);
    const { data, error } = await supabase.rpc("create_opening_balances", {
      p_tenant_id: tenant.id,
      p_rows: pending.rows.map((r) => ({ student_id: r.student_id, amount: r.amount, as_of_date: r.as_of_date, notes: r.notes })),
    });
    setSaving(false);
    if (error) {
      setPending(null);
      return toast.error("Nothing was saved", { description: error.message });
    }
    toast.success(`${data ?? pending.rows.length} opening balance invoice${(data ?? pending.rows.length) === 1 ? "" : "s"} created`);
    if (pending.source === "manual") setDrafts({}); else setCsv(null);
    setPending(null); setManualProblems([]);
    await refreshSetup(tenant.id).catch(() => undefined);
    qc.invalidateQueries({ queryKey: [tenant.id, "opening-balance-students"] });
    qc.invalidateQueries({ queryKey: [tenant.id, "invoices"] });
    qc.invalidateQueries({ queryKey: [tenant.id, "setup_progress"] });
  };

  const pendingTotal = pending?.rows.reduce((s, r) => s + r.amount, 0) ?? 0;
  const csvFailed = csv?.problems.filter((p) => !p.skipped) ?? [];
  const csvSkipped = csv?.problems.filter((p) => p.skipped) ?? [];

  if (!editable) {
    return (
      <div className="rounded-xl border border-border bg-card p-6">
        <h3 className="text-sm font-semibold text-card-foreground">Opening balances</h3>
        <p className="text-sm text-muted-foreground mt-2">Only people who can edit school settings can enter opening balances.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-card-foreground">Enter opening balances per student</h3>
          <p className="text-xs text-muted-foreground mt-1 max-w-prose">
            What each student already owed before your school started using Zenith. Each amount becomes one
            "brought forward" invoice dated and due on the as-of date. Leave a student blank if they owe nothing.
          </p>
        </div>

        {q.isLoading ? <Skeleton className="h-48 w-full" /> : q.isError ? (
          <div className="text-sm text-destructive">
            Students could not be loaded. <Button variant="link" className="px-1 h-auto" onClick={() => q.refetch()}>Try again</Button>
          </div>
        ) : students.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add students first, then come back to enter what they owe.</p>
        ) : (
          <>
            <div className="relative max-w-xs">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="pl-8" placeholder="Search name, admission # or class" aria-label="Search students"
                value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
            </div>
            <div className="rounded-lg border overflow-x-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Name</TableHead><TableHead>Admission #</TableHead><TableHead>Class</TableHead>
                  <TableHead className="w-40">Opening balance</TableHead><TableHead className="w-44">As of</TableHead><TableHead>Notes</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {shown.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-sm text-muted-foreground py-6">No students match this search.</TableCell></TableRow>}
                  {shown.map((s) => {
                    const done = entered.get(s.id);
                    const d = draftOf(s.id);
                    return (
                      <TableRow key={s.id}>
                        <TableCell className="font-medium">{s.name}</TableCell>
                        <TableCell className="font-mono text-xs">{s.admission_number ?? "—"}</TableCell>
                        <TableCell>{s.class_name ?? "—"}</TableCell>
                        {done ? (
                          <>
                            <TableCell className="font-mono">{kes(done.total, tenant?.currency_code ?? "KES")}</TableCell>
                            <TableCell className="text-sm">{done.date}</TableCell>
                            <TableCell><Badge variant="secondary" className="gap-1"><CheckCircle2 className="h-3 w-3" /> Brought forward</Badge></TableCell>
                          </>
                        ) : (
                          <>
                            <TableCell>
                              <Input inputMode="decimal" placeholder="0.00" className="font-mono" aria-label={`Opening balance for ${s.name}`}
                                value={d.amount} onChange={(e) => setDraft(s.id, { amount: numericInput(e.target.value) })} />
                            </TableCell>
                            <TableCell><DatePicker value={d.date} max={today} aria-label={`As of date for ${s.name}`} onChange={(iso) => setDraft(s.id, { date: iso })} /></TableCell>
                            <TableCell>
                              <Input placeholder="e.g. 2026 Term 3 arrears" maxLength={500} aria-label={`Notes for ${s.name}`}
                                value={d.notes} onChange={(e) => setDraft(s.id, { notes: e.target.value })} />
                            </TableCell>
                          </>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {pages > 1 && (
              <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
                <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                <span>Page {Math.min(page, pages - 1) + 1} of {pages}</span>
                <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            )}
            {manualProblems.length > 0 && <ProblemList title="Fix these before saving" problems={manualProblems} tone="error" label="Student" />}
            <div className="flex justify-end">
              <Button size="sm" disabled={filledCount === 0} onClick={reviewManual}>
                Save {filledCount > 0 ? `${filledCount} ` : ""}opening balance{filledCount === 1 ? "" : "s"}
              </Button>
            </div>
          </>
        )}
      </div>

      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-card-foreground">Upload a CSV</h3>
          <p className="text-xs text-muted-foreground mt-1 max-w-prose">
            Download the template (it lists your students' admission numbers), fill in the amounts, then upload it.
            Nothing is saved until you confirm, and rows with a zero or blank amount are skipped.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" disabled={q.isLoading} onClick={downloadTemplate}><Download className="h-3.5 w-3.5" /> Download template</Button>
          <Button variant="outline" size="sm" className="gap-1.5" disabled={q.isLoading || !students.length} onClick={() => fileRef.current?.click()}><Upload className="h-3.5 w-3.5" /> Upload CSV</Button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Opening balances CSV file" onChange={(e) => onFile(e.target.files?.[0])} />
        </div>
        {csvError && <p className="text-sm text-destructive flex items-center gap-1.5"><AlertTriangle className="h-4 w-4" /> {csvError}</p>}
        {csv && (
          <div className="space-y-3">
            <p className="text-sm">
              <span className="font-medium">{csv.file}</span>: {csv.valid.length} invoice{csv.valid.length === 1 ? "" : "s"} will be created
              {csv.valid.length > 0 && <> totalling <span className="font-mono">{kes(csv.valid.reduce((s, r) => s + r.amount, 0), tenant?.currency_code ?? "KES")}</span></>}
              {csvSkipped.length > 0 && <>, {csvSkipped.length} skipped</>}
              {csvFailed.length > 0 && <>, {csvFailed.length} with errors</>}.
            </p>
            {csv.valid.length > 0 && (
              <div className="rounded-lg border overflow-x-auto max-h-64 overflow-y-auto">
                <Table>
                  <TableHeader><TableRow><TableHead>Admission #</TableHead><TableHead>Student</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>As of</TableHead><TableHead>Notes</TableHead></TableRow></TableHeader>
                  <TableBody>{csv.valid.map((r) => (
                    <TableRow key={r.student_id}>
                      <TableCell className="font-mono text-xs">{r.admission_number}</TableCell><TableCell>{r.name}</TableCell>
                      <TableCell className="text-right font-mono">{kes(r.amount, tenant?.currency_code ?? "KES")}</TableCell>
                      <TableCell>{r.as_of_date}</TableCell><TableCell className="text-muted-foreground">{r.notes ?? "—"}</TableCell>
                    </TableRow>
                  ))}</TableBody>
                </Table>
              </div>
            )}
            {csvFailed.length > 0 && <ProblemList title="Rows with errors — fix the file and upload again" problems={csvFailed} tone="error" label="Row" />}
            {csvSkipped.length > 0 && <ProblemList title="Skipped rows" problems={csvSkipped} tone="muted" label="Row" />}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setCsv(null)}>Discard</Button>
              <Button size="sm" disabled={!csv.valid.length || csvFailed.length > 0} onClick={() => setPending({ source: "csv", rows: csv.valid })}>
                Confirm and create {csv.valid.length} invoice{csv.valid.length === 1 ? "" : "s"}
              </Button>
            </div>
          </div>
        )}
      </div>

      <AlertDialog open={!!pending} onOpenChange={(o) => !o && !saving && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Create {pending?.rows.length} opening balance invoice{pending?.rows.length === 1 ? "" : "s"}?</AlertDialogTitle>
            <AlertDialogDescription>
              One brought-forward invoice per student, totalling {kes(pendingTotal, tenant?.currency_code ?? "KES")}. Parents will see these in their portal.
              Either all are saved or none. To change one afterwards, cancel that invoice from Invoices.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Go back</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={(e) => { e.preventDefault(); commit(); }}>
              {saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />} Create invoices
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ProblemList({ title, problems, tone, label }: { title: string; problems: ObProblem[]; tone: "error" | "muted"; label: string }) {
  return (
    <div className={tone === "error" ? "rounded-lg border border-destructive/40 bg-destructive/5 p-3" : "rounded-lg border border-border bg-muted/30 p-3"}>
      <p className={tone === "error" ? "text-xs font-semibold text-destructive" : "text-xs font-semibold text-muted-foreground"}>{title}</p>
      <ul className="mt-1.5 space-y-1 text-xs max-h-40 overflow-y-auto">
        {problems.map((p) => (
          <li key={`${p.line}-${p.reason}`}>
            <span className="font-mono">{label} {p.line}{p.admission_number ? ` · ${p.admission_number}` : ""}</span> — {p.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}
