import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  addHalfTermBreaks, calendarErrorMessage, createTerms, defaultsFor, detectLevel, formatRange, hasDefaultsForYear,
  LEVEL_LABELS, setCurrentTerm, termContaining, toIsoDate, updateTermDates, validateTerms, yearNumberOf,
  type CalendarLevel, type Term, type TermInput,
} from "@/lib/academicCalendar";
import { useCalendarData } from "./useCalendarData";

type Props = { tenantId?: string | null; countryCode?: string; onContinue?: () => void; onGoToYears?: () => void };
type Draft = TermInput & { include: boolean };

const SELECT_CLASS = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

const weekdays = (start: string, end: string) => {
  let n = 0;
  for (let d = new Date(`${start}T00:00:00`); toIsoDate(d) <= end && n < 400; d.setDate(d.getDate() + 1)) {
    if (d.getDay() !== 0 && d.getDay() !== 6) n++;
  }
  return n;
};

/** Create terms for a chosen year, edit their dates and set the current term. Shared by the wizard and the Calendar tab. */
export function TermsPanel({ tenantId, countryCode = "KE", onContinue, onGoToYears }: Props) {
  const { years, terms, grades, defaults, refresh } = useCalendarData(tenantId, countryCode);
  const yearList = years.data ?? [];
  const [yearId, setYearId] = useState("");
  const selected = yearList.find((y) => y.id === yearId) ?? yearList.find((y) => y.is_current) ?? yearList[0] ?? null;

  const detected = detectLevel(grades.data ?? []);
  const mustAsk = detected === "both" || detected === null;
  const [chosenLevel, setChosenLevel] = useState<CalendarLevel | "">("");
  const level: CalendarLevel | null = mustAsk ? (chosenLevel || null) : detected;

  const yearNo = selected ? yearNumberOf(selected) : null;
  const allDefaults = defaults.data ?? [];
  const haveDefaults = hasDefaultsForYear(allDefaults, yearNo);
  const rows = defaultsFor(allDefaults, yearNo, level);
  const yearTerms = (terms.data ?? []).filter((t) => t.academic_year_id === selected?.id).sort((a, b) => a.term_number - b.term_number);

  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [currentNo, setCurrentNo] = useState<number | null>(null);
  const [addBreaks, setAddBreaks] = useState(true);
  const [attempted, setAttempted] = useState(false);
  const [editing, setEditing] = useState<{ id: string; start_date: string; end_date: string } | null>(null);

  const loaded = terms.isSuccess && !defaults.isLoading && !grades.isLoading;
  const signature = `${loaded}|${selected?.id}|${level}|${rows.map((r) => r.id).join(",")}|${yearTerms.map((t) => t.term_number).join(",")}`;
  useEffect(() => {
    if (!loaded || !selected) { setDrafts([]); return; }
    const existing = new Set(yearTerms.map((t) => t.term_number));
    const next: Draft[] = [1, 2, 3].filter((n) => !existing.has(n)).map((n) => {
      const row = rows.find((r) => r.term_number === n);
      return { term_number: n, name: `Term ${n}`, start_date: row?.start_date ?? "", end_date: row?.end_date ?? "", include: true };
    });
    setDrafts(next);
    setAttempted(false);
    const today = toIsoDate(new Date());
    const containing = termContaining(next, today);
    const anotherYearIsCurrent = yearList.some((y) => y.is_current && y.id !== selected.id);
    if (containing) setCurrentNo(containing);
    else if (termContaining(yearTerms, today) || anotherYearIsCurrent) setCurrentNo(null);
    else setCurrentNo(next.some((d) => d.term_number === 1) ? 1 : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const included = drafts.filter((d) => d.include);
  const errors = selected ? validateTerms(selected, included, yearTerms) : {};
  const editErrors = selected && editing
    ? validateTerms(selected,
        [{ ...(yearTerms.find((t) => t.id === editing.id) as Term), start_date: editing.start_date, end_date: editing.end_date }],
        yearTerms.filter((t) => t.id !== editing.id))
    : {};
  const editErr = editing ? editErrors[yearTerms.find((t) => t.id === editing.id)?.term_number ?? -1] : undefined;

  const patch = (n: number, p: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.term_number === n ? { ...d, ...p } : d)));
  const halfTerms = rows.filter((r) => r.half_term_start && r.half_term_end && included.some((d) => d.term_number === r.term_number));

  const save = useMutation({
    mutationFn: async () => {
      if (!tenantId || !selected) throw new Error("No school selected");
      const created = await createTerms(tenantId, selected.id, included.map((d) => ({
        term_number: d.term_number, name: d.name, start_date: d.start_date, end_date: d.end_date,
        is_current: d.term_number === currentNo,
      })));
      let breakError: unknown = null;
      if (addBreaks && halfTerms.length) {
        const breaks = halfTerms.flatMap((r) => {
          const term = created.find((t) => t.term_number === r.term_number);
          const within = term && r.half_term_start! >= term.start_date && r.half_term_end! <= term.end_date;
          return within ? [{ term_id: term.id, term_name: term.name, start: r.half_term_start, end: r.half_term_end }] : [];
        });
        try { await addHalfTermBreaks(tenantId, breaks); } catch (e) { breakError = e; }
      }
      return { breakError };
    },
    onSuccess: async ({ breakError }) => {
      await refresh();
      if (breakError) toast.warning("Terms created, but the half-term breaks couldn't be added", { description: calendarErrorMessage(breakError) });
      else toast.success("Terms created", { duration: 3000 });
      onContinue?.();
    },
    onError: (e) => toast.error("Couldn't create the terms", { description: calendarErrorMessage(e) }),
  });

  const saveEdit = useMutation({
    mutationFn: async () => { if (editing) await updateTermDates(editing.id, editing); },
    onSuccess: async () => { setEditing(null); await refresh(); toast.success("Term dates updated", { duration: 3000 }); },
    onError: (e) => toast.error("Couldn't update the term", { description: calendarErrorMessage(e) }),
  });

  const makeCurrent = useMutation({
    mutationFn: (id: string) => setCurrentTerm(id),
    onSuccess: async () => { await refresh(); toast.success("Current term changed", { duration: 3000 }); },
    onError: (e) => toast.error("Couldn't change the current term", { description: calendarErrorMessage(e) }),
  });

  const submit = () => {
    setAttempted(true);
    if (!included.length) { toast.error("Tick at least one term to create."); return; }
    if (Object.keys(errors).length) return;
    save.mutate();
  };

  if (years.isLoading || terms.isLoading) return <Skeleton className="h-16 w-full" />;
  if (years.isError || terms.isError) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-destructive">We couldn't load your years and terms.</p>
        <Button size="sm" variant="outline" onClick={() => { years.refetch(); terms.refetch(); }}>Retry</Button>
      </div>
    );
  }
  if (!selected) {
    return (
      <p className="rounded-md border border-dashed border-border bg-muted/40 p-3 text-sm text-muted-foreground">
        Create an academic year first — terms belong to a year.{" "}
        {onGoToYears && <button className="text-primary underline" onClick={onGoToYears}>Go back</button>}
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <Label htmlFor="terms-year">Creating terms for {selected.name}</Label>
        <select id="terms-year" className={SELECT_CLASS} value={selected.id} onChange={(e) => { setYearId(e.target.value); setEditing(null); }}>
          {yearList.map((y) => (
            <option key={y.id} value={y.id}>{y.name} ({formatRange(y.start_date, y.end_date)}){y.is_current ? " — current" : ""}</option>
          ))}
        </select>
      </div>

      {yearTerms.length ? (
        <ul className="space-y-2">
          {yearTerms.map((t) => (
            <li key={t.id} className="rounded-md border border-border px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-medium">{t.name} {t.is_current && <Badge variant="secondary" className="ml-2">Current</Badge>}</div>
                  <div className="text-xs text-muted-foreground">{formatRange(t.start_date, t.end_date)} · {weekdays(t.start_date, t.end_date)} school days</div>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="ghost" aria-label={`Edit ${t.name} dates`}
                    onClick={() => setEditing({ id: t.id, start_date: t.start_date, end_date: t.end_date })}>
                    <Pencil className="mr-1 h-3 w-3" />Edit dates
                  </Button>
                  {!t.is_current && (
                    <Button size="sm" variant="outline" disabled={makeCurrent.isPending} onClick={() => makeCurrent.mutate(t.id)} aria-label={`Set ${t.name} as current`}>
                      <CheckCircle2 className="mr-1 h-3 w-3" />Set as current
                    </Button>
                  )}
                </div>
              </div>
              {editing?.id === t.id && (
                <div className="mt-3 space-y-2">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor={`edit-start-${t.id}`}>{t.name} start date</Label>
                      <Input id={`edit-start-${t.id}`} type="date" value={editing.start_date} onChange={(e) => setEditing({ ...editing, start_date: e.target.value })} />
                      {editErr?.start_date && <p className="text-sm text-destructive" role="alert">{editErr.start_date}</p>}
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`edit-end-${t.id}`}>{t.name} end date</Label>
                      <Input id={`edit-end-${t.id}`} type="date" value={editing.end_date} onChange={(e) => setEditing({ ...editing, end_date: e.target.value })} />
                      {editErr?.end_date && <p className="text-sm text-destructive" role="alert">{editErr.end_date}</p>}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" disabled={saveEdit.isPending || !!editErr} onClick={() => saveEdit.mutate()}>
                      {saveEdit.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save dates
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-md border border-dashed border-border bg-muted/40 p-3 text-sm text-muted-foreground">No terms yet for {selected.name}.</p>
      )}

      {drafts.length > 0 && (
        <div className="space-y-4">
          {defaults.isError && <p className="text-sm text-destructive">We couldn't load the Ministry calendar. Enter your term dates.</p>}
          {haveDefaults && mustAsk && (
            <div className="space-y-1.5">
              <Label htmlFor="terms-level">Which Ministry calendar does your school follow?</Label>
              <select id="terms-level" className={SELECT_CLASS} value={chosenLevel} onChange={(e) => setChosenLevel(e.target.value as CalendarLevel | "")}>
                <option value="">Choose a calendar…</option>
                {(Object.keys(LEVEL_LABELS) as CalendarLevel[]).map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <Label>Terms to create</Label>
            {drafts.map((d) => {
              const e = errors[d.term_number] ?? {};
              const show = d.include && (attempted || (!!d.start_date && !!d.end_date));
              return (
                <div key={d.term_number} className="rounded-md border border-border px-3 py-3 text-sm">
                  <label className="flex items-center gap-3">
                    <Checkbox checked={d.include} onCheckedChange={(c) => patch(d.term_number, { include: !!c })} aria-label={`Create ${d.name}`} />
                    <span className="font-medium">{d.name}</span>
                  </label>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor={`t${d.term_number}-start`} className="text-xs text-muted-foreground">{d.name} start date</Label>
                      <Input id={`t${d.term_number}-start`} type="date" disabled={!d.include} value={d.start_date} onChange={(ev) => patch(d.term_number, { start_date: ev.target.value })} />
                      {show && e.start_date && <p className="text-sm text-destructive" role="alert">{e.start_date}</p>}
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`t${d.term_number}-end`} className="text-xs text-muted-foreground">{d.name} end date</Label>
                      <Input id={`t${d.term_number}-end`} type="date" disabled={!d.include} value={d.end_date} onChange={(ev) => patch(d.term_number, { end_date: ev.target.value })} />
                      {show && e.end_date && <p className="text-sm text-destructive" role="alert">{e.end_date}</p>}
                    </div>
                  </div>
                </div>
              );
            })}
            {!haveDefaults && !defaults.isError && (
              <p className="text-sm text-muted-foreground">We don't have the Ministry calendar for {selected.name} yet. Enter your term dates.</p>
            )}
            {rows.length > 0 && rows.some((r) => !r.is_verified) && (
              <p className="text-sm text-muted-foreground">
                Dates from the Ministry of Education {yearNo} calendar as reported. Check them against the official circular before saving.
              </p>
            )}
          </div>

          {halfTerms.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={addBreaks} onCheckedChange={(c) => setAddBreaks(!!c)} />
              Add the half-term breaks to the school calendar
            </label>
          )}

          <div className="space-y-2">
            <Label>Current term</Label>
            <div className="flex flex-wrap gap-2">
              {included.map((d) => (
                <Button key={d.term_number} type="button" size="sm" variant={currentNo === d.term_number ? "default" : "outline"}
                  aria-pressed={currentNo === d.term_number} onClick={() => setCurrentNo(d.term_number)}>{d.name}</Button>
              ))}
              <Button type="button" size="sm" variant={currentNo === null ? "default" : "outline"} aria-pressed={currentNo === null} onClick={() => setCurrentNo(null)}>
                Leave as it is
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {drafts.length > 0 && (
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Create terms
          </Button>
        )}
        {onContinue && yearTerms.length > 0 && <Button variant={drafts.length ? "outline" : "default"} onClick={onContinue}>Continue</Button>}
      </div>
    </div>
  );
}
