import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { CalendarDays, CheckCircle2, Circle, GraduationCap, Layers, Loader2, School, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useTenant } from "@/contexts/TenantContext";
import { recomputeSetupProgress } from "@/hooks/useSetupProgress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AcademicYearPanel } from "@/components/academics/AcademicYearPanel";
import { TermsPanel } from "@/components/academics/TermsPanel";
import { useCalendarData } from "@/components/academics/useCalendarData";
import { suggestProgramme } from "@/lib/programmes";
import { useZodForm, ZodForm, FormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/forms/Form";

const STEPS = [
  { id: 1, label: "School details", icon: School },
  { id: 2, label: "Academic year", icon: CalendarDays },
  { id: 3, label: "Terms", icon: Layers },
  { id: 4, label: "Grade levels", icon: GraduationCap },
];

const CBC_GRADES = [
  { code: "PP1", name: "PP1", stage: "pre_primary", sort_order: 10 },
  { code: "PP2", name: "PP2", stage: "pre_primary", sort_order: 20 },
  { code: "G1", name: "Grade 1", stage: "lower_primary", sort_order: 30 },
  { code: "G2", name: "Grade 2", stage: "lower_primary", sort_order: 40 },
  { code: "G3", name: "Grade 3", stage: "lower_primary", sort_order: 50 },
  { code: "G4", name: "Grade 4", stage: "upper_primary", sort_order: 60 },
  { code: "G5", name: "Grade 5", stage: "upper_primary", sort_order: 70 },
  { code: "G6", name: "Grade 6", stage: "upper_primary", sort_order: 80 },
  { code: "G7", name: "Grade 7", stage: "junior_secondary", sort_order: 90 },
  { code: "G8", name: "Grade 8", stage: "junior_secondary", sort_order: 100 },
  { code: "G9", name: "Grade 9", stage: "junior_secondary", sort_order: 110 },
];

function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md border border-dashed border-border bg-muted/40 p-3 text-sm text-muted-foreground">{children}</p>;
}

