DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.students WHERE NULLIF(trim(kcpe_index_number), '') IS NOT NULL) THEN
    RAISE EXCEPTION 'students.kcpe_index_number holds values; it must be kept as legacy_kcpe_index_number instead of being removed.';
  END IF;
END $$;

-- NEMIS was renamed KEMIS by the Ministry of Education in January 2026.
ALTER TABLE public.students RENAME COLUMN nemis_upi TO kemis_upi;
ALTER INDEX public.students_nemis_idx RENAME TO students_kemis_idx;
ALTER INDEX public.students_tenant_nemis_uidx RENAME TO students_tenant_kemis_uidx;
ALTER TABLE public.tenants RENAME COLUMN nemis_code TO kemis_code;

ALTER TABLE public.students
  ADD COLUMN kpsea_index_number text,
  ADD COLUMN kjsea_index_number text;

COMMENT ON COLUMN public.students.kemis_upi IS 'KEMIS Unique Personal Identifier (formerly NEMIS UPI; register renamed January 2026)';
COMMENT ON COLUMN public.students.kpsea_index_number IS 'KPSEA (Kenya Primary School Education Assessment) index number, Grade 6';
COMMENT ON COLUMN public.students.kjsea_index_number IS 'KJSEA (Kenya Junior School Education Assessment) index number, Grade 9';
COMMENT ON COLUMN public.students.kcse_index_number IS 'KCSE only for 8-4-4 cohorts through 2027';

-- The last KCPE was sat in 2023; the column is empty (checked above).
ALTER TABLE public.students DROP COLUMN kcpe_index_number;

NOTIFY pgrst, 'reload schema';