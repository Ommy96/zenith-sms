/**
 * Programmes (Pre-Primary / Primary / Junior Secondary / Senior Secondary).
 * One place for labels, the grade → programme rule, ordering, grouping and saves,
 * so every screen groups the same way. A student's programme is always derived from
 * their grade level; it is never stored on the student.
 */
import { supabase } from "@/integrations/supabase/client";

export type Programme = "pre_primary" | "primary" | "junior_secondary" | "senior_secondary";
export type TenantProgramme = { programme: Programme; is_offered: boolean; display_order: number };
export type GradeRef = { id: string; code?: string | null; name?: string | null; stage?: string | null; programme?: Programme | null; sort_order?: number | null };
export type ClassRef = { id: string; grade_level_id?: string | null };

export const PROGRAMMES: Programme[] = ["pre_primary", "primary", "junior_secondary", "senior_secondary"];

export const PROGRAMME_LABELS: Record<Programme, string> = {
  pre_primary: "Pre-Primary",
  primary: "Primary",
  junior_secondary: "Junior Secondary",
  senior_secondary: "Senior Secondary",
};

/** Short form for badges. */
export const PROGRAMME_BADGES: Record<Programme, string> = {
  pre_primary: "Pre-Primary",
  primary: "Primary",
  junior_secondary: "JSS",
  senior_secondary: "Senior",
};

const STAGE_TO_PROGRAMME: Record<string, Programme> = {
  pre_primary: "pre_primary",
  lower_primary: "primary", upper_primary: "primary", primary: "primary",
  junior_secondary: "junior_secondary",
  senior_secondary: "senior_secondary",
};

/** Grade number from "G7", "Grade 7", "grade7"; null for anything else (e.g. "Form 1"). */
function gradeNumber(text: string): number | null {
  const m = /^(?:G|GRADE)\s*(\d{1,2})$/.exec(text.trim().toUpperCase());
  return m ? Number(m[1]) : null;
}

/** PP1, PP2 → Pre-Primary; Grade 1–6 → Primary; Grade 7–9 → Junior Secondary; Grade 10–12 → Senior Secondary. */
export function suggestProgramme(g: { code?: string | null; name?: string | null; stage?: string | null }): Programme | null {
  for (const text of [g.code, g.name]) {
    if (!text) continue;
    const t = text.trim().toUpperCase();
    if (/^(PP\s*[12]|PRE-?PRIMARY\s*[12]|PG|PLAY\s*GROUP)$/.test(t)) return "pre_primary";
    const n = gradeNumber(t);
    if (n !== null) return n >= 1 && n <= 6 ? "primary" : n <= 9 ? "junior_secondary" : n <= 12 ? "senior_secondary" : null;
  }
  return (g.stage && STAGE_TO_PROGRAMME[g.stage]) || null;
}

/** All four programmes in the school's chosen order; ones never saved follow in the standard order. */
export function programmeOrder(rows: TenantProgramme[]): Programme[] {
  const saved = [...rows].sort((a, b) => a.display_order - b.display_order).map((r) => r.programme);
  return [...saved, ...PROGRAMMES.filter((p) => !saved.includes(p))];
}

/**
 * Programmes the school offers, in its order. A school that has never saved its programmes
 * is treated as offering every programme its grade levels belong to.
 */
export function offeredProgrammes(rows: TenantProgramme[], grades: Pick<GradeRef, "programme">[]): Programme[] {
  const order = programmeOrder(rows);
  if (!rows.length) {
    const inUse = new Set(grades.map((g) => g.programme).filter(Boolean));
    return order.filter((p) => inUse.has(p));
  }
  const on = new Set(rows.filter((r) => r.is_offered).map((r) => r.programme));
  return order.filter((p) => on.has(p));
}

export type ProgrammeGroup<T> = { programme: Programme | null; items: T[] };

/**
 * Splits items into programme sections. Offered programmes always get a section (even when empty);
 * a programme that is not offered appears only if it still has items, so nothing is hidden;
 * items without a programme come last.
 */
export function groupByProgramme<T>(
  items: T[], programmeOf: (item: T) => Programme | null | undefined, order: Programme[], offered: Programme[],
): ProgrammeGroup<T>[] {
  const groups: ProgrammeGroup<T>[] = [];
  for (const p of order) {
    const mine = items.filter((i) => programmeOf(i) === p);
    if (mine.length || offered.includes(p)) groups.push({ programme: p, items: mine });
  }
  const none = items.filter((i) => !programmeOf(i));
  if (none.length) groups.push({ programme: null, items: none });
  return groups;
}

