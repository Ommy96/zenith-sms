import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  calendarErrorMessage, createYear, deleteYear, detectLevel, findYearByName, formatRange, proposeYearName,
  setCurrentYear, suggestYearDates, updateYear, validateYear, yearNumberOf, type AcademicYear,
} from "@/lib/academicCalendar";
import { useCalendarData } from "./useCalendarData";

type Props = { tenantId?: string | null; countryCode?: string; onContinue?: () => void };
type FormState = { name: string; start_date: string; end_date: string; is_current: boolean };

/** Create, edit, set current and delete academic years. Shared by the setup wizard and the Calendar tab. */
export function AcademicYearPanel({ tenantId, countryCode = "KE", onContinue }: Props) {
  const { years, terms, grades, defaults, refresh } = useCalendarData(tenantId, countryCode);
  const list = years.data ?? [];
  const level = detectLevel(grades.data ?? []);
  const [mode, setMode] = useState<"closed" | "create" | "edit">("closed");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>({ name: "", start_date: "", end_date: "", is_current: false });
  const [datesTouched, setDatesTouched] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const ready = years.isSuccess && !defaults.isLoading && !grades.isLoading;
  const suggest = (name: string) => suggestYearDates(defaults.data ?? [], yearNumberOf({ name }), level);

  const openCreate = () => {
    const name = proposeYearName(list);
    const s = suggest(name);
    setForm({ name, start_date: s?.start_date ?? "", end_date: s?.end_date ?? "", is_current: !list.some((y) => y.is_current) });
    setEditingId(null); setDatesTouched(false); setAttempted(false); setMode("create");
  };
  const openEdit = (y: AcademicYear) => {
    setForm({ name: y.name, start_date: y.start_date, end_date: y.end_date, is_current: y.is_current });
    setEditingId(y.id); setDatesTouched(true); setAttempted(false); setMode("edit");
  };
  const close = () => { setMode("closed"); setEditingId(null); setAttempted(false); };

  // A school with no years goes straight to the form.
  useEffect(() => {
    if (ready && list.length === 0 && mode === "closed") openCreate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, list.length]);

  const onName = (name: string) => {
    if (mode === "create" && !datesTouched) {
      const s = suggest(name);
      setForm((f) => ({ ...f, name, start_date: s?.start_date ?? "", end_date: s?.end_date ?? "" }));
    } else setForm((f) => ({ ...f, name }));
  };

  const duplicate = findYearByName(list, form.name, editingId);
  const errors = validateYear(form, list, terms.data ?? [], editingId);
  const shown = attempted ? errors : (form.start_date && form.end_date ? { start_date: errors.start_date, end_date: errors.end_date } : {});

  const save = useMutation({
    mutationFn: async () => {
      if (!tenantId) throw new Error("No school selected");
      if (mode === "edit" && editingId) await updateYear(editingId, form);
      else await createYear(tenantId, form);
    },
    onSuccess: async () => {
      const created = mode === "create";
      await refresh();
      toast.success(created ? "Academic year created" : "Academic year updated", { duration: 3000 });
      close();
      if (created) onContinue?.();
    },
    onError: (e) => toast.error(mode === "edit" ? "Couldn't update the academic year" : "Couldn't create the academic year", { description: calendarErrorMessage(e) }),
  });

  const makeCurrent = useMutation({
    mutationFn: (id: string) => setCurrentYear(id),
    onSuccess: async () => { await refresh(); toast.success("Current academic year changed", { duration: 3000 }); },
    onError: (e) => toast.error("Couldn't change the current year", { description: calendarErrorMessage(e) }),
  });

  const remove = useMutation({
    mutationFn: (y: AcademicYear) => deleteYear(y),
    onSuccess: async () => { setConfirmDelete(null); await refresh(); toast.success("Academic year deleted", { duration: 3000 }); },
    onError: (e) => { setConfirmDelete(null); toast.error("Couldn't delete the academic year", { description: calendarErrorMessage(e) }); },
  });

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    setAttempted(true);
    if (duplicate || Object.keys(errors).length) return;
    save.mutate();
  };

  if (years.isLoading) return <Skeleton className="h-16 w-full" />;
  if (years.isError) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-destructive">We couldn't load your academic years.</p>
        <Button size="sm" variant="outline" onClick={() => years.refetch()}>Retry</Button>
      </div>
    );
  }

  const termCount = (id: string) => (terms.data ?? []).filter((t) => t.academic_year_id === id).length;
  const hasCurrent = list.some((y) => y.is_current);

  return (
    <div className="space-y-5">
      {list.length ? (
        <ul className="space-y-2">
          {list.map((y) => (
            <li key={y.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
              <div>
                <div className="font-medium">{y.name} {y.is_current && <Badge variant="secondary" className="ml-2">Current</Badge>}</div>
                <div className="text-xs text-muted-foreground">
                  {formatRange(y.start_date, y.end_date)} · {termCount(y.id)} term{termCount(y.id) === 1 ? "" : "s"}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {confirmDelete === y.id ? (
                  <>
                    <span className="text-xs text-muted-foreground">Delete {y.name}?</span>
                    <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(y)}>Yes, delete</Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>Cancel</Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(y)} aria-label={`Edit ${y.name}`}>
                      <Pencil className="mr-1 h-3 w-3" />Edit
                    </Button>
                    {!y.is_current && (
                      <Button size="sm" variant="outline" disabled={makeCurrent.isPending} onClick={() => makeCurrent.mutate(y.id)} aria-label={`Set ${y.name} as current`}>
                        <CheckCircle2 className="mr-1 h-3 w-3" />Set as current
                      </Button>
                    )}
                    <Button size="icon" variant="ghost" onClick={() => setConfirmDelete(y.id)} aria-label={`Delete ${y.name}`}>
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-md border border-dashed border-border bg-muted/40 p-3 text-sm text-muted-foreground">
          No academic year yet. Create one below to unlock terms, classes and enrolment.
        </p>
      )}

      {list.length > 0 && !hasCurrent && (
        <p className="text-sm text-muted-foreground">No year is marked as current. Choose “Set as current” on the year your school is running.</p>
      )}

      {mode === "closed" ? (
        <div className="flex flex-wrap gap-2">
          {onContinue && list.length > 0 && <Button onClick={onContinue}>Continue to terms</Button>}
          {list.length > 0 && (
            <Button variant="outline" onClick={openCreate}><Plus className="mr-1 h-4 w-4" />Add another year</Button>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4 rounded-md border border-border p-4" noValidate>
          <p className="text-sm font-medium">{mode === "edit" ? `Edit ${list.find((y) => y.id === editingId)?.name ?? "year"}` : "New academic year"}</p>
          <div className="space-y-1.5">
            <Label htmlFor="year-name">Name</Label>
            <Input id="year-name" value={form.name} onChange={(e) => onName(e.target.value)} maxLength={40} />
            {duplicate ? (
              <p className="flex flex-wrap items-center gap-2 text-sm text-destructive" role="alert">
                <span>{duplicate.name} already exists for this school ({formatRange(duplicate.start_date, duplicate.end_date)}). Edit it instead?</span>
                <Button type="button" size="sm" variant="outline" onClick={() => openEdit(duplicate)}>Edit</Button>
              </p>
            ) : attempted && errors.name ? <p className="text-sm text-destructive" role="alert">{errors.name}</p> : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="year-start">Start date</Label>
              <Input id="year-start" type="date" value={form.start_date}
                onChange={(e) => { setDatesTouched(true); setForm((f) => ({ ...f, start_date: e.target.value })); }} />
              {shown.start_date && <p className="text-sm text-destructive" role="alert">{shown.start_date}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="year-end">End date</Label>
              <Input id="year-end" type="date" value={form.end_date}
                onChange={(e) => { setDatesTouched(true); setForm((f) => ({ ...f, end_date: e.target.value })); }} />
              {shown.end_date && <p className="text-sm text-destructive" role="alert">{shown.end_date}</p>}
            </div>
          </div>
          {mode === "create" && !form.start_date && !form.end_date && !datesTouched && (
            <p className="text-xs text-muted-foreground">We don't have the Ministry calendar for {form.name || "this year"} yet. Enter your own dates.</p>
          )}
          {mode === "create" && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={form.is_current} onCheckedChange={(c) => setForm((f) => ({ ...f, is_current: !!c }))} />
              Set as the current academic year
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant={mode === "create" && onContinue && hasCurrent ? "outline" : "default"} disabled={save.isPending || !!duplicate}>
              {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{mode === "edit" ? "Save changes" : "Create year"}
            </Button>
            {list.length > 0 && <Button type="button" variant="ghost" onClick={close}>Cancel</Button>}
            {mode === "create" && onContinue && hasCurrent && <Button type="button" onClick={onContinue}>Continue to terms</Button>}
          </div>
        </form>
      )}
    </div>
  );
}
