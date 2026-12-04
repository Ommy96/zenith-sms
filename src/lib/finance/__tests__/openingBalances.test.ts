import { describe, expect, it } from "vitest";
import {
  buildOpeningBalanceTemplate, openingBalanceFirst, openingBalanceOutstanding, readOpeningBalanceCsv, validateOpeningBalances,
} from "../openingBalances";

const students = [
  { id: "s1", admission_number: "ADM-1000", name: "Amani Lwanga" },
  { id: "s2", admission_number: "ADM-1001", name: "Brian Diallo" },
  { id: "s3", admission_number: "ADM-1002", name: "Cynthia Lwanga" },
];
const today = "2026-12-02";
const csv = (body: string) => readOpeningBalanceCsv(`admission_number,opening_balance_amount,as_of_date,notes\n${body}`);

describe("opening balance upload", () => {
  it("creates invoices for the two non-zero rows and skips the KES 0 row with a message", () => {
    const { valid, problems } = validateOpeningBalances(
      csv('ADM-1000,5000,2026-12-02,\nADM-1001,"12,500",2026-12-02,2026 Term 3 arrears\nADM-1002,0,2026-12-02,'), students, new Set(), today);
    expect(valid.map((v) => [v.student_id, v.amount])).toEqual([["s1", 5000], ["s2", 12500]]);
    expect(valid[1].notes).toBe("2026 Term 3 arrears");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ line: 4, admission_number: "ADM-1002", skipped: true });
    expect(problems[0].reason).toMatch(/zero/i);
  });

  it("rejects unknown admission numbers, negative amounts and bad or future dates", () => {
    const { valid, problems } = validateOpeningBalances(
      csv("NOPE-1,100,2026-12-01,\nADM-1000,-50,2026-12-01,\nADM-1001,100,31/02/2026,\nADM-1002,100,2026-12-03,"), students, new Set(), today);
    expect(valid).toHaveLength(0);
    expect(problems.map((p) => p.reason)).toEqual([
      "No student has this admission number", "Amount must be more than zero",
      "Date is not valid — use YYYY-MM-DD", "Date cannot be in the future",
    ]);
  });

  it("allows one opening balance per student", () => {
    const { valid, problems } = validateOpeningBalances(csv("ADM-1000,100,,\nadm-1000,200,,\nADM-1001,300,,"), students, new Set(["s2"]), today);
    expect(valid).toHaveLength(1);
    expect(valid[0]).toMatchObject({ student_id: "s1", amount: 100, as_of_date: today });
    expect(problems.map((p) => p.reason)).toEqual(["This student appears more than once", "This student already has an opening balance"]);
  });

  it("refuses a file without the required columns", () => {
    expect(() => readOpeningBalanceCsv("name,amount\nA,1")).toThrow(/admission_number/);
  });

  it("produces a template that uploads cleanly with nothing to create", () => {
    const template = buildOpeningBalanceTemplate(["ADM-1000", "ADM-1001"], today);
    expect(template.split("\r\n")[0]).toBe("admission_number,opening_balance_amount,as_of_date,notes");
    const { valid, problems } = validateOpeningBalances(readOpeningBalanceCsv(template), students, new Set(), today);
    expect(valid).toHaveLength(0);
    expect(problems.every((p) => p.skipped)).toBe(true);
  });
});

describe("opening balance reporting", () => {
  const invoices = [
    { id: "a", is_opening_balance: false, balance: 3000, status: "issued" },
    { id: "b", is_opening_balance: true, balance: 12500, status: "overdue" },
    { id: "c", is_opening_balance: true, balance: 5000, status: "cancelled" },
    { id: "d", is_opening_balance: true, balance: 2000, status: "partial" },
  ];
  it("totals only live brought-forward balances", () => {
    expect(openingBalanceOutstanding(invoices)).toBe(14500);
  });
  it("lists brought-forward invoices first and keeps the rest in order", () => {
    expect(openingBalanceFirst(invoices).map((i) => i.id)).toEqual(["b", "c", "d", "a"]);
  });
});
