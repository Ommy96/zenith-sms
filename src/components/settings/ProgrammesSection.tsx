import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, GripVertical, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTenant } from "@/contexts/TenantContext";
import { useProgrammes } from "@/hooks/useProgrammes";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { PROGRAMME_LABELS, saveTenantProgrammes, type Programme } from "@/lib/programmes";

type Row = { programme: Programme; is_offered: boolean };

/** Settings → School: which programmes the school offers, and the order they appear in. */
export function ProgrammesSection() {
  const { tenant, has_permission } = useTenant();
  const tenantId = tenant?.id;
  const canEdit = has_permission("tenant.settings.edit");
  const p = useProgrammes(tenantId);
  const [rows, setRows] = useState<Row[]>([]);
  const [dragging, setDragging] = useState<number | null>(null);

  const saved: Row[] = p.order.map((programme) => ({ programme, is_offered: p.offered.includes(programme) }));
  const savedKey = saved.map((r) => `${r.programme}:${r.is_offered}`).join("|");
  useEffect(() => { if (!p.isLoading) setRows(saved); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [savedKey, p.isLoading]);
  const dirty = rows.map((r) => `${r.programme}:${r.is_offered}`).join("|") !== savedKey;

  const move = (from: number, to: number) => {
    if (to < 0 || to >= rows.length || from === to) return;
    setRows((rs) => { const next = [...rs]; const [x] = next.splice(from, 1); next.splice(to, 0, x); return next; });
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!tenantId) throw new Error("No school selected");
      await saveTenantProgrammes(tenantId, rows);
    },
    onSuccess: async () => { await p.refresh(); toast.success("Programmes saved", { duration: 3000 }); },
    onError: (e: any) => toast.error("Could not save the programmes", {
      description: e?.code === "42501" ? "You don't have permission to change the school's programmes." : "Please try again.",
    }),
  });

  const gradeCount = (programme: Programme) => p.grades.filter((g) => g.programme === programme).length;

  return (
    <div className="rounded-xl border border-border bg-card p-6 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-card-foreground">Programmes offered</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Classes, grade levels and fee structures are grouped by these programmes, in this order.
        </p>
      </div>

      {p.isLoading ? <Skeleton className="h-40 w-full" /> : p.isError ? (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">We couldn't load your programmes.</p>
          <Button size="sm" variant="outline" onClick={() => p.refetch()}>Try again</Button>
        </div>
      ) : (
        <ul className="space-y-2" aria-label="Programmes offered">
          {rows.map((r, i) => {
            const label = PROGRAMME_LABELS[r.programme];
            const n = gradeCount(r.programme);
            return (
              <li key={r.programme}
                draggable={canEdit}
                onDragStart={(e) => { setDragging(i); e.dataTransfer.effectAllowed = "move"; }}
                onDragOver={(e) => { e.preventDefault(); if (dragging !== null && dragging !== i) { move(dragging, i); setDragging(i); } }}
                onDragEnd={() => setDragging(null)}
                className={`flex items-center gap-3 rounded-md border border-border px-3 py-2 text-sm ${dragging === i ? "bg-muted" : "bg-background"}`}>
                <GripVertical className={`h-4 w-4 shrink-0 text-muted-foreground ${canEdit ? "cursor-grab" : "opacity-40"}`} aria-hidden />
                <label className="flex flex-1 items-center gap-3 min-w-0">
                  <Checkbox checked={r.is_offered} disabled={!canEdit}
                    onCheckedChange={(c) => setRows((rs) => rs.map((x) => (x.programme === r.programme ? { ...x, is_offered: !!c } : x)))} />
                  <span className="font-medium">{label}</span>
                  <span className="text-xs text-muted-foreground truncate">{n} grade level{n === 1 ? "" : "s"}</span>
                </label>
                {canEdit && (
                  <div className="flex gap-1">
                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${label} up`}>
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={i === rows.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${label} down`}>
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!canEdit && <p className="text-xs text-muted-foreground">Only school administrators can change the programmes offered.</p>}

      <div className="flex justify-end">
        <Button size="sm" disabled={!canEdit || !dirty || save.isPending} onClick={() => save.mutate()} className="gap-1.5">
          {save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Save programmes
        </Button>
      </div>
    </div>
  );
}