export default function SetupWizard() {
  const { tenant, refresh } = useTenant();
  const tenantId = tenant?.id;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const stepKey = `zenith.setup_step.${tenantId ?? "none"}`;
  const [step, setStep] = useState(1);

  useEffect(() => {
    const saved = Number(localStorage.getItem(stepKey));
    if (saved >= 1 && saved <= 4) setStep(saved);
  }, [stepKey]);

  const goto = (n: number) => {
    const clamped = Math.min(Math.max(n, 1), 4);
    setStep(clamped);
    localStorage.setItem(stepKey, String(clamped));
  };

  const { years, terms, grades } = useCalendarData(tenantId, tenant?.country_code);

  const currentYear = years.data?.find((y) => y.is_current) ?? years.data?.[0] ?? null;

  const completed: Record<number, boolean> = {
    1: !!tenant?.name,
    2: (years.data?.length ?? 0) > 0,
    3: (terms.data ?? []).some((t) => t.academic_year_id === currentYear?.id),
    4: (grades.data?.length ?? 0) > 0,
  };

  /* ---------- Step 1 ---------- */
  const detailsSchema = z.object({
    name: z.string().trim().min(2, "Enter the school name").max(120),
    address: z.string().trim().max(255).optional().or(z.literal("")),
    phone: z.string().trim().max(30).optional().or(z.literal("")),
    email: z.string().trim().email("Enter a valid email").max(255).optional().or(z.literal("")),
  });
  const detailsForm = useZodForm(detailsSchema, {
    defaultValues: { name: "", address: "", phone: "", email: "" },
  });
  useEffect(() => {
    if (tenant) {
      detailsForm.reset({
        name: tenant.name ?? "", address: tenant.address ?? "", phone: tenant.phone ?? "", email: tenant.email ?? "",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant?.id]);

  const saveDetails = useMutation({
    mutationFn: async (values: z.infer<typeof detailsSchema>) => {
      const { error } = await supabase.from("tenants").update({
        name: values.name.trim(),
        address: values.address?.trim() || null,
        phone: values.phone?.trim() || null,
        email: values.email?.trim() || null,
      }).eq("id", tenantId);
      if (error) throw error;
    },
    onSuccess: async () => {
      await refresh();
      toast.success("School details saved", { duration: 3000 });
      goto(2);
    },
    onError: (e: any) => toast.error("Couldn't save", { description: e.message }),
  });

  /** Setup progress is recomputed by database triggers — just refresh the cached copy. */
  const refreshProgress = () => qc.invalidateQueries({ queryKey: [tenantId, "setup_progress"] });

  /* ---------- Step 4 ---------- */
  const seedGrades = useMutation({
    mutationFn: async () => {
      const existing = new Set((grades.data ?? []).map((g) => g.code));
      const rows = CBC_GRADES.filter((g) => !existing.has(g.code)).map((g) => ({ ...g, programme: suggestProgramme(g), tenant_id: tenantId, is_active: true }));
      if (!rows.length) throw new Error("These grade levels already exist");
      const { error } = await supabase.from("grade_levels").insert(rows);
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: [tenantId, "grade_levels"] });
      await refreshProgress();
      toast.success("CBC grade levels added", { duration: 3000 });
    },
    onError: (e: any) => toast.error("Couldn't add the grade levels", { description: e.message }),
  });

  const deleteGrade = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("grade_levels").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: [tenantId, "grade_levels"] });
      await refreshProgress();
    },
    onError: (e: any) => toast.error("Couldn't remove that grade level", { description: e.message }),
  });

  const customSchema = z.object({
    code: z.string().trim().min(1, "Add a short code").max(12),
    name: z.string().trim().min(1, "Add a name").max(60),
    sort_order: z.coerce.number().int().min(0).max(999),
  });
  const customForm = useZodForm(customSchema, { defaultValues: { code: "", name: "", sort_order: 120 } });

  const addCustomGrade = useMutation({
    mutationFn: async (values: z.infer<typeof customSchema>) => {
      const { error } = await supabase.from("grade_levels").insert({
        tenant_id: tenantId,
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        sort_order: values.sort_order,
        programme: suggestProgramme({ code: values.code, name: values.name }),
        stage: "other",
        is_active: true,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      customForm.reset({ code: "", name: "", sort_order: 120 });
      await qc.invalidateQueries({ queryKey: [tenantId, "grade_levels"] });
      await refreshProgress();
      toast.success("Grade level added", { duration: 3000 });
    },
    onError: (e: any) => toast.error("Couldn't add that grade level", { description: e.message }),
  });

  const finish = useMutation({
    mutationFn: async () => {
      if (!tenantId) throw new Error("No school selected");
      await recomputeSetupProgress(tenantId);
    },
    onSuccess: async () => {
      localStorage.removeItem(stepKey);
      await qc.invalidateQueries({ queryKey: [tenantId, "setup_progress"] });
      toast.success("Setup complete — you can now add classes, subjects, and students", { duration: 3000 });
      navigate("/app", { replace: true });
    },
    onError: (e: any) => toast.error("Couldn't finish setup", { description: e.message }),
  });

  if (!tenant) {
    return <div className="p-6"><Skeleton className="h-64 w-full" /></div>;
  }

  return (
    <div className="mx-auto w-full max-w-5xl p-4 md:p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">School setup</h1>
        <p className="text-sm text-muted-foreground">Four quick steps to get {tenant.name} ready for students.</p>
      </div>

      <div className="grid gap-6 md:grid-cols-[220px_1fr]">
        <nav className="space-y-1">
          {STEPS.map((s) => {
            const Icon = s.icon;
            const active = s.id === step;
            return (
              <button
                key={s.id}
                onClick={() => goto(s.id)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors ${
                  active ? "bg-primary/10 text-primary font-medium" : "hover:bg-muted text-muted-foreground"
                }`}
              >
                {completed[s.id]
                  ? <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
                  : <Circle className="h-4 w-4 shrink-0" />}
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
          <Button variant="ghost" size="sm" className="mt-3 w-full" onClick={() => navigate("/app")}>
            Save &amp; continue later
          </Button>
        </nav>

        <div>
          {step === 1 && (
            <Card>
              <CardHeader>
                <CardTitle>Confirm your school details</CardTitle>
                <CardDescription>
                  These details appear on invoices, receipts and report cards, so they need to be right.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3 text-sm">
                  <div><span className="text-muted-foreground">Web address</span><p className="font-medium">{tenant.slug}</p></div>
                  <div><span className="text-muted-foreground">Curriculum</span><p className="font-medium uppercase">{tenant.curriculum ?? "—"}</p></div>
                  <div><span className="text-muted-foreground">Country</span><p className="font-medium">{tenant.country_code}</p></div>
                </div>
                <ZodForm form={detailsForm} onSubmit={(v) => saveDetails.mutate(v)} className="space-y-4">
                  <FormField control={detailsForm.control} name="name" render={({ field }) => (
                    <FormItem><FormLabel>School name</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={detailsForm.control} name="address" render={({ field }) => (
                    <FormItem><FormLabel>Address</FormLabel><FormControl><Input placeholder="P.O. Box 123, Nairobi" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField control={detailsForm.control} name="phone" render={({ field }) => (
                      <FormItem><FormLabel>Phone</FormLabel><FormControl><Input placeholder="0712 345 678" {...field} /></FormControl><FormMessage /></FormItem>
                    )} />
                    <FormField control={detailsForm.control} name="email" render={({ field }) => (
                      <FormItem><FormLabel>Email</FormLabel><FormControl><Input type="email" placeholder="info@school.ac.ke" {...field} /></FormControl><FormMessage /></FormItem>
                    )} />
                  </div>
                  <Button type="submit" disabled={saveDetails.isPending}>
                    {saveDetails.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save &amp; continue
                  </Button>
                </ZodForm>
              </CardContent>
            </Card>
          )}

          {step === 2 && (
            <Card>
              <CardHeader>
                <CardTitle>Academic year</CardTitle>
                <CardDescription>
                  Without an academic year you can't enrol students, run terms, or issue invoices.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <AcademicYearPanel tenantId={tenantId} countryCode={tenant.country_code} onContinue={() => goto(3)} />
              </CardContent>
            </Card>
          )}

          {step === 3 && (
            <Card>
              <CardHeader>
                <CardTitle>Terms</CardTitle>
                <CardDescription>
                  Terms drive attendance registers, exams and fee invoices. Ministry dates are filled in where we have them — change any that differ at your school.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <TermsPanel tenantId={tenantId} countryCode={tenant.country_code} onContinue={() => goto(4)} onGoToYears={() => goto(2)} />
              </CardContent>
            </Card>
          )}

          {step === 4 && (
            <Card>
              <CardHeader>
                <CardTitle>Grade levels</CardTitle>
                <CardDescription>
                  Grade levels are what classes and students are grouped by — nothing can be enrolled without them.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {grades.isLoading ? <Skeleton className="h-24 w-full" /> : grades.data?.length ? (
                  <ul className="divide-y divide-border rounded-md border border-border">
                    {grades.data.map((g) => (
                      <li key={g.id} className="flex items-center justify-between px-3 py-2 text-sm">
                        <span><span className="font-medium">{g.name}</span> <span className="text-muted-foreground">({g.code})</span></span>
                        <Button variant="ghost" size="icon" onClick={() => deleteGrade.mutate(g.id)} aria-label={`Remove ${g.name}`}>
                          <Trash2 className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : <EmptyNote>No grade levels yet. Seed the standard Kenyan CBC set, then remove any that don't apply.</EmptyNote>}

                <Button variant="outline" onClick={() => seedGrades.mutate()} disabled={seedGrades.isPending}>
                  {seedGrades.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Seed CBC grade levels
                </Button>

                <ZodForm form={customForm} onSubmit={(v) => addCustomGrade.mutate(v)} className="grid gap-3 sm:grid-cols-[120px_1fr_110px_auto] sm:items-end">
                  <FormField control={customForm.control} name="code" render={({ field }) => (
                    <FormItem><FormLabel>Code</FormLabel><FormControl><Input placeholder="G10" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={customForm.control} name="name" render={({ field }) => (
                    <FormItem><FormLabel>Name</FormLabel><FormControl><Input placeholder="Grade 10" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={customForm.control} name="sort_order" render={({ field }) => (
                    <FormItem><FormLabel>Order</FormLabel><FormControl><Input type="number" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <Button type="submit" variant="secondary" disabled={addCustomGrade.isPending}>Add</Button>
                </ZodForm>

                <div className="border-t border-border pt-4">
                  <Button onClick={() => finish.mutate()} disabled={finish.isPending || !grades.data?.length}>
                    {finish.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Finish setup
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
