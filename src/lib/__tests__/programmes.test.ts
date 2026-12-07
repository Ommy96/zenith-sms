import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  breakdownText, groupByProgramme, offeredProgrammes, programmeBreakdown, programmeOrder,
  studentProgramme, suggestProgramme, type GradeRef, type TenantProgramme,
} from "@/lib/programmes";

const GRADES: GradeRef[] = [
  { id: "pp1", code: "PP1", name: "Pre-Primary 1", programme: "pre_primary" },
  { id: "g4", code: "G4", name: "Grade 4", programme: "primary" },
  { id: "g7", code: "G7", name: "Grade 7", programme: "junior_secondary" },
];
const KARAMA: TenantProgramme[] = [
  { programme: "pre_primary", is_offered: true, display_order: 1 },
  { programme: "primary", is_offered: true, display_order: 2 },
  { programme: "junior_secondary", is_offered: true, display_order: 3 },
];

describe("which programme a grade level belongs to", () => {
  it("PP1, PP2 → Pre-Primary", () => {
    expect(suggestProgramme({ code: "PP1" })).toBe("pre_primary");
    expect(suggestProgramme({ code: "PP2" })).toBe("pre_primary");
  });
  it("Grade 1–6 → Primary", () => {
    for (const n of [1, 2, 3, 4, 5, 6]) expect(suggestProgramme({ code: `G${n}` })).toBe("primary");
    expect(suggestProgramme({ name: "Grade 6" })).toBe("primary");
  });
  it("Grade 7–9 → Junior Secondary", () => {
    for (const n of [7, 8, 9]) expect(suggestProgramme({ code: `G${n}` })).toBe("junior_secondary");
  });
  it("Grade 10–12 → Senior Secondary", () => {
    for (const n of [10, 11, 12]) expect(suggestProgramme({ code: `G${n}` })).toBe("senior_secondary");
  });
  it("does not guess for a grade it does not recognise", () => {
    expect(suggestProgramme({ code: "F1", name: "Form 1" })).toBeNull();
  });
});

describe("programmes offered and their order", () => {
  it("Karama offers Pre-Primary, Primary and Junior Secondary, not Senior Secondary", () => {
    expect(offeredProgrammes(KARAMA, GRADES)).toEqual(["pre_primary", "primary", "junior_secondary"]);
  });
  it("turning Senior Secondary on adds it, turning it off removes it", () => {
    const on = [...KARAMA, { programme: "senior_secondary" as const, is_offered: true, display_order: 4 }];
    expect(offeredProgrammes(on, GRADES)).toContain("senior_secondary");
    const off = [...KARAMA, { programme: "senior_secondary" as const, is_offered: false, display_order: 4 }];
    expect(offeredProgrammes(off, GRADES)).not.toContain("senior_secondary");
  });
  it("follows the order the admin saved", () => {
    const reordered = [{ ...KARAMA[2], display_order: 1 }, { ...KARAMA[0], display_order: 2 }, { ...KARAMA[1], display_order: 3 }];
    expect(programmeOrder(reordered)).toEqual(["junior_secondary", "pre_primary", "primary", "senior_secondary"]);
  });
  it("a school that never saved programmes offers the ones its grade levels use", () => {
    expect(offeredProgrammes([], [{ programme: "primary" }, { programme: null }])).toEqual(["primary"]);
  });
});

describe("grouping", () => {
  const order = programmeOrder(KARAMA), offered = offeredProgrammes(KARAMA, GRADES);
  it("gives every offered programme a section, and puts items without a programme last", () => {
    const classes = [{ name: "Grade 7 A", p: "junior_secondary" as const }, { name: "Form 1 - North", p: null }];
    const g = groupByProgramme(classes, (c) => c.p, order, offered);
    expect(g.map((x) => [x.programme, x.items.length])).toEqual([["pre_primary", 0], ["primary", 0], ["junior_secondary", 1], [null, 1]]);
  });
  it("still shows a programme that is switched off while it has items", () => {
    const g = groupByProgramme([{ p: "senior_secondary" as const }], (c) => c.p, order, offered);
    expect(g.find((x) => x.programme === "senior_secondary")?.items).toHaveLength(1);
  });
});

describe("a student's programme is derived from their grade", () => {
  const classes = [{ id: "c7", grade_level_id: "g7" }, { id: "cX", grade_level_id: null }];
  it("uses the class's grade level", () => {
    expect(studentProgramme({ current_class_id: "c7", grade: "Grade 4" }, classes, GRADES)).toBe("junior_secondary");
  });
  it("falls back to the grade written on the student", () => {
    expect(studentProgramme({ current_class_id: null, grade: "Grade 4" }, classes, GRADES)).toBe("primary");
    expect(studentProgramme({ current_class_id: "cX", grade: "G7" }, classes, GRADES)).toBe("junior_secondary");
  });
  it("has no programme when the grade is not one of the school's grade levels", () => {
    expect(studentProgramme({ current_class_id: null, grade: "Form 1" }, classes, GRADES)).toBeNull();
  });
  it("breaks active students down by programme with a total", () => {
    const students = [{ grade: "Grade 4" }, { grade: "Grade 4" }, { grade: "Grade 7" }, { grade: "Form 3" }];
    const counts = programmeBreakdown(students, classes, GRADES, programmeOrder(KARAMA), offeredProgrammes(KARAMA, GRADES));
    expect(breakdownText(counts)).toBe("0 Pre-Primary / 2 Primary / 1 JSS / 1 not in a programme = 4 total");
  });
});
