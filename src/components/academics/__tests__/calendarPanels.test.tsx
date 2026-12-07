import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/academicCalendar", async (orig) => ({
  ...(await orig<typeof import("@/lib/academicCalendar")>()),
  fetchYears: vi.fn(), fetchTerms: vi.fn(), fetchGradeLevels: vi.fn(), fetchCalendarDefaults: vi.fn(),
  createYear: vi.fn(), updateYear: vi.fn(), setCurrentYear: vi.fn(), setCurrentTerm: vi.fn(),
  createTerms: vi.fn(), addHalfTermBreaks: vi.fn(), updateTermDates: vi.fn(), deleteYear: vi.fn(),
}));

import { toast } from "sonner";
import * as cal from "@/lib/academicCalendar";
import { AcademicYearPanel } from "../AcademicYearPanel";
import { TermsPanel } from "../TermsPanel";

// jsdom has no ResizeObserver; the ticked checkbox needs one.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const m = cal as unknown as Record<string, ReturnType<typeof vi.fn>>;
const d = (level: string, n: number, s: string, e: string, hs: string | null = null, he: string | null = null) => ({
  id: `${level}-${n}`, country_code: "KE", year: 2027, level, term_number: n, start_date: s, end_date: e,
  half_term_start: hs, half_term_end: he, source: "MoE", is_verified: false,
});
const DEFAULTS = [
  d("pre_primary_primary_junior", 1, "2027-01-04", "2027-04-09", "2027-02-19", "2027-02-28"),
  d("pre_primary_primary_junior", 2, "2027-05-03", "2027-07-30", "2027-06-09", "2027-06-20"),
  d("pre_primary_primary_junior", 3, "2027-08-30", "2027-11-05"),
  d("senior_secondary", 1, "2027-01-04", "2027-04-02", "2027-02-19", "2027-02-28"),
  d("senior_secondary", 2, "2027-05-03", "2027-07-30", "2027-06-09", "2027-06-20"),
  d("senior_secondary", 3, "2027-08-30", "2027-11-05"),
];
// Karama Academy as it is in the database today.
const KARAMA_YEARS = [
  { id: "y27", name: "2027", start_date: "2027-01-04", end_date: "2027-12-17", is_current: true },
  { id: "y26", name: "2026", start_date: "2026-01-05", end_date: "2026-11-27", is_current: false },
];
const KARAMA_TERMS = [
  { id: "a", academic_year_id: "y26", name: "Term 1", term_number: 1, start_date: "2026-01-05", end_date: "2026-04-03", is_current: false },
  { id: "b", academic_year_id: "y26", name: "Term 2", term_number: 2, start_date: "2026-05-04", end_date: "2026-08-07", is_current: false },
  { id: "c", academic_year_id: "y26", name: "Term 3", term_number: 3, start_date: "2026-09-07", end_date: "2026-11-27", is_current: true },
];
const KARAMA_GRADES = [{ stage: "pre_primary", code: "PP1" }, { stage: "junior_secondary", code: "G9" }, { stage: "other", code: "PG" }];

function setup(years: any[], terms: any[], grades: any[]) {
  m.fetchYears.mockResolvedValue(years); m.fetchTerms.mockResolvedValue(terms);
  m.fetchGradeLevels.mockResolvedValue(grades); m.fetchCalendarDefaults.mockResolvedValue(DEFAULTS);
}
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const val = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 11, 6, 12)); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });

describe("Academic year step", () => {
  it("7a: Karama — recognises 2027, offers Continue to terms, no error", async () => {
    setup(KARAMA_YEARS, KARAMA_TERMS, KARAMA_GRADES);
    const onContinue = vi.fn();
    wrap(<AcademicYearPanel tenantId="karama" onContinue={onContinue} />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue to terms" }));
    expect(onContinue).toHaveBeenCalled();
    expect(screen.getByText(/4 Jan – 17 Dec 2027/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create year" })).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("7b: typing 2027 shows the inline message and never reaches the database", async () => {
    setup(KARAMA_YEARS, KARAMA_TERMS, KARAMA_GRADES);
    wrap(<AcademicYearPanel tenantId="karama" onContinue={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add another year/ }));
    expect(val("Name")).toBe("2028");
    expect(val("Start date")).toBe(""); // no 2028 calendar: not guessed
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "2027" } });
    expect(screen.getByText("2027 already exists for this school (4 Jan – 17 Dec 2027). Edit it instead?")).toBeTruthy();
    fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
    expect(m.createYear).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByText("Edit 2027")).toBeTruthy();
    expect(val("End date")).toBe("2027-12-17");
  });

  it("set as current is one update", async () => {
    setup(KARAMA_YEARS, KARAMA_TERMS, KARAMA_GRADES);
    m.setCurrentYear.mockResolvedValue(undefined);
    wrap(<AcademicYearPanel tenantId="karama" />);
    fireEvent.click(await screen.findByRole("button", { name: "Set 2026 as current" }));
    await waitFor(() => expect(m.setCurrentYear).toHaveBeenCalledWith("y26"));
    expect(m.setCurrentYear).toHaveBeenCalledTimes(1);
  });

  it("7g: a new school in December is offered 2027 and can create it", async () => {
    setup([], [], []);
    m.createYear.mockResolvedValue(undefined);
    wrap(<AcademicYearPanel tenantId="second" onContinue={vi.fn()} />);
    await screen.findByRole("button", { name: "Create year" });
    expect(val("Name")).toBe("2027");
    expect(val("Start date")).toBe("2027-01-04");
    expect(val("End date")).toBe("2027-11-05");
    fireEvent.click(screen.getByRole("button", { name: "Create year" }));
    await waitFor(() => expect(m.createYear).toHaveBeenCalledWith("second", expect.objectContaining({ name: "2027", is_current: true })));
  });
});

describe("Terms step", () => {
  it("7c/7d/7e: Karama 2027 — Ministry 2027 dates, editable, note shown, bad dates caught in the form", async () => {
    setup(KARAMA_YEARS, KARAMA_TERMS, KARAMA_GRADES);
    m.createTerms.mockResolvedValue([]);
    wrap(<TermsPanel tenantId="karama" />);
    expect(await screen.findByLabelText("Creating terms for 2027")).toBeTruthy();
    await waitFor(() => expect(val("Term 1 start date")).toBe("2027-01-04"));
    expect(val("Term 1 end date")).toBe("2027-04-09");
    expect(val("Term 2 start date")).toBe("2027-05-03");
    expect(val("Term 3 end date")).toBe("2027-11-05");
    expect(screen.getByText("Dates from the Ministry of Education 2027 calendar as reported. Check them against the official circular before saving.")).toBeTruthy();
    expect(screen.getByText("Add the half-term breaks to the school calendar")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Term 1", pressed: true })).toBeTruthy(); // December holiday → Term 1

    fireEvent.change(screen.getByLabelText("Term 2 start date"), { target: { value: "2027-03-01" } });
    expect(screen.getByText("This term overlaps Term 1 (4 Jan 2027 to 9 Apr 2027).")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create terms" }));
    expect(m.createTerms).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Term 2 start date"), { target: { value: "2027-05-03" } });
    fireEvent.change(screen.getByLabelText("Term 3 end date"), { target: { value: "2027-12-20" } });
    expect(screen.getByText("Term dates must fall inside the 2027 academic year (4 Jan 2027 to 17 Dec 2027).")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Term 3 end date"), { target: { value: "2027-11-12" } });
    fireEvent.click(screen.getByRole("button", { name: "Create terms" }));
    await waitFor(() => expect(m.createTerms).toHaveBeenCalledTimes(1));
    const rows = m.createTerms.mock.calls[0][2];
    expect(m.createTerms.mock.calls[0][1]).toBe("y27");
    expect(rows.map((r: any) => [r.start_date, r.end_date, r.is_current])).toEqual([
      ["2027-01-04", "2027-04-09", true], ["2027-05-03", "2027-07-30", false], ["2027-08-30", "2027-11-12", false],
    ]);
  });

  it("7h: a year with no Ministry calendar shows empty inputs and the note", async () => {
    setup([{ id: "y28", name: "2028", start_date: "2028-01-03", end_date: "2028-12-15", is_current: true }], [], KARAMA_GRADES);
    wrap(<TermsPanel tenantId="second" />);
    expect(await screen.findByText("We don't have the Ministry calendar for 2028 yet. Enter your term dates.")).toBeTruthy();
    expect(val("Term 1 start date")).toBe("");
    expect(val("Term 3 end date")).toBe("");
  });

  it("a school with both junior and senior grades is asked which calendar to use", async () => {
    setup([KARAMA_YEARS[0]], [], [...KARAMA_GRADES, { stage: "senior_secondary", code: "G10" }]);
    wrap(<TermsPanel tenantId="both" />);
    const pick = await screen.findByLabelText("Which Ministry calendar does your school follow?");
    expect(val("Term 1 end date")).toBe("");
    fireEvent.change(pick, { target: { value: "senior_secondary" } });
    await waitFor(() => expect(val("Term 1 end date")).toBe("2027-04-02"));
  });
});
