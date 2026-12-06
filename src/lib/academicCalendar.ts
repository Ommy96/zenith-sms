/**
 * Academic years and terms: one place for defaults, checks, plain-language errors and saves.
 * Used by the setup wizard and the Academics → Calendar tab, so both behave identically.
 * The database triggers remain the final word; the checks here mirror their messages.
 */
import { supabase } from "@/integrations/supabase/client";

export type AcademicYear = { id: string; name: string; start_date: string; end_date: string; is_current: boolean };
export type Term = {
  id: string; academic_year_id: string; name: string; term_number: number;
  start_date: string; end_date: string; is_current: boolean;
};
export type CalendarLevel = "pre_primary_primary_junior" | "senior_secondary";
export type DetectedLevel = CalendarLevel | "both" | null;
export type CalendarDefault = {
  id: string; country_code: string; year: number; level: CalendarLevel; term_number: number;
  start_date: string; end_date: string; half_term_start: string | null; half_term_end: string | null;
  source: string | null; is_verified: boolean;
};
export type TermInput = { term_number: number; name: string; start_date: string; end_date: string };
export type FieldErrors = { name?: string; start_date?: string; end_date?: string };

export const LEVEL_LABELS: Record<CalendarLevel, string> = {
  pre_primary_primary_junior: "Pre-primary, primary and junior school",
  senior_secondary: "Senior school (Grade 10–12)",
};

