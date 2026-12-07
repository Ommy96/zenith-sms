import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { kemisReadiness, missingCsv, type KemisStudent } from "@/lib/kemis";
import { examApplies, getStudentGovIdFields, learnerLevel } from "@/lib/sis/countryFields";

const s = (id: string, upi: string | null, bc: string | null, extra: Partial<KemisStudent> = {}): KemisStudent => ({
  id, first_name: `First${id}`, last_name: `Last${id}`, admission_number: `2027-000${id}`,
  kemis_upi: upi, birth_certificate_number: bc, current_class_id: null, grade: "Grade 4", ...extra,
});

describe("KEMIS readiness", () => {
  it("matches the brief's example: 330 students, 240 UPI, 280 birth cert, 220 both → 67%", () => {
    const students = [
      ...Array.from({ length: 220 }, (_, i) => s(`b${i}`, "ABC123", "BC1")),
      ...Array.from({ length: 20 }, (_, i) => s(`u${i}`, "ABC123", null)),
      ...Array.from({ length: 60 }, (_, i) => s(`c${i}`, null, "BC1")),
      ...Array.from({ length: 30 }, (_, i) => s(`n${i}`, null, null)),
    ];
    const r = kemisReadiness(students);
    expect([r.total, r.withUpi, r.withBirthCert, r.withBoth]).toEqual([330, 240, 280, 220]);
    expect([r.upiPct, r.birthCertPct, r.score]).toEqual([73, 85, 67]);
    expect(r.missing).toHaveLength(110);
  });
  it("says what each student is missing, and blank text counts as missing", () => {
    const r = kemisReadiness([s("1", null, "BC"), s("2", "ABC123", "  "), s("3", "", null), s("4", "ABC123", "BC")]);
    expect(r.missing.map((m) => [m.id, m.missing, m.fields])).toEqual([
      ["1", "UPI", ["kemis_upi"]], ["2", "Birth Cert", ["birth_certificate_number"]], ["3", "Both", ["kemis_upi", "birth_certificate_number"]],
    ]);
  });
  it("adding a UPI to a student who has a birth certificate raises the ready count by 1", () => {
    const before = kemisReadiness([s("1", null, "BC"), s("2", null, null)]);
    const after = kemisReadiness([s("1", "ABC123", "BC"), s("2", null, null)]);
    expect(after.withBoth).toBe(before.withBoth + 1);
    expect(after.withUpi).toBe(before.withUpi + 1);
  });
  it("Karama today: 15 active students, none with a UPI or birth certificate → 0%", () => {
    const r = kemisReadiness(Array.from({ length: 15 }, (_, i) => s(String(i), null, null)));
    expect([r.total, r.withUpi, r.withBirthCert, r.withBoth, r.score, r.missing.length]).toEqual([15, 0, 0, 0, 0, 15]);
  });
  it("exports Student, Admission #, Class, What's missing", () => {
    const csv = missingCsv(kemisReadiness([s("1", null, "BC", { first_name: "Achieng", last_name: "Otieno, Jr", current_class_id: "c1" })], { c1: "Grade 4 - Blue" }).missing);
    expect(csv.replace("\uFEFF", "").split("\r\n")).toEqual([
      "Student,Admission #,Class,What's missing", '"Achieng Otieno, Jr",2027-0001,Grade 4 - Blue,UPI',
    ]);
  });
});

describe("Government IDs on a Kenyan student", () => {
  const labels = (grade: string | null, values: Record<string, any> = {}) => getStudentGovIdFields("KE", { grade, values }).map((f) => f.label);
  it("has KEMIS UPI and no KCPE or NEMIS field at any grade", () => {
    for (const g of ["Grade 4", "Grade 6", "Grade 9", "Grade 12", "Form 4", null]) {
      expect(labels(g)).toContain("KEMIS UPI");
      expect(labels(g).join(" ")).not.toMatch(/KCPE|NEMIS/);
    }
  });
  it("KPSEA shows from Grade 6 upwards", () => {
    expect(labels("Grade 5")).not.toContain("KPSEA Index No.");
    for (const g of ["Grade 6", "Grade 9", "G12"]) expect(labels(g)).toContain("KPSEA Index No.");
  });
  it("KJSEA shows for Grade 9 only", () => {
    expect(labels("Grade 9")).toContain("KJSEA Index No.");
    for (const g of ["Grade 8", "Grade 10", "Grade 12"]) expect(labels(g)).not.toContain("KJSEA Index No.");
  });
  it("KCSE shows for Grade 12 and Form 4 only", () => {
    expect(labels("Grade 12")).toContain("KCSE Index No.");
    expect(labels("Form 4")).toContain("KCSE Index No.");
    for (const g of ["Grade 11", "Form 3", "Grade 9"]) expect(labels(g)).not.toContain("KCSE Index No.");
  });
  it("8-4-4 learners are never offered KPSEA or KJSEA", () => {
    expect(examApplies("kpsea", learnerLevel("Form 1"))).toBe(false);
    expect(examApplies("kjsea", learnerLevel("Form 1"))).toBe(false);
  });
  it("never hides a number that is already saved", () => {
    expect(labels("Grade 10", { kjsea_index_number: "12345678901" })).toContain("KJSEA Index No.");
  });
});
