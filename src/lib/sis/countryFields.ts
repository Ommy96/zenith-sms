/**
 * Country-specific government ID field definitions for students and staff.
 * Components query getStudentGovIdFields(countryCode) to know which inputs to render.
 */

export interface GovIdField {
  key: string;
  label: string;
  placeholder?: string;
  hint?: string;
  /** National exam this index number belongs to; the field shows only for learners in the exam's grade. */
  exam?: "kpsea" | "kjsea" | "kcse";
}

export type LearnerLevel = { system: "cbc" | "844"; n: number };

/** "Grade 6", "G6" → CBC grade 6; "Form 4", "F4" → 8-4-4 form 4; anything else is unknown. */
export function learnerLevel(text?: string | null): LearnerLevel | null {
  const t = (text ?? "").trim();
  const g = /^(?:grade|g)\s*(\d{1,2})\b/i.exec(t);
  if (g) return { system: "cbc", n: Number(g[1]) };
  const f = /^(?:form|f)\s*([1-6])\b/i.exec(t);
  return f ? { system: "844", n: Number(f[1]) } : null;
}

/**
 * KPSEA is sat in Grade 6 (shown for Grade 6 and above), KJSEA in Grade 9 (Grade 9 only),
 * KCSE in Grade 12 / Form 4 only. KCPE ended in 2023 and has no field.
 */
export function examApplies(exam: NonNullable<GovIdField["exam"]>, level: LearnerLevel | null): boolean {
  if (!level) return false;
  if (exam === "kpsea") return level.system === "cbc" && level.n >= 6;
  if (exam === "kjsea") return level.system === "cbc" && level.n === 9;
  return (level.system === "cbc" && level.n === 12) || (level.system === "844" && level.n === 4);
}

export const STUDENT_GOV_ID_FIELDS_BY_COUNTRY: Record<string, GovIdField[]> = {
  KE: [
    { key: "kemis_upi", label: "KEMIS UPI", placeholder: "6-character UPI", hint: "Unique Personal Identifier" },
    { key: "birth_certificate_number", label: "Birth Certificate No." },
    { key: "birth_certificate_serial", label: "BC Serial No." },
    { key: "knec_assessment_number", label: "KNEC Assessment No." },
    { key: "kpsea_index_number", label: "KPSEA Index No.", exam: "kpsea" },
    { key: "kjsea_index_number", label: "KJSEA Index No.", exam: "kjsea" },
    { key: "kcse_index_number", label: "KCSE Index No.", exam: "kcse" },
    { key: "huduma_number", label: "Huduma Number" },
    { key: "national_id_number", label: "National ID (adult learners)" },
  ],
  UG: [
    { key: "lin", label: "Learner Identification Number (LIN)" },
    { key: "une_index_number", label: "UNE Index Number" },
    { key: "birth_certificate_number", label: "Birth Certificate No." },
  ],
  TZ: [
    { key: "prems_number", label: "PREMS Number" },
    { key: "necta_index_number", label: "NECTA Index Number" },
    { key: "birth_certificate_number", label: "Birth Certificate No." },
  ],
  RW: [
    { key: "reb_student_id", label: "REB Student ID" },
    { key: "birth_certificate_number", label: "Birth Certificate No." },
  ],
  ET: [
    { key: "moe_student_id", label: "MOE Student ID" },
    { key: "birth_certificate_number", label: "Birth Certificate No." },
  ],
};

/**
 * Government ID fields for a country. Pass `learner` to leave out exam index numbers that do not
 * apply to the learner's grade; a number that is already saved is always shown, so nothing is hidden.
 */
export function getStudentGovIdFields(
  countryCode?: string | null,
  learner?: { grade?: string | null; values?: Record<string, any> | null },
): GovIdField[] {
  const all = !countryCode ? STUDENT_GOV_ID_FIELDS_BY_COUNTRY.KE : STUDENT_GOV_ID_FIELDS_BY_COUNTRY[countryCode.toUpperCase()] ?? [
    { key: "national_id_number", label: "National ID Number" },
    { key: "birth_certificate_number", label: "Birth Certificate No." },
  ];
  if (!learner) return all;
  const level = learnerLevel(learner.grade);
  return all.filter((f) => !f.exam || examApplies(f.exam, level) || !!String(learner.values?.[f.key] ?? "").trim());
}

export const STAFF_GOV_ID_FIELDS_BY_COUNTRY: Record<string, GovIdField[]> = {
  KE: [
    { key: "tsc_number", label: "TSC Number", hint: "Teachers Service Commission" },
    { key: "kra_pin", label: "KRA PIN" },
    { key: "nssf_number", label: "NSSF Number" },
    { key: "nhif_or_shif_number", label: "NHIF / SHIF Number" },
    { key: "national_id_number", label: "National ID Number" },
  ],
  UG: [
    { key: "national_id_number", label: "NIN" },
    { key: "nhif_or_shif_number", label: "NSSF Number" },
  ],
  TZ: [
    { key: "national_id_number", label: "NIDA Number" },
    { key: "nhif_or_shif_number", label: "NSSF / NHIF" },
  ],
  RW: [{ key: "national_id_number", label: "National ID" }],
  ET: [{ key: "national_id_number", label: "National ID" }],
};

export function getStaffGovIdFields(countryCode?: string | null): GovIdField[] {
  if (!countryCode) return STAFF_GOV_ID_FIELDS_BY_COUNTRY.KE;
  return STAFF_GOV_ID_FIELDS_BY_COUNTRY[countryCode.toUpperCase()] ?? [
    { key: "national_id_number", label: "National ID Number" },
  ];
}