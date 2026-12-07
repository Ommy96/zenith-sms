/**
 * KEMIS (Kenya Education Management Information System, formerly NEMIS) readiness.
 * A learner is ready when both a KEMIS UPI and a birth certificate number are on file.
 */
import { supabase } from "@/integrations/supabase/client";

export type KemisStudent = {
  id: string; first_name: string | null; last_name: string | null; admission_number: string | null;
  kemis_upi: string | null; birth_certificate_number: string | null;
  current_class_id: string | null; grade: string | null;
};
export type MissingKind = "UPI" | "Birth Cert" | "Both";
export type MissingRow = { id: string; student: string; admission_number: string; class_name: string; missing: MissingKind; fields: string[] };
export type KemisReadiness = {
  total: number; withUpi: number; withBirthCert: number; withBoth: number;
  upiPct: number; birthCertPct: number; score: number; missing: MissingRow[];
};

const has = (v: string | null | undefined) => !!v && v.trim().length > 0;
const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

/** Counts, percentages and the clean-up list. The readiness score is the share of learners with both. */
export function kemisReadiness(students: KemisStudent[], classNames: Record<string, string> = {}): KemisReadiness {
  let withUpi = 0, withBirthCert = 0, withBoth = 0;
  const missing: MissingRow[] = [];
  for (const s of students) {
    const upi = has(s.kemis_upi), bc = has(s.birth_certificate_number);
    if (upi) withUpi++;
    if (bc) withBirthCert++;
    if (upi && bc) { withBoth++; continue; }
    missing.push({
      id: s.id,
      student: [s.first_name, s.last_name].filter(Boolean).join(" ").trim() || "Unnamed student",
      admission_number: s.admission_number ?? "",
      class_name: (s.current_class_id && classNames[s.current_class_id]) || s.grade || "",
      missing: !upi && !bc ? "Both" : !upi ? "UPI" : "Birth Cert",
      fields: [...(!upi ? ["kemis_upi"] : []), ...(!bc ? ["birth_certificate_number"] : [])],
    });
  }
  missing.sort((a, b) => a.class_name.localeCompare(b.class_name) || a.student.localeCompare(b.student));
  const total = students.length;
  return { total, withUpi, withBirthCert, withBoth, upiPct: pct(withUpi, total), birthCertPct: pct(withBirthCert, total), score: pct(withBoth, total), missing };
}

const cell = (v: string) => {
  // Keep spreadsheets from treating a value as a formula, and quote anything with a comma or quote.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The missing-data list as a CSV that opens directly in Excel (UTF-8 with byte-order mark). */
export function missingCsv(rows: MissingRow[]): string {
  const lines = [["Student", "Admission #", "Class", "What's missing"], ...rows.map((r) => [r.student, r.admission_number, r.class_name, r.missing])];
  return "\uFEFF" + lines.map((l) => l.map(cell).join(",")).join("\r\n");
}

/** Active students of a school, read in pages of 1,000. */
export async function fetchKemisStudents(tenantId: string): Promise<KemisStudent[]> {
  const out: KemisStudent[] = [];
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await supabase.from("students")
      .select("id, first_name, last_name, admission_number, kemis_upi, birth_certificate_number, current_class_id, grade")
      .eq("tenant_id", tenantId).eq("enrollment_status", "active").order("id").range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as KemisStudent[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function fetchClassNames(tenantId: string): Promise<Record<string, string>> {
  const { data, error } = await supabase.from("classes").select("id, name").eq("tenant_id", tenantId);
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((c) => [c.id, c.name]));
}