/** An error whose message is already written for a school administrator. */
export class CalendarError extends Error {}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-01-04" → "4 Jan 2027" (same format the database messages use). */
export function formatDay(iso: string): string {
  const [y, m, d] = (iso ?? "").split("-");
  if (!y || !m || !d) return iso ?? "";
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** "4 Jan – 17 Dec 2027", or both years when they differ. */
export function formatRange(start: string, end: string): string {
  const s = formatDay(start), e = formatDay(end);
  return start.slice(0, 4) === end.slice(0, 4) ? `${s.slice(0, -5)} – ${e}` : `${s} – ${e}`;
}

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The calendar year a year row stands for: the number in its name, else the year it starts in. */
export function yearNumberOf(y: { name: string; start_date?: string }): number | null {
  const m = /\d{4}/.exec(y.name ?? "");
  if (m) return Number(m[0]);
  const n = Number((y.start_date ?? "").slice(0, 4));
  return n > 0 ? n : null;
}

/** Name proposed for a new year: latest existing + 1, or the year that starts next for a new school. */
export function proposeYearName(years: Pick<AcademicYear, "name" | "start_date">[], today: Date = new Date()): string {
  const nums = years.map(yearNumberOf).filter((n): n is number => n !== null);
  if (nums.length) return String(Math.max(...nums) + 1);
  return String(today.getMonth() === 11 ? today.getFullYear() + 1 : today.getFullYear());
}

export function findYearByName<T extends { id: string; name: string }>(years: T[], name: string, exceptId?: string | null): T | undefined {
  const n = name.trim().toLowerCase();
  if (!n) return undefined;
  return years.find((y) => y.id !== exceptId && y.name.trim().toLowerCase() === n);
}

const JUNIOR_STAGES = new Set(["pre_primary", "lower_primary", "upper_primary", "junior_secondary", "primary"]);

/** Which Ministry calendar a school follows, from its grade levels. "both"/null means: ask. */
export function detectLevel(grades: { stage?: string | null; code?: string | null; is_active?: boolean | null }[]): DetectedLevel {
  let junior = false, senior = false;
  for (const g of grades) {
    if (g.is_active === false) continue;
    const code = (g.code ?? "").toUpperCase().replace(/\s+/g, "");
    if (g.stage === "senior_secondary" || /^(G|GRADE)?1[0-2]$/.test(code)) senior = true;
    else if (g.stage && JUNIOR_STAGES.has(g.stage)) junior = true;
  }
  if (junior && senior) return "both";
  return junior ? "pre_primary_primary_junior" : senior ? "senior_secondary" : null;
}

export function defaultsFor(defaults: CalendarDefault[], year: number | null, level: CalendarLevel | null): CalendarDefault[] {
  if (year === null || !level) return [];
  return defaults.filter((d) => d.year === year && d.level === level).sort((a, b) => a.term_number - b.term_number);
}

export function hasDefaultsForYear(defaults: CalendarDefault[], year: number | null): boolean {
  return year !== null && defaults.some((d) => d.year === year);
}

/**
 * Year start/end from the first term's opening and the last term's closing.
 * When the level is not known, dates are only suggested if every level agrees — never guessed.
 */
export function suggestYearDates(defaults: CalendarDefault[], year: number | null, level: DetectedLevel): { start_date: string; end_date: string } | null {
  const rows = defaults.filter((d) => d.year === year);
  if (!rows.length) return null;
  const levels: CalendarLevel[] = level === "pre_primary_primary_junior" || level === "senior_secondary"
    ? [level] : [...new Set(rows.map((r) => r.level))];
  const spans = levels.map((l) => {
    const r = rows.filter((x) => x.level === l).sort((a, b) => a.term_number - b.term_number);
    return r.length ? { start_date: r[0].start_date, end_date: r[r.length - 1].end_date } : null;
  });
  if (spans.some((s) => !s)) return null;
  const first = spans[0]!;
  return spans.every((s) => s!.start_date === first.start_date && s!.end_date === first.end_date) ? first : null;
}

const overlaps = (a: { start_date: string; end_date: string }, b: { start_date: string; end_date: string }) =>
  a.start_date <= b.end_date && a.end_date >= b.start_date;

/** Browser-side copy of the academic year rules. */
export function validateYear(
  draft: { name: string; start_date: string; end_date: string },
  years: AcademicYear[], terms: Term[], editingId?: string | null,
): FieldErrors {
  const e: FieldErrors = {};
  if (draft.name.trim().length < 2) e.name = "Give the year a name.";
  if (!draft.start_date) e.start_date = "Pick a start date.";
  if (!draft.end_date) e.end_date = "Pick an end date.";
  if (e.start_date || e.end_date) return e;
  if (draft.end_date <= draft.start_date) { e.end_date = "The end date must be after the start date."; return e; }
  const other = years.filter((y) => y.id !== editingId).sort((a, b) => a.start_date.localeCompare(b.start_date)).find((y) => overlaps(draft, y));
  if (other) {
    e.start_date = `These dates overlap the ${other.name} academic year (${formatDay(other.start_date)} to ${formatDay(other.end_date)}).`;
    return e;
  }
  if (editingId) {
    const out = terms.filter((t) => t.academic_year_id === editingId).sort((a, b) => a.start_date.localeCompare(b.start_date))
      .find((t) => t.start_date < draft.start_date || t.end_date > draft.end_date);
    if (out) {
      const msg = `${out.name} (${formatDay(out.start_date)} to ${formatDay(out.end_date)}) would fall outside this academic year. Change the term dates first.`;
      if (out.start_date < draft.start_date) e.start_date = msg; else e.end_date = msg;
    }
  }
  return e;
}

/**
 * Browser-side copy of the term rules. `drafts` are the terms being saved, `others` the terms of
 * the same year that stay as they are. Returns errors keyed by term number; empty when all is well.
 */
export function validateTerms(
  year: Pick<AcademicYear, "name" | "start_date" | "end_date">,
  drafts: TermInput[], others: TermInput[],
): Record<number, FieldErrors> {
  const out: Record<number, FieldErrors> = {};
  const complete = (t: TermInput) => !!t.start_date && !!t.end_date && t.end_date > t.start_date;
  const inside = `Term dates must fall inside the ${year.name} academic year (${formatDay(year.start_date)} to ${formatDay(year.end_date)}).`;
  for (const d of drafts) {
    const e: FieldErrors = {};
    if (!d.name.trim()) e.name = "Give the term a name.";
    if (!d.start_date) e.start_date = "Enter a start date.";
    if (!d.end_date) e.end_date = "Enter an end date.";
    if (d.start_date && d.end_date) {
      if (d.end_date <= d.start_date) e.end_date = "The end date must be after the start date.";
      else {
        if (d.start_date < year.start_date || d.start_date > year.end_date) e.start_date = inside;
        if (d.end_date > year.end_date || d.end_date < year.start_date) e.end_date = inside;
        if (!e.start_date && !e.end_date) {
          const rest = [...others, ...drafts.filter((x) => x !== d)].filter(complete).sort((a, b) => a.start_date.localeCompare(b.start_date));
          const hit = rest.find((o) => overlaps(d, o));
          if (hit) {
            const msg = `This term overlaps ${hit.name} (${formatDay(hit.start_date)} to ${formatDay(hit.end_date)}).`;
            if (d.start_date >= hit.start_date) e.start_date = msg; else e.end_date = msg;
          } else {
            const before = rest.filter((o) => o.term_number < d.term_number && o.end_date >= d.start_date).sort((a, b) => b.end_date.localeCompare(a.end_date))[0];
            const after = rest.find((o) => o.term_number > d.term_number && o.start_date <= d.end_date);
            if (before) e.start_date = `${d.name} cannot start before ${before.name} ends (${formatDay(before.end_date)}).`;
            else if (after) e.end_date = `${d.name} cannot end after ${after.name} starts (${formatDay(after.start_date)}).`;
          }
        }
      }
    }
    if (Object.keys(e).length) out[d.term_number] = e;
  }
  return out;
}

/** Term number that should be current: the one containing today, else null. */
export function termContaining(terms: TermInput[], todayIso: string): number | null {
  return terms.find((t) => t.start_date && t.end_date && t.start_date <= todayIso && todayIso <= t.end_date)?.term_number ?? null;
}

/** Every date of a half-term break, inclusive. */
export function halfTermDates(start: string | null, end: string | null): string[] {
  if (!start || !end || end < start) return [];
  const out: string[] = [];
  const [y, m, d] = start.split("-").map(Number);
  for (const cur = new Date(y, m - 1, d); toIsoDate(cur) <= end && out.length < 60; cur.setDate(cur.getDate() + 1)) out.push(toIsoDate(cur));
  return out;
}

/** Turns any save error into a sentence for a school administrator. Never returns a constraint name. */
export function calendarErrorMessage(error: unknown): string {
  if (error instanceof CalendarError) return error.message;
  const e = (error ?? {}) as { code?: string; message?: string; details?: string };
  const text = `${e.message ?? ""} ${e.details ?? ""}`;
  if (e.code === "P0001" && e.message) return e.message; // our own database checks, shown verbatim
  if (text.includes("uniq_academic_year_name")) return "A year with this name already exists.";
  if (text.includes("uniq_current_academic_year")) return "Another year is already current.";
  if (text.includes("uniq_current_term")) return "Another term is already current.";
  if (text.includes("academic_years_date_chk") || text.includes("terms_date_chk")) return "The end date must be after the start date.";
  if (text.includes("terms_year_number_uniq")) return "This year already has a term with that number.";
  if (text.includes("uniq_term_name")) return "This year already has a term with that name.";
  if (e.code === "23503") return "This can't be removed because other records still use it.";
  if (e.code === "42501" || /row-level security|permission denied/i.test(text)) return "You don't have permission to change the school calendar.";
  if (/failed to fetch|network/i.test(text)) return "We couldn't reach the server. Check your connection and try again.";
  return "We couldn't save that. Please try again.";
}

/* ------------------------------------------------------------------ */
/* Reads and saves                                                     */
/* ------------------------------------------------------------------ */

export async function fetchYears(tenantId: string): Promise<AcademicYear[]> {
  const { data, error } = await supabase.from("academic_years").select("*").eq("tenant_id", tenantId).order("start_date", { ascending: false });
  if (error) throw error;
  return (data ?? []) as AcademicYear[];
}

export async function fetchTerms(tenantId: string): Promise<Term[]> {
  const { data, error } = await supabase.from("terms").select("*").eq("tenant_id", tenantId).order("start_date", { ascending: true });
  if (error) throw error;
  return (data ?? []) as Term[];
}

export async function fetchGradeLevels(tenantId: string): Promise<any[]> {
  const { data, error } = await supabase.from("grade_levels").select("*").eq("tenant_id", tenantId).order("sort_order", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function fetchCalendarDefaults(countryCode: string): Promise<CalendarDefault[]> {
  const { data, error } = await (supabase as any).from("school_calendar_defaults").select("*").eq("country_code", countryCode).order("term_number", { ascending: true });
  if (error) throw error;
  return (data ?? []) as CalendarDefault[];
}

type YearValues = { name: string; start_date: string; end_date: string; is_current: boolean };

export async function createYear(tenantId: string, v: YearValues): Promise<void> {
  const { error } = await supabase.from("academic_years").insert({
    tenant_id: tenantId, name: v.name.trim(), start_date: v.start_date, end_date: v.end_date, is_current: v.is_current,
  });
  if (error) throw error;
}

export async function updateYear(id: string, v: Omit<YearValues, "is_current">): Promise<void> {
  const { error } = await supabase.from("academic_years").update({ name: v.name.trim(), start_date: v.start_date, end_date: v.end_date }).eq("id", id);
  if (error) throw error;
}

/** One update: the database switches the previous current year off in the same step. */
export async function setCurrentYear(id: string): Promise<void> {
  const { error } = await supabase.from("academic_years").update({ is_current: true }).eq("id", id);
  if (error) throw error;
}

/** One update: the database switches the previous current term off in the same step. */
export async function setCurrentTerm(id: string): Promise<void> {
  const { error } = await supabase.from("terms").update({ is_current: true }).eq("id", id);
  if (error) throw error;
}

const YEAR_DEPENDENTS: [table: string, label: string][] = [
  ["terms", "terms"], ["classes", "classes"], ["student_enrollments", "enrolments"],
  ["invoices", "invoices"], ["fee_structures", "fee structures"], ["exams", "exams"],
];

/** Deletes a year only when nothing hangs off it. */
export async function deleteYear(year: Pick<AcademicYear, "id" | "name">): Promise<void> {
  const used: string[] = [];
  for (const [table, label] of YEAR_DEPENDENTS) {
    const { count, error } = await (supabase as any).from(table).select("id", { count: "exact", head: true }).eq("academic_year_id", year.id);
    if (error) throw error;
    if ((count ?? 0) > 0) used.push(label);
  }
  if (used.length) {
    const list = used.length > 1 ? `${used.slice(0, -1).join(", ")} and ${used[used.length - 1]}` : used[0];
    throw new CalendarError(`${year.name} can't be deleted because it already has ${list}.`);
  }
  const { error } = await supabase.from("academic_years").delete().eq("id", year.id);
  if (error) throw error;
}

/** Saves all the given terms together: either every term is created or none is. */
export async function createTerms(
  tenantId: string, yearId: string, rows: (TermInput & { is_current: boolean })[],
): Promise<Term[]> {
  const { data, error } = await supabase.from("terms").insert(rows.map((r) => ({
    tenant_id: tenantId, academic_year_id: yearId, name: r.name.trim(), term_number: r.term_number,
    start_date: r.start_date, end_date: r.end_date, is_current: r.is_current,
  }))).select("*");
  if (error) throw error;
  return (data ?? []) as Term[];
}

export async function updateTermDates(id: string, v: { start_date: string; end_date: string }): Promise<void> {
  const { error } = await supabase.from("terms").update({ start_date: v.start_date, end_date: v.end_date }).eq("id", id);
  if (error) throw error;
}

/** Adds half-term breaks to the school calendar; days already on the calendar are left as they are. */
export async function addHalfTermBreaks(
  tenantId: string, breaks: { term_id: string; term_name: string; start: string | null; end: string | null }[],
): Promise<number> {
  const rows = breaks.flatMap((b) => halfTermDates(b.start, b.end).map((date) => ({
    tenant_id: tenantId, term_id: b.term_id, date, type: "half_term", description: `${b.term_name} half-term break`,
  })));
  if (!rows.length) return 0;
  const { error } = await supabase.from("school_days").upsert(rows, { onConflict: "tenant_id,date", ignoreDuplicates: true });
  if (error) throw error;
  return rows.length;
}
