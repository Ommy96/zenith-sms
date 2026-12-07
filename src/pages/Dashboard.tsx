import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { UserX, AlertTriangle, FileText, Wallet, Receipt, Users, ArrowRight, Smartphone } from "lucide-react";
import { RevenueChart } from "@/components/RevenueChart";
import { RecentActivity } from "@/components/RecentActivity";
import { motion } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { formatDistanceToNow } from "date-fns";
import { openingBalanceOutstanding } from "@/lib/finance/openingBalances";
import { ProgressiveHint } from "@/components/ProgressiveHint";
import { SetupResumeBanner } from "@/components/SetupResumeBanner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { breakdownText, fetchProgrammeBreakdown, PROGRAMME_LABELS, type ProgrammeCount } from "@/lib/programmes";

type TileColor = "primary" | "success" | "warning" | "info" | "destructive";

const colorMap: Record<TileColor, string> = {
  primary: "bg-accent text-accent-foreground",
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  info: "bg-info/15 text-info",
  destructive: "bg-destructive/15 text-destructive",
};

interface ActionTileProps {
  title: string;
  value: string;
  cta: string;
  icon: React.ComponentType<{ className?: string }>;
  color: TileColor;
  to: string;
  hint?: React.ReactNode;
  delay?: number;
  /** Shown when the tile is hovered or focused. */
  tooltip?: React.ReactNode;
}

