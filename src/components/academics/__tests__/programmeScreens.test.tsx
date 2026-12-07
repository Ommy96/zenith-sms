import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

// In-memory tables behind a minimal stand-in for the database client.
const db = vi.hoisted(() => ({ tables: {} as Record<string, any[]>, upserts: [] as any[] }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const c: any = {
      select: () => c, eq: () => c, order: () => c, range: () => c,
      upsert: (rows: any[]) => { db.upserts.push({ table, rows }); return Promise.resolve({ error: null }); },
      then: (resolve: any) => resolve({ data: db.tables[table] ?? [], error: null }),
    };
    return c;
  };
  return { supabase: { from: (t: string) => chain(t) } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ profile: { tenant_id: "karama" } }) }));
const perms = vi.hoisted(() => ({ list: ["classes.manage", "tenant.settings.edit"] }));
vi.mock("@/contexts/TenantContext", () => ({
  useTenant: () => ({ tenant: { id: "karama" }, can: (p: string) => perms.list.includes(p), has_permission: (p: string) => perms.list.includes(p) }),
}));

import { ClassesTab } from "../ClassesTab";
import { ProgrammesSection } from "@/components/settings/ProgrammesSection";

(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
Element.prototype.scrollIntoView ??= () => {};

const GRADES = [
  { id: "pp1", code: "PP1", name: "Pre-Primary 1", sort_order: 1, stage: "pre_primary", programme: "pre_primary" },
  { id: "pp2", code: "PP2", name: "Pre-Primary 2", sort_order: 2, stage: "pre_primary", programme: "pre_primary" },
  { id: "g1", code: "G1", name: "Grade 1", sort_order: 3, stage: "lower_primary", programme: "primary" },
  { id: "g7", code: "G7", name: "Grade 7", sort_order: 9, stage: "junior_secondary", programme: "junior_secondary" },
  { id: "g8", code: "G8", name: "Grade 8", sort_order: 10, stage: "junior_secondary", programme: "junior_secondary" },
  { id: "g9", code: "G9", name: "Grade 9", sort_order: 11, stage: "junior_secondary", programme: "junior_secondary" },
];
const KARAMA_PROGRAMMES = [
  { programme: "pre_primary", is_offered: true, display_order: 1 },
  { programme: "primary", is_offered: true, display_order: 2 },
  { programme: "junior_secondary", is_offered: true, display_order: 3 },
];
const wrap = (ui: React.ReactNode) => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>,
);

afterEach(() => { cleanup(); db.tables = {}; db.upserts = []; perms.list = ["classes.manage", "tenant.settings.edit"]; });

describe("Classes tab", () => {
  it("groups classes into Pre-Primary / Primary / Junior Secondary and keeps unplaced classes visible", async () => {
    db.tables = {
      grade_levels: GRADES, tenant_programmes: KARAMA_PROGRAMMES, staff: [], rooms: [], students: [],
      classes: [
        { id: "c1", name: "PP1", grade_level_id: "pp1", capacity: 40 }, { id: "c2", name: "PP2", grade_level_id: "pp2", capacity: 40 },
        { id: "c3", name: "Grade 1 A", grade_level_id: "g1", capacity: 40 }, { id: "c4", name: "Grade 7", grade_level_id: "g7", capacity: 40 },
        { id: "c5", name: "Form 1 - North", grade_level_id: null, capacity: 40 },
      ],
    };
    wrap(<ClassesTab />);
    const pre = await screen.findByRole("region", { name: "Pre-Primary" });
    await waitFor(() => expect(within(pre).getByText("(2)")).toBeTruthy());
    expect(within(pre).getAllByText(/^PP[12]$/).length).toBeGreaterThanOrEqual(2);
    expect(within(screen.getByRole("region", { name: "Primary" })).getByText("Grade 1 A")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Junior Secondary" })).getByText("(1)")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Senior Secondary" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "No programme yet" })).getByText("Form 1 - North")).toBeTruthy();
  });

  it("adding a class from the Junior Secondary section offers only Grade 7, 8 and 9", async () => {
    db.tables = { grade_levels: GRADES, tenant_programmes: KARAMA_PROGRAMMES, staff: [], rooms: [], students: [], classes: [] };
    wrap(<ClassesTab />);
    const all = () => within(screen.getByLabelText("Grade level")).getAllByRole("option").map((o) => o.textContent);
    fireEvent.click(await screen.findByRole("button", { name: "Add class to Junior Secondary" }));
    await waitFor(() => expect(all()).toEqual(["Grade level…", "Grade 7", "Grade 8", "Grade 9"]));
    expect(screen.getByText("Adding to Junior Secondary")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all grade levels" }));
    expect(all()).toContain("Pre-Primary 1");
  });
});

describe("Settings → School → Programmes offered", () => {
  const checked = () => screen.getAllByRole("checkbox").map((c) => c.getAttribute("aria-checked"));

  it("Karama has Pre-Primary, Primary and Junior Secondary ticked; Senior Secondary can be turned on and saved", async () => {
    db.tables = { grade_levels: GRADES, tenant_programmes: KARAMA_PROGRAMMES };
    wrap(<ProgrammesSection />);
    await waitFor(() => expect(checked()).toEqual(["true", "true", "true", "false"]));
    const items = within(screen.getByRole("list", { name: "Programmes offered" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(items[3]).toContain("Senior Secondary");
    expect(screen.getByRole("button", { name: "Save programmes" })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getAllByRole("checkbox")[3]);
    fireEvent.click(screen.getByRole("button", { name: "Move Senior Secondary up" }));
    fireEvent.click(screen.getByRole("button", { name: "Save programmes" }));
    await waitFor(() => expect(db.upserts).toHaveLength(1));
    expect(db.upserts[0].table).toBe("tenant_programmes");
    expect(db.upserts[0].rows.map((r: any) => [r.programme, r.is_offered, r.display_order])).toEqual([
      ["pre_primary", true, 1], ["primary", true, 2], ["senior_secondary", true, 3], ["junior_secondary", true, 4],
    ]);
  });

  it("someone without the school-settings permission cannot change programmes", async () => {
    perms.list = [];
    db.tables = { grade_levels: GRADES, tenant_programmes: KARAMA_PROGRAMMES };
    wrap(<ProgrammesSection />);
    await waitFor(() => expect(checked()).toEqual(["true", "true", "true", "false"]));
    expect(screen.getAllByRole("checkbox").every((c) => (c as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.queryByRole("button", { name: "Move Primary up" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save programmes" })).toHaveProperty("disabled", true);
  });
});
