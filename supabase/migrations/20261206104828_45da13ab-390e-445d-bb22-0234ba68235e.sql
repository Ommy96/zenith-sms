-- 1. Single current year / term: BEFORE triggers so the unique index passes
CREATE OR REPLACE FUNCTION public._tg_single_current_year()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  UPDATE public.academic_years SET is_current = false
   WHERE tenant_id = NEW.tenant_id AND id <> NEW.id AND is_current;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public._tg_single_current_term()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  UPDATE public.terms SET is_current = false
   WHERE tenant_id = NEW.tenant_id AND id <> NEW.id AND is_current;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS academic_years_single_current ON public.academic_years;
CREATE TRIGGER academic_years_single_current
  BEFORE INSERT OR UPDATE OF is_current ON public.academic_years
  FOR EACH ROW WHEN (NEW.is_current)
  EXECUTE FUNCTION public._tg_single_current_year();

DROP TRIGGER IF EXISTS terms_single_current ON public.terms;
CREATE TRIGGER terms_single_current
  BEFORE INSERT OR UPDATE OF is_current ON public.terms
  FOR EACH ROW WHEN (NEW.is_current)
  EXECUTE FUNCTION public._tg_single_current_term();

-- 2. Date checks
CREATE OR REPLACE FUNCTION public._tg_term_validate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE y record; o record;
BEGIN
  SELECT id, tenant_id, name, start_date, end_date INTO y
    FROM public.academic_years WHERE id = NEW.academic_year_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choose an academic year for this term.';
  END IF;
  IF y.tenant_id <> NEW.tenant_id THEN
    RAISE EXCEPTION 'This term and its academic year belong to different schools.';
  END IF;
  IF NEW.start_date < y.start_date OR NEW.end_date > y.end_date THEN
    RAISE EXCEPTION 'Term dates must fall inside the % academic year (% to %).',
      y.name, to_char(y.start_date, 'FMDD Mon YYYY'), to_char(y.end_date, 'FMDD Mon YYYY');
  END IF;
  SELECT name, start_date, end_date INTO o FROM public.terms
   WHERE academic_year_id = NEW.academic_year_id AND id <> NEW.id
     AND start_date <= NEW.end_date AND end_date >= NEW.start_date
   ORDER BY start_date LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'This term overlaps % (% to %).',
      o.name, to_char(o.start_date, 'FMDD Mon YYYY'), to_char(o.end_date, 'FMDD Mon YYYY');
  END IF;
  SELECT name, start_date, end_date INTO o FROM public.terms
   WHERE academic_year_id = NEW.academic_year_id AND id <> NEW.id
     AND term_number < NEW.term_number AND end_date >= NEW.start_date
   ORDER BY end_date DESC LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '% cannot start before % ends (%).',
      NEW.name, o.name, to_char(o.end_date, 'FMDD Mon YYYY');
  END IF;
  SELECT name, start_date, end_date INTO o FROM public.terms
   WHERE academic_year_id = NEW.academic_year_id AND id <> NEW.id
     AND term_number > NEW.term_number AND start_date <= NEW.end_date
   ORDER BY start_date LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '% cannot end after % starts (%).',
      NEW.name, o.name, to_char(o.start_date, 'FMDD Mon YYYY');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS terms_validate ON public.terms;
CREATE TRIGGER terms_validate
  BEFORE INSERT OR UPDATE OF start_date, end_date, term_number, academic_year_id, tenant_id ON public.terms
  FOR EACH ROW EXECUTE FUNCTION public._tg_term_validate();

CREATE OR REPLACE FUNCTION public._tg_academic_year_validate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE o record;
BEGIN
  SELECT name, start_date, end_date INTO o FROM public.academic_years
   WHERE tenant_id = NEW.tenant_id AND id <> NEW.id
     AND start_date <= NEW.end_date AND end_date >= NEW.start_date
   ORDER BY start_date LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'These dates overlap the % academic year (% to %).',
      o.name, to_char(o.start_date, 'FMDD Mon YYYY'), to_char(o.end_date, 'FMDD Mon YYYY');
  END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT name, start_date, end_date INTO o FROM public.terms
     WHERE academic_year_id = NEW.id
       AND (start_date < NEW.start_date OR end_date > NEW.end_date)
     ORDER BY start_date LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION '% (% to %) would fall outside this academic year. Change the term dates first.',
        o.name, to_char(o.start_date, 'FMDD Mon YYYY'), to_char(o.end_date, 'FMDD Mon YYYY');
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS academic_years_validate ON public.academic_years;
CREATE TRIGGER academic_years_validate
  BEFORE INSERT OR UPDATE OF start_date, end_date, tenant_id ON public.academic_years
  FOR EACH ROW EXECUTE FUNCTION public._tg_academic_year_validate();

REVOKE EXECUTE ON FUNCTION public._tg_term_validate() FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._tg_academic_year_validate() FROM public, anon, authenticated;

-- 3. Calendar defaults (global reference data)
CREATE TABLE public.school_calendar_defaults (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code text NOT NULL,
  year int NOT NULL,
  level text NOT NULL CHECK (level IN ('pre_primary_primary_junior', 'senior_secondary')),
  term_number int NOT NULL CHECK (term_number >= 1),
  start_date date NOT NULL,
  end_date date NOT NULL,
  half_term_start date,
  half_term_end date,
  source text,
  is_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_calendar_defaults_date_chk CHECK (end_date > start_date),
  CONSTRAINT school_calendar_defaults_uniq UNIQUE (country_code, year, level, term_number)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_calendar_defaults TO authenticated;
GRANT ALL ON public.school_calendar_defaults TO service_role;

ALTER TABLE public.school_calendar_defaults ENABLE ROW LEVEL SECURITY;

CREATE POLICY "school_calendar_defaults_select" ON public.school_calendar_defaults
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "school_calendar_defaults_insert" ON public.school_calendar_defaults
  FOR INSERT TO authenticated WITH CHECK (public.is_super_admin());
CREATE POLICY "school_calendar_defaults_update" ON public.school_calendar_defaults
  FOR UPDATE TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
CREATE POLICY "school_calendar_defaults_delete" ON public.school_calendar_defaults
  FOR DELETE TO authenticated USING (public.is_super_admin());

INSERT INTO public.school_calendar_defaults
  (country_code, year, level, term_number, start_date, end_date, half_term_start, half_term_end, source, is_verified) VALUES
  ('KE', 2027, 'pre_primary_primary_junior', 1, '2027-01-04', '2027-04-09', '2027-02-19', '2027-02-28', 'MoE circular 19 Oct 2026 (press reports)', false),
  ('KE', 2027, 'pre_primary_primary_junior', 2, '2027-05-03', '2027-07-30', '2027-06-09', '2027-06-20', 'MoE circular 19 Oct 2026 (press reports)', false),
  ('KE', 2027, 'pre_primary_primary_junior', 3, '2027-08-30', '2027-11-05', NULL, NULL, 'MoE circular 19 Oct 2026 (press reports)', false),
  ('KE', 2027, 'senior_secondary', 1, '2027-01-04', '2027-04-02', '2027-02-19', '2027-02-28', 'MoE circular 19 Oct 2026 (press reports)', false),
  ('KE', 2027, 'senior_secondary', 2, '2027-05-03', '2027-07-30', '2027-06-09', '2027-06-20', 'MoE circular 19 Oct 2026 (press reports)', false),
  ('KE', 2027, 'senior_secondary', 3, '2027-08-30', '2027-11-05', NULL, NULL, 'MoE circular 19 Oct 2026 (press reports)', false);

NOTIFY pgrst, 'reload schema';