function ActionTile({ title, value, cta, icon: Icon, color, to, hint, delay = 0, tooltip }: ActionTileProps) {
  const navigate = useNavigate();
  const tile = (
    <motion.button
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      onClick={() => navigate(to)}
      className="group text-left rounded-xl border border-border bg-card p-6 hover:border-strong transition-colors w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-2 min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">{title}</p>
          <p className="text-3xl font-bold tracking-tight text-foreground truncate tabular-nums">{value}</p>
          {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
        </div>
        <div className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${colorMap[color]}`}>
          <Icon className="h-[18px] w-[18px]" />
        </div>
      </div>
      <div className="mt-4 flex items-center gap-1.5 text-xs font-semibold text-primary group-hover:gap-2.5 transition-all">
        {cta}
        <ArrowRight className="h-3.5 w-3.5" />
      </div>
    </motion.button>
  );
  if (!tooltip) return tile;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{tile}</TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs">{tooltip}</TooltipContent>
    </Tooltip>
  );
}

function Sparkline({ data }: { data: number[] }) {
  if (!data.length) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const w = 80, h = 24;
  const pts = data.map((v, i) => `${(i / (data.length - 1 || 1)) * w},${h - ((v - min) / range) * h}`).join(" ");
  return (
    <svg width={w} height={h} className="text-success">
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

interface MpesaTxn { id: string; sender: string; amount: number; student: string; at: string; }

function MpesaPanel({ txns, currency }: { txns: MpesaTxn[]; currency: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-card-foreground">Today's M-Pesa Transactions</h3>
        <Smartphone className="h-4 w-4 text-success" />
      </div>
      {txns.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">No M-Pesa payments today</p>
      ) : (
        <div className="space-y-3">
          {txns.map((t) => (
            <div key={t.id} className="flex items-start gap-3">
              <div className="mt-0.5 h-8 w-8 rounded-lg bg-success/10 flex items-center justify-center shrink-0">
                <Smartphone className="h-4 w-4 text-success" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-card-foreground truncate">{t.sender}</p>
                <p className="text-xs text-muted-foreground truncate">{t.student}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-semibold text-card-foreground">{currency} {t.amount.toLocaleString()}</p>
                <p className="text-[11px] text-muted-foreground">{t.at}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}

export default function Dashboard() {
  const { profile } = useAuth();
  const schoolId = profile?.tenant_id;
  const firstName = profile?.full_name?.split(" ")[0] || "there";

  const today = new Date();
  const dateLabel = today.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  // Naive "Week N of Term M" — derive from month: terms roughly Jan-Apr / May-Aug / Sep-Dec
  const month = today.getMonth();
  const term = month < 4 ? 1 : month < 8 ? 2 : 3;
  const termStart = new Date(today.getFullYear(), term === 1 ? 0 : term === 2 ? 4 : 8, 1);
  const weekOfTerm = Math.max(1, Math.ceil((today.getTime() - termStart.getTime()) / (7 * 86400000)));

  const [currency, setCurrency] = useState("KES");
  const [programmeSplit, setProgrammeSplit] = useState<ProgrammeCount[] | null>(null);
  const [data, setData] = useState({
    absencesToday: 0,
    defaultersWeek: 0,
    pendingAdmissions: 0,
    collectedMonth: 0,
    collectedTrend: [] as number[],
    outstanding: 0,
    openingBalances: 0,
    totalBilled: 0,
    activeStudents: 0,
    studentDelta: 0,
    mpesa: [] as MpesaTxn[],
  });

  useEffect(() => {
    if (!schoolId) return;
    const today = new Date();
    const todayStr = today.toISOString().split("T")[0];
    const weekAgo = new Date(today.getTime() - 7 * 86400000).toISOString().split("T")[0];
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1).toISOString();
    const sixMonthsAgo = new Date(today.getFullYear(), today.getMonth() - 5, 1).toISOString();

    (async () => {
      const [schoolRes, absRes, defRes, admRes, invMonthRes, invAllRes, studentsRes, mpesaRes, invTrendRes] = await Promise.all([
        supabase.from("tenants").select("currency_code").eq("id", schoolId).maybeSingle(),
        supabase.from("attendance").select("id, student_id", { count: "exact" }).eq("tenant_id", schoolId).eq("date", todayStr).eq("status", "absent"),
        supabase.from("invoices").select("student_id").eq("tenant_id", schoolId).in("status", ["overdue", "issued", "partial"]).gt("balance", 0).lte("due_date", todayStr).gte("due_date", weekAgo),
        supabase.from("applications").select("id", { count: "exact", head: true }).eq("tenant_id", schoolId).eq("status", "under_review"),
        supabase.from("payments").select("amount").eq("tenant_id", schoolId).eq("status", "confirmed").gte("paid_at", monthStart),
        supabase.from("invoices").select("total, amount_paid, balance, status, is_opening_balance").eq("tenant_id", schoolId).not("status", "in", "(draft,cancelled,written_off)"),
        supabase.from("students").select("id, created_at", { count: "exact" }).eq("tenant_id", schoolId).eq("enrollment_status", "active"),
        supabase.from("payments").select("id, payment_number, reference, amount, paid_at, student_id").eq("tenant_id", schoolId).eq("method", "mpesa").eq("status", "confirmed").gte("paid_at", todayStr).order("paid_at", { ascending: false }).limit(5),
        supabase.from("payments").select("amount, paid_at").eq("tenant_id", schoolId).eq("status", "confirmed").gte("paid_at", sixMonthsAgo),
      ]);

      const cur = (schoolRes.data as any)?.currency_code || "KES";
      setCurrency(cur);

      const defaulterStudents = new Set((defRes.data || []).map((r: any) => r.student_id));
      const collectedMonth = (invMonthRes.data || []).reduce((s, i: any) => s + Number(i.amount || 0), 0);

      const all = invAllRes.data || [];
      const totalBilled = all.reduce((s, i: any) => s + Number(i.total || 0), 0);
      const outstanding = all.reduce((s, i: any) => s + Number(i.balance || 0), 0);

      const activeStudents = studentsRes.count || 0;
      const ninetyDaysAgo = new Date(today.getTime() - 90 * 86400000);
      const newStudents = (studentsRes.data || []).filter((s: any) => new Date(s.created_at) >= ninetyDaysAgo).length;

      // Sparkline: collections per month for last 6 months
      const trend: Record<string, number> = {};
      for (let i = 5; i >= 0; i--) {
        const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
        trend[`${d.getFullYear()}-${d.getMonth()}`] = 0;
      }
      (invTrendRes.data || []).forEach((inv: any) => {
        const d = new Date(inv.paid_at);
        const k = `${d.getFullYear()}-${d.getMonth()}`;
        if (k in trend) trend[k] += Number(inv.amount || 0);
      });

      // Fetch student names for mpesa
      const studentIds = [...new Set((mpesaRes.data || []).map((m: any) => m.student_id).filter(Boolean))];
      let nameMap: Record<string, string> = {};
      if (studentIds.length) {
        const { data: studs } = await supabase.from("students").select("id, first_name, last_name").in("id", studentIds);
        (studs || []).forEach((s: any) => { nameMap[s.id] = `${s.first_name} ${s.last_name}`; });
      }
      const mpesa: MpesaTxn[] = (mpesaRes.data || []).map((m: any) => ({
        id: m.id,
        sender: m.reference || m.payment_number || "M-Pesa",
        amount: Number(m.amount),
        student: nameMap[m.student_id] || "—",
        at: formatDistanceToNow(new Date(m.paid_at), { addSuffix: true }),
      }));

      setData({
        absencesToday: absRes.count || 0,
        defaultersWeek: defaulterStudents.size,
        pendingAdmissions: admRes.count || 0,
        collectedMonth,
        collectedTrend: Object.values(trend),
        outstanding,
        openingBalances: openingBalanceOutstanding(all as any[]),
        totalBilled,
        activeStudents,
        studentDelta: newStudents,
        mpesa,
      });

      try {
        const split = await fetchProgrammeBreakdown(schoolId);
        setProgrammeSplit(split);
      } catch {
        setProgrammeSplit(null); // the tile still shows the total; the split is simply left out
      }
    })();
  }, [schoolId]);

  const fmtMoney = (n: number) => {
    if (n >= 1_000_000) return `${currency} ${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 10_000) return `${currency} ${(n / 1000).toFixed(0)}K`;
    return `${currency} ${n.toLocaleString()}`;
  };

  const outstandingPct = data.totalBilled > 0 ? Math.round((data.outstanding / data.totalBilled) * 100) : 0;

  return (
    <div className="space-y-6 max-w-7xl">
      <SetupResumeBanner />
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Welcome back, {firstName}</h1>
          <p className="text-sm text-muted-foreground mt-1 tabular-nums">
            {dateLabel} <span className="mx-1 opacity-50">•</span> Week {weekOfTerm} of Term {term}
          </p>
        </div>
      </motion.div>

      {/* Progressive onboarding hints */}
      <div className="grid gap-3 md:grid-cols-2">
        <ProgressiveHint
          id="hint-first-sms"
          showWhenTaskIncomplete="comms"
          title="You haven't sent your first message"
          body="Connect SMS or WhatsApp and send a test to yourself in under 2 minutes."
          cta="Set up messaging"
          route="/communication/whatsapp"
        />
        <ProgressiveHint
          id="hint-mpesa"
          showWhenTaskIncomplete="fees"
          title="Connect M-Pesa to automate fee collection"
          body="Payments auto-reconcile to invoices the moment parents pay."
          cta="Connect M-Pesa"
          route="/finance/mobile-money"
        />
        <ProgressiveHint
          id="hint-students"
          showWhenTaskIncomplete="students"
          title="Add your real students"
          body="Import from Excel with AI column mapping — demo data stays until you do."
          cta="Import students"
          route="/students/import"
        />
        <ProgressiveHint
          id="hint-staff"
          showWhenTaskIncomplete="staff"
          title="Assign a class teacher"
          body="Each class needs a teacher to mark attendance and post grades."
          cta="Add staff"
          route="/staff"
        />
      </div>

      {/* Row 1: Today's focus */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Today's Focus</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <ActionTile delay={0.05} title="Today's Absences" value={data.absencesToday.toLocaleString()} cta="View list" icon={UserX} color="warning" to="/attendance?filter=absent&date=today" />
          <ActionTile delay={0.1} title="Fee Defaulters This Week" value={data.defaultersWeek.toLocaleString()} cta="Send reminders" icon={AlertTriangle} color="destructive" to="/finance/invoices" />
          <ActionTile delay={0.15} title="Pending Admissions" value={data.pendingAdmissions.toLocaleString()} cta="Review applications" icon={FileText} color="info" to="/admissions?status=under_review" />
        </div>
      </div>

      {/* Row 2: Financial pulse */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Financial Pulse</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <ActionTile
            delay={0.2}
            title="Collected This Month"
            value={fmtMoney(data.collectedMonth)}
            cta="View payments"
            icon={Wallet}
            color="success"
            to="/finance-reports?view=collections&range=month"
            hint={<Sparkline data={data.collectedTrend} />}
          />
          <ActionTile
            delay={0.25}
            title="Outstanding Fees"
            value={fmtMoney(data.outstanding)}
            cta="View invoices"
            icon={Receipt}
            color="warning"
            to="/finance/invoices"
            hint={<span>Opening balances: {fmtMoney(data.openingBalances)} · {outstandingPct}% of total billed</span>}
          />
          <ActionTile
            delay={0.3}
            title="Active Students"
            value={data.activeStudents.toLocaleString()}
            cta="View students"
            icon={Users}
            color="primary"
            to="/students?status=active"
            tooltip={programmeSplit && programmeSplit.length > 0 ? (
              <div className="space-y-1 text-xs" aria-label={breakdownText(programmeSplit)}>
                <p className="font-semibold">Active students by programme</p>
                {programmeSplit.map((c) => (
                  <div key={c.programme ?? "none"} className="flex justify-between gap-6 tabular-nums">
                    <span>{c.programme ? PROGRAMME_LABELS[c.programme] : "Not in a programme yet"}</span><span>{c.count}</span>
                  </div>
                ))}
                <div className="flex justify-between gap-6 border-t border-border pt-1 font-semibold tabular-nums">
                  <span>Total</span><span>{programmeSplit.reduce((a, c) => a + c.count, 0)}</span>
                </div>
              </div>
            ) : undefined}
            hint={<span className={data.studentDelta > 0 ? "text-success" : "text-muted-foreground"}>{data.studentDelta > 0 ? `+${data.studentDelta}` : data.studentDelta} vs last term</span>}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2"><RevenueChart /></div>
        <RecentActivity />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-3"><MpesaPanel txns={data.mpesa} currency={currency} /></div>
      </div>
    </div>
  );
}
