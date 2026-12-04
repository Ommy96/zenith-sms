/** Opening balances (brought forward): CSV parsing and row validation. Pure logic, no network. */

export const OB_CSV_HEADERS = ["admission_number", "opening_balance_amount", "as_of_date", "notes"] as const;

export interface ObStudent { id: string; admission_number: string | null; name: string }
export interface ObInputRow { line: number; admission_number: string; amount: string; as_of_date: string; notes: string }
export interface ObValidRow { line: number; student_id: string; admission_number: string; name: string; amount: number; as_of_date: string; notes: string | null }
export interface ObProblem { line: number; admission_number: string; reason: string; skipped?: boolean }

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Template with one line per student still needing an opening balance; blank amounts are skipped on upload. */
export function buildOpeningBalanceTemplate(admissionNumbers: string[], today: string): string {
  const lines = [OB_CSV_HEADERS.join(",")];
  for (const adm of admissionNumbers) lines.push([csvCell(adm), "", today, ""].join(","));
  return lines.join("\r\n") + "\r\n";
}

/** Minimal CSV reader that honours quoted cells, doubled quotes and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = ""; rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

/** Reads an uploaded file into rows; throws a plain-language error when the columns are wrong. */
export function readOpeningBalanceCsv(text: string): ObInputRow[] {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error("The file is empty.");
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = OB_CSV_HEADERS.map((h) => header.indexOf(h));
  const missing = OB_CSV_HEADERS.filter((_, i) => idx[i] < 0 && i < 2);
  if (missing.length) throw new Error(`The file is missing the column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Download the template and try again.`);
  const get = (r: string[], i: number) => (idx[i] >= 0 ? (r[idx[i]] ?? "").trim() : "");
  return rows.slice(1).map((r, n) => ({
    line: n + 2, admission_number: get(r, 0), amount: get(r, 1), as_of_date: get(r, 2), notes: get(r, 3),
  }));
}

/** "12,500", "KES 12500.50" → number; anything else → NaN. */
export function parseAmount(raw: string): number {
  const cleaned = raw.replace(/kes|ksh|\s|,/gi, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return NaN;
  return Math.round(Number(cleaned) * 100) / 100;
}

/** Accepts YYYY-MM-DD or DD/MM/YYYY (how spreadsheets in Kenya often re-save dates); returns ISO or null. */
export function parseDate(raw: string): string | null {
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  const dmy = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(raw);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [y, m, d] = [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Checks every row. A row is either valid (will become one invoice), skipped (zero or blank amount),
 * or failed with a reason. `alreadyEntered` holds student ids that already have an opening balance.
 */
export function validateOpeningBalances(
  rows: ObInputRow[], students: ObStudent[], alreadyEntered: Set<string>, today: string,
): { valid: ObValidRow[]; problems: ObProblem[] } {
  const byAdm = new Map<string, ObStudent[]>();
  for (const s of students) {
    const key = (s.admission_number ?? "").trim().toUpperCase();
    if (key) byAdm.set(key, [...(byAdm.get(key) ?? []), s]);
  }
  const valid: ObValidRow[] = [], problems: ObProblem[] = [], seen = new Set<string>();
  for (const r of rows) {
    const fail = (reason: string, skipped = false) => problems.push({ line: r.line, admission_number: r.admission_number, reason, skipped });
    if (!r.admission_number) { fail("Admission number is missing"); continue; }
    const matches = byAdm.get(r.admission_number.toUpperCase()) ?? [];
    if (!matches.length) { fail("No student has this admission number"); continue; }
    if (matches.length > 1) { fail("More than one student shares this admission number"); continue; }
    const student = matches[0];
    if (r.amount === "") { fail("No amount entered — skipped", true); continue; }
    const amount = parseAmount(r.amount);
    if (Number.isNaN(amount)) { fail("Amount is not a number"); continue; }
    if (amount === 0) { fail("Amount is zero — skipped, nothing is owed", true); continue; }
    if (amount < 0) { fail("Amount must be more than zero"); continue; }
    const date = r.as_of_date === "" ? today : parseDate(r.as_of_date);
    if (!date) { fail("Date is not valid — use YYYY-MM-DD"); continue; }
    if (date > today) { fail("Date cannot be in the future"); continue; }
    if (alreadyEntered.has(student.id)) { fail("This student already has an opening balance"); continue; }
    if (seen.has(student.id)) { fail("This student appears more than once"); continue; }
    seen.add(student.id);
    valid.push({ line: r.line, student_id: student.id, admission_number: student.admission_number ?? r.admission_number, name: student.name, amount, as_of_date: date, notes: r.notes.slice(0, 500) || null });
  }
  return { valid, problems };
}

/** Outstanding money that came from brought-forward invoices. */
export const openingBalanceOutstanding = (invoices: { is_opening_balance?: boolean | null; balance?: number | string | null; status?: string | null }[]) =>
  invoices.filter((i) => i.is_opening_balance && !["draft", "cancelled", "written_off"].includes(i.status ?? ""))
    .reduce((sum, i) => sum + Number(i.balance || 0), 0);

/** Brought-forward invoices first, then newest first. */
export const openingBalanceFirst = <T extends { is_opening_balance?: boolean | null }>(invoices: T[]): T[] =>
  [...invoices].sort((a, b) => Number(!!b.is_opening_balance) - Number(!!a.is_opening_balance));
