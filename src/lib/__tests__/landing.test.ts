import { describe, expect, it } from "vitest";
import { landingPath, remainingText, showSetupBanner, WEEK_MS } from "@/lib/landing";
import { guardianDeleteImpact, guardianDeleteMessage, orphanWarnings, deleteErrorMessage } from "@/lib/sis/deletion";

const now = Date.UTC(2026, 11, 7);
const day = 24 * 60 * 60 * 1000;

describe("landing after sign-in", () => {
  it("sends a new school under 50% with no session in the last 7 days to setup", () => {
    expect(landingPath({ percent: 36, lastSessionAt: null, now })).toBe("/setup");
    expect(landingPath({ percent: 36, lastSessionAt: now - 8 * day, now })).toBe("/setup");
  });
  it("sends a mostly complete school to the dashboard even on a first session", () => {
    expect(landingPath({ percent: 87, lastSessionAt: null, now })).toBe("/app");
    expect(landingPath({ percent: 50, lastSessionAt: null, now })).toBe("/app");
  });
  it("sends a returning admin under 50% to the dashboard", () => {
    expect(landingPath({ percent: 36, lastSessionAt: now - 2 * day, now })).toBe("/app");
  });
});

describe("dashboard setup banner", () => {
  it("shows only below 100%", () => {
    expect(showSetupBanner({ percent: 87, dismissedAt: null, now })).toBe(true);
    expect(showSetupBanner({ percent: 100, dismissedAt: null, now })).toBe(false);
  });
  it("stays hidden for 7 days after dismissal, then returns", () => {
    expect(showSetupBanner({ percent: 87, dismissedAt: now - 6 * day, now })).toBe(false);
    expect(showSetupBanner({ percent: 87, dismissedAt: now - WEEK_MS, now })).toBe(true);
  });
  it("names what is left", () => {
    expect(remainingText(["Communications"])).toBe("Communications still needs attention.");
    expect(remainingText(["Add staff", "Fee structure", "Communications"])).toBe("Add staff, Fee structure and Communications still need attention.");
  });
});

describe("deleting a guardian", () => {
  const links = [
    { student_id: "s1", guardian_id: "g1", student_name: "Brian Otieno" },
    { student_id: "s2", guardian_id: "g1", student_name: "Mercy Tsuma" },
    { student_id: "s2", guardian_id: "g2", student_name: "Mercy Tsuma" },
  ];
  it("counts children and warns only about those left with no guardian", () => {
    const impact = guardianDeleteImpact("g1", links);
    expect(impact.childCount).toBe(2);
    expect(impact.orphaned).toEqual(["Brian Otieno"]);
    expect(orphanWarnings(impact.orphaned)).toEqual(["Warning: Brian Otieno will have no linked guardian after this."]);
  });
  it("words the confirmation as asked", () => {
    expect(guardianDeleteMessage("Edwin Sifuna", 2)).toBe("Delete Edwin Sifuna? This will unlink them from 2 children but will not delete the children's records.");
    expect(guardianDeleteImpact("g9", links)).toEqual({ childCount: 0, orphaned: [] });
  });
  it("turns a refused delete into a permission message", () => {
    expect(deleteErrorMessage({ code: "42501", message: "x" }, "guardians")).toBe("You do not have permission to delete guardians.");
  });
});
