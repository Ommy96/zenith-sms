import { supabase } from "@/integrations/supabase/client";

/** One row of student_guardians, with the child's name. */
export interface GuardianLink {
  student_id: string;
  guardian_id: string;
  student_name?: string | null;
}

export interface GuardianDeleteImpact {
  childCount: number;
  /** Children who would be left with no linked guardian. */
  orphaned: string[];
}

/**
 * What deleting a guardian does to their children.
 * `links` must hold every guardian link of the guardian's children (not only this guardian's).
 */
export function guardianDeleteImpact(guardianId: string, links: GuardianLink[]): GuardianDeleteImpact {
  const mine = links.filter((l) => l.guardian_id === guardianId);
  const children = new Map<string, string>();
  mine.forEach((l) => children.set(l.student_id, l.student_name?.trim() || "A child"));
  const orphaned: string[] = [];
  children.forEach((name, studentId) => {
    const others = links.some((l) => l.student_id === studentId && l.guardian_id !== guardianId);
    if (!others) orphaned.push(name);
  });
  return { childCount: children.size, orphaned };
}

export function guardianDeleteMessage(name: string, childCount: number): string {
  return `Delete ${name}? This will unlink them from ${childCount} ${childCount === 1 ? "child" : "children"} but will not delete the children's records.`;
}

export function orphanWarnings(orphaned: string[]): string[] {
  return orphaned.map((child) => `Warning: ${child} will have no linked guardian after this.`);
}

export async function fetchGuardianDeleteImpact(tenantId: string, guardianId: string): Promise<GuardianDeleteImpact> {
  const own = await supabase.from("student_guardians")
    .select("student_id,guardian_id,students(first_name,last_name)")
    .eq("tenant_id", tenantId).eq("guardian_id", guardianId);
  if (own.error) throw own.error;
  const ids = Array.from(new Set((own.data ?? []).map((l: any) => l.student_id)));
  if (!ids.length) return { childCount: 0, orphaned: [] };
  const all = await supabase.from("student_guardians")
    .select("student_id,guardian_id,students(first_name,last_name)")
    .eq("tenant_id", tenantId).in("student_id", ids);
  if (all.error) throw all.error;
  const links: GuardianLink[] = (all.data ?? []).map((l: any) => ({
    student_id: l.student_id, guardian_id: l.guardian_id,
    student_name: l.students ? `${l.students.first_name ?? ""} ${l.students.last_name ?? ""}` : null,
  }));
  return guardianDeleteImpact(guardianId, links);
}

/** Plain sentence for a refused delete: the database's own sentence, or a permission message. */
export function deleteErrorMessage(error: any, what: string): string {
  const msg: string = error?.message ?? "";
  if (error?.code === "42501" || /permission/i.test(msg)) return `You do not have permission to delete ${what}.`;
  return msg || `Could not delete. Please try again.`;
}

async function callDelete(fn: string, args: Record<string, string>) {
  const { data, error } = await (supabase as any).rpc(fn, args);
  if (error) throw error;
  return data as Record<string, unknown> | null;
}

export const deleteGuardian = (id: string) => callDelete("delete_guardian", { p_guardian_id: id });
export const deleteStudent = (id: string) => callDelete("delete_student", { p_student_id: id });
export const deleteStaff = (id: string) => callDelete("delete_staff", { p_staff_id: id });