const norm = (s?: string | null) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Finds the grade level a free-text grade ("Grade 4", "G4") refers to. */
export function gradeFromText(text: string | null | undefined, grades: GradeRef[]): GradeRef | null {
  const t = norm(text);
  if (!t) return null;
  const direct = grades.find((g) => norm(g.name) === t || norm(g.code) === t);
  if (direct) return direct;
  const n = gradeNumber(t);
  if (n === null) return null;
  return grades.find((g) => gradeNumber(g.code ?? "") === n || gradeNumber(g.name ?? "") === n) ?? null;
}

/** A student's programme: from their class's grade level, else from the grade written on their record. */
export function studentProgramme(
  student: { current_class_id?: string | null; grade?: string | null }, classes: ClassRef[], grades: GradeRef[],
): Programme | null {
  const cls = student.current_class_id ? classes.find((c) => c.id === student.current_class_id) : null;
  const viaClass = cls?.grade_level_id ? grades.find((g) => g.id === cls.grade_level_id) : null;
  if (viaClass?.programme) return viaClass.programme;
  return gradeFromText(student.grade, grades)?.programme ?? null;
}

export type ProgrammeCount = { programme: Programme | null; count: number };

/** Student count per programme, in the school's order; students with no programme are counted last. */
export function programmeBreakdown(
  students: { current_class_id?: string | null; grade?: string | null }[], classes: ClassRef[], grades: GradeRef[],
  order: Programme[], offered: Programme[],
): ProgrammeCount[] {
  return groupByProgramme(students, (s) => studentProgramme(s, classes, grades), order, offered)
    .map((g) => ({ programme: g.programme, count: g.items.length }));
}

/** "60 Pre-Primary / 180 Primary / 90 JSS = 330 total" */
export function breakdownText(counts: ProgrammeCount[]): string {
  const total = counts.reduce((a, c) => a + c.count, 0);
  const parts = counts.map((c) => `${c.count} ${c.programme ? PROGRAMME_BADGES[c.programme] : "not in a programme"}`);
  return `${parts.join(" / ")} = ${total} total`;
}

/* ---------------- Reads and saves ---------------- */

export async function fetchTenantProgrammes(tenantId: string): Promise<TenantProgramme[]> {
  const { data, error } = await supabase.from("tenant_programmes")
    .select("programme, is_offered, display_order").eq("tenant_id", tenantId).order("display_order");
  if (error) throw error;
  return (data ?? []) as TenantProgramme[];
}

export async function fetchGradeProgrammes(tenantId: string): Promise<GradeRef[]> {
  const { data, error } = await supabase.from("grade_levels")
    .select("id, code, name, stage, programme, sort_order").eq("tenant_id", tenantId).order("sort_order");
  if (error) throw error;
  return (data ?? []) as GradeRef[];
}

/** Saves the full list in one request: order comes from the position in `ordered`. */
export async function saveTenantProgrammes(tenantId: string, ordered: { programme: Programme; is_offered: boolean }[]): Promise<void> {
  const rows = ordered.map((r, i) => ({ tenant_id: tenantId, programme: r.programme, is_offered: r.is_offered, display_order: i + 1 }));
  const { error } = await supabase.from("tenant_programmes").upsert(rows, { onConflict: "tenant_id,programme" });
  if (error) throw error;
}

export async function setGradeProgramme(gradeId: string, programme: Programme | null): Promise<void> {
  const { error } = await supabase.from("grade_levels").update({ programme }).eq("id", gradeId);
  if (error) throw error;
}

/** Active students of a school with what is needed to derive their programme (read in pages of 1,000). */
export async function fetchActiveStudentRefs(tenantId: string): Promise<{ current_class_id: string | null; grade: string | null }[]> {
  const out: { current_class_id: string | null; grade: string | null }[] = [];
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await supabase.from("students").select("current_class_id, grade")
      .eq("tenant_id", tenantId).eq("enrollment_status", "active").order("id").range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as any[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function fetchClassRefs(tenantId: string): Promise<ClassRef[]> {
  const { data, error } = await supabase.from("classes").select("id, grade_level_id").eq("tenant_id", tenantId);
  if (error) throw error;
  return (data ?? []) as ClassRef[];
}

/** Active students per programme for the dashboard. */
export async function fetchProgrammeBreakdown(tenantId: string): Promise<ProgrammeCount[]> {
  const [students, classes, grades, rows] = await Promise.all([
    fetchActiveStudentRefs(tenantId), fetchClassRefs(tenantId), fetchGradeProgrammes(tenantId), fetchTenantProgrammes(tenantId),
  ]);
  return programmeBreakdown(students, classes, grades, programmeOrder(rows), offeredProgrammes(rows, grades));
}
