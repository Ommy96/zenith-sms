CREATE TYPE public.school_programme_enum AS ENUM ('pre_primary', 'primary', 'junior_secondary', 'senior_secondary');

ALTER TABLE public.grade_levels ADD COLUMN programme public.school_programme_enum;
CREATE INDEX grade_levels_tenant_programme_idx ON public.grade_levels (tenant_id, programme);

ALTER TABLE public.fee_structures ADD COLUMN programme public.school_programme_enum;

CREATE TABLE public.tenant_programmes (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  programme public.school_programme_enum NOT NULL,
  is_offered boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, programme)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tenant_programmes TO authenticated;
GRANT ALL ON public.tenant_programmes TO service_role;

ALTER TABLE public.tenant_programmes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tenant_programmes_select" ON public.tenant_programmes
  FOR SELECT TO authenticated
  USING (public.is_tenant_member(tenant_id) OR public.is_super_admin());
CREATE POLICY "tenant_programmes_insert" ON public.tenant_programmes
  FOR INSERT TO authenticated
  WITH CHECK ((public.is_tenant_member(tenant_id) AND public.user_has_permission(tenant_id, 'tenant.settings.edit')) OR public.is_super_admin());
CREATE POLICY "tenant_programmes_update" ON public.tenant_programmes
  FOR UPDATE TO authenticated
  USING ((public.is_tenant_member(tenant_id) AND public.user_has_permission(tenant_id, 'tenant.settings.edit')) OR public.is_super_admin())
  WITH CHECK ((public.is_tenant_member(tenant_id) AND public.user_has_permission(tenant_id, 'tenant.settings.edit')) OR public.is_super_admin());
CREATE POLICY "tenant_programmes_delete" ON public.tenant_programmes
  FOR DELETE TO authenticated
  USING ((public.is_tenant_member(tenant_id) AND public.user_has_permission(tenant_id, 'tenant.settings.edit')) OR public.is_super_admin());

CREATE TRIGGER tenant_programmes_updated_at BEFORE UPDATE ON public.tenant_programmes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.tenant_programmes (tenant_id, programme, is_offered, display_order)
SELECT t.id, v.programme::public.school_programme_enum, true, v.ord
FROM public.tenants t
CROSS JOIN (VALUES ('pre_primary', 1), ('primary', 2), ('junior_secondary', 3)) AS v(programme, ord)
WHERE t.id = 'ac6f5f1a-a81c-4ebd-9807-3b6d4b92b38e';

NOTIFY pgrst, 'reload schema';