import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  calendarErrorMessage, detectLevel, halfTermDates, proposeYearName, suggestYearDates,
  termContaining, validateTerms, validateYear, type AcademicYear, type CalendarDefault, type Term,
} from "@/lib/academicCalendar";

const def = (level: CalendarDefault["level"], n: number, s: string, e: string): CalendarDefault => ({
  id: `${level}-${n}`, country_code: "KE", year: 2027, level, term_number: n, start_date: s, end_date: e,
  half_term_start: null, half_term_end: null, source: null, is_verified: false,
});
const DEFAULTS = [
  def("pre_primary_primary_junior", 1, "2027-01-04", "2027-04-09"),
  def("pre_primary_primary_junior", 2, "2027-05-03", "2027-07-30"),
  def("pre_primary_primary_junior", 3, "2027-08-30", "2027-11-05"),
  def("senior_secondary", 1, "2027-01-04", "2027-04-02"),
  def("senior_secondary", 2, "2027-05-03", "2027-07-30"),
  def("senior_secondary", 3, "2027-08-30", "2027-11-05"),
];
const Y2027 = { id: "y27", name: "2027", start_date: "2027-01-04", end_date: "2027-12-17", is_current: true } as AcademicYear;
const Y2026 = { id: "y26", name: "2026", start_date: "2026-01-05", end_date: "2026-11-27", is_current: false } as AcademicYear;
const t = (n: number, s: string, e: string) => ({ term_number: n, name: `Term ${n}`, start_date: s, end_date: e });

describe("new year default", () => {
  it("a school with no years is offered next year in December, this year otherwise", () => {
    expect(proposeYearName([], new Date(2026, 11, 6))).toBe("2027");
    expect(proposeYearName([], new Date(2026, 5, 1))).toBe("2026");
  });
  it("a school with years is offered the latest year + 1", () => {
    expect(proposeYearName([Y2026, Y2027], new Date(2026, 11, 6))).toBe("2028");
  });
  it("year dates come from Term 1 opening and Term 3 closing, and are not guessed when unknown", () => {
    expect(suggestYearDates(DEFAULTS, 2027, "pre_primary_primary_junior")).toEqual({ start_date: "2027-01-04", end_date: "2027-11-05" });
    expect(suggestYearDates(DEFAULTS, 2028, "pre_primary_primary_junior")).toBeNull();
  });
});

describe("which Ministry calendar", () => {
  it("PP1–Grade 9 uses the primary/junior calendar, Grade 10–12 the senior one, both means ask", () => {
    const junior = [{ stage: "pre_primary", code: "PP1" }, { stage: "junior_secondary", code: "G9" }, { stage: "other", code: "PG" }];
    const senior = [{ stage: "senior_secondary", code: "G10" }];
    expect(detectLevel(junior)).toBe("pre_primary_primary_junior");
    expect(detectLevel(senior)).toBe("senior_secondary");
    expect(detectLevel([...junior, ...senior])).toBe("both");
    expect(detectLevel([])).toBeNull();
  });
});

describe("term rules", () => {
  it("accepts the Ministry 2027 dates", () => {
    expect(validateTerms(Y2027, DEFAULTS.slice(0, 3).map((d) => t(d.term_number, d.start_date, d.end_date)), [])).toEqual({});
  });
  it("refuses 2026 dates on the 2027 year", () => {
    const e = validateTerms(Y2027, [t(1, "2026-01-06", "2026-04-04")], []);
    expect(e[1].start_date).toBe("Term dates must fall inside the 2027 academic year (4 Jan 2027 to 17 Dec 2027).");
  });
  it("refuses a Term 2 that starts inside Term 1", () => {
    const e = validateTerms(Y2027, [t(1, "2027-01-04", "2027-04-09"), t(2, "2027-03-01", "2027-07-30")], []);
    expect(e[2].start_date).toBe("This term overlaps Term 1 (4 Jan 2027 to 9 Apr 2027).");
  });
  it("refuses a Term 2 dated before Term 1", () => {
    const e = validateTerms(Y2027, [t(2, "2027-01-04", "2027-02-01")], [t(1, "2027-03-01", "2027-04-09")]);
    expect(e[2].start_date).toBe("Term 2 cannot start before Term 1 ends (9 Apr 2027).");
  });
});

describe("year rules", () => {
  it("refuses a year that overlaps another year of the school", () => {
    const e = validateYear({ name: "2027B", start_date: "2027-06-01", end_date: "2028-01-10" }, [Y2026, Y2027], []);
    expect(e.start_date).toBe("These dates overlap the 2027 academic year (4 Jan 2027 to 17 Dec 2027).");
  });
  it("refuses an edit that would leave a term outside the year, naming the term", () => {
    const term = { id: "t3", academic_year_id: "y27", ...t(3, "2027-08-30", "2027-11-05"), is_current: false } as Term;
    const e = validateYear({ name: "2027", start_date: "2027-01-04", end_date: "2027-10-01" }, [Y2026, Y2027], [term], "y27");
    expect(e.end_date).toBe("Term 3 (30 Aug 2027 to 5 Nov 2027) would fall outside this academic year. Change the term dates first.");
  });
});

describe("current term and half term", () => {
  it("picks the term containing today, or none during the holiday", () => {
    const terms = [t(1, "2027-01-04", "2027-04-09"), t(2, "2027-05-03", "2027-07-30")];
    expect(termContaining(terms, "2027-06-01")).toBe(2);
    expect(termContaining(terms, "2026-12-06")).toBeNull();
  });
  it("lists every day of a half-term break", () => {
    const days = halfTermDates("2027-02-19", "2027-02-28");
    expect(days).toHaveLength(10);
    expect(days[0]).toBe("2027-02-19");
    expect(days[9]).toBe("2027-02-28");
  });
});

describe("plain-language errors", () => {
  it("never shows a constraint name", () => {
    expect(calendarErrorMessage({ code: "23505", message: 'duplicate key value violates unique constraint "uniq_academic_year_name"' })).toBe("A year with this name already exists.");
    expect(calendarErrorMessage({ code: "23505", message: 'duplicate key value violates unique constraint "uniq_current_academic_year"' })).toBe("Another year is already current.");
    expect(calendarErrorMessage({ code: "23514", message: 'violates check constraint "academic_years_date_chk"' })).toBe("The end date must be after the start date.");
    expect(calendarErrorMessage({ code: "XX000", message: "something_internal_idx broke" })).toBe("We couldn't save that. Please try again.");
  });
  it("shows the database's own calendar messages word for word", () => {
    const m = "This term overlaps Term 1 (4 Jan 2027 to 9 Apr 2027).";
    expect(calendarErrorMessage({ code: "P0001", message: m })).toBe(m);
  });
});
