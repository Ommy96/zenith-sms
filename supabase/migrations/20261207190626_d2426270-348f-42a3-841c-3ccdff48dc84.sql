-- 1. Permission
INSERT INTO public.permissions (name, description, category)
SELECT 'guardians.delete', 'Delete guardians and unlink them from their children', 'students'
WHERE NOT EXISTS (SELECT 1 FROM public.permissions WHERE name = 'guardians.delete');

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM public.roles r
  JOIN public.permissions p ON p.name = 'guardians.delete'
 WHERE r.is_system AND r.tenant_id IS NULL AND r.name IN ('school_admin', 'super_admin')
   AND NOT EXISTS (SELECT 1 FROM public.role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);

-- 2. Direct deletes of guardians need the new permission too
DROP POLICY IF EXISTS guardians_delete ON public.guardians;
CREATE POLICY guardians_delete ON public.guardians FOR DELETE TO authenticated
  USING (public.has_perm(tenant_id, 'guardians.delete'));

-- 3. Delete a guardian: unlink children, end portal access, keep the sign-in account
CREATE OR REPLACE FUNCTION public.delete_guardian(p_guardian_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_g record; v_links int;
BEGIN
  SELECT id, tenant_id, portal_user_id INTO v_g FROM public.guardians WHERE id = p_guardian_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'This guardian no longer exists.'; END IF;
  IF NOT (public.has_perm(v_g.tenant_id, 'guardians.delete') OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'You do not have permission to delete guardians.' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.student_guardians WHERE guardian_id = p_guardian_id;
  GET DIAGNOSTICS v_links = ROW_COUNT;
  -- Removing the row removes the portal link (access is derived from guardians.portal_user_id).
  DELETE FROM public.guardians WHERE id = p_guardian_id;

  RETURN jsonb_build_object('unlinked_children', v_links, 'portal_access_revoked', v_g.portal_user_id IS NOT NULL);
END $$;

-- 4. Delete a student: refused while fee records exist
CREATE OR REPLACE FUNCTION public.delete_student(p_student_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_s record; v_links int;
BEGIN
  SELECT id, tenant_id INTO v_s FROM public.students WHERE id = p_student_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'This student no longer exists.'; END IF;
  IF NOT (public.has_perm(v_s.tenant_id, 'students.delete') OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'You do not have permission to delete students.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.invoices WHERE student_id = p_student_id)
     OR EXISTS (SELECT 1 FROM public.payments WHERE student_id = p_student_id)
     OR EXISTS (SELECT 1 FROM public.student_receipts WHERE student_id = p_student_id)
     OR EXISTS (SELECT 1 FROM public.credit_notes WHERE student_id = p_student_id) THEN
    RAISE EXCEPTION 'This student has invoices or payments and cannot be deleted. Mark them as inactive instead.';
  END IF;

  DELETE FROM public.student_guardians WHERE student_id = p_student_id;
  GET DIAGNOSTICS v_links = ROW_COUNT;
  DELETE FROM public.students WHERE id = p_student_id;

  RETURN jsonb_build_object('unlinked_guardians', v_links);
END $$;

-- 5. Delete a staff member: end their access to this school, keep the sign-in account
CREATE OR REPLACE FUNCTION public.delete_staff(p_staff_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_s record;
BEGIN
  SELECT id, tenant_id, user_id INTO v_s FROM public.staff WHERE id = p_staff_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'This staff member no longer exists.'; END IF;
  IF NOT (public.has_perm(v_s.tenant_id, 'staff.delete') OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'You do not have permission to delete staff.' USING ERRCODE = '42501';
  END IF;
  IF v_s.user_id IS NOT NULL AND v_s.user_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot delete your own staff record.';
  END IF;
  IF v_s.user_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = v_s.user_id AND ur.tenant_id = v_s.tenant_id AND r.name = 'school_admin') THEN
    RAISE EXCEPTION 'This person is a school administrator. Remove their administrator role before deleting them.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_runs WHERE staff_id = p_staff_id) THEN
    RAISE EXCEPTION 'This staff member has payroll records and cannot be deleted. Mark them as inactive instead.';
  END IF;

  IF v_s.user_id IS NOT NULL THEN
    DELETE FROM public.user_roles WHERE user_id = v_s.user_id AND tenant_id = v_s.tenant_id;
    UPDATE public.user_tenants SET is_active = false WHERE user_id = v_s.user_id AND tenant_id = v_s.tenant_id;
  END IF;
  DELETE FROM public.staff WHERE id = p_staff_id;

  RETURN jsonb_build_object('access_revoked', v_s.user_id IS NOT NULL);
END $$;

REVOKE EXECUTE ON FUNCTION public.delete_guardian(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.delete_student(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.delete_staff(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.delete_guardian(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_student(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_staff(uuid) TO authenticated, service_role;