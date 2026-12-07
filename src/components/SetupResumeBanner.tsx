import { useState } from "react";
import { Link } from "react-router-dom";
import { Rocket, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useSetupChecklist } from "@/hooks/useSetupChecklist";
import { dismissSetupBanner, readBannerDismissed, remainingText, showSetupBanner } from "@/lib/landing";

/** Dashboard reminder while setup is unfinished; dismissing hides it for 7 days for this user. */
export function SetupResumeBanner() {
  const { user } = useAuth();
  const { tasks, percent, loading } = useSetupChecklist();
  const [dismissedAt, setDismissedAt] = useState<number | null>(() => (user?.id ? readBannerDismissed(user.id) : null));

  if (loading || !user?.id || !showSetupBanner({ percent, dismissedAt })) return null;
  const remaining = tasks.filter((t) => !t.done).map((t) => t.label);

  return (
    <div data-testid="setup-resume-banner" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
          <Rocket className="h-4 w-4 text-primary" />
        </div>
        <p className="text-sm text-foreground">
          <span className="font-medium">Your school setup is {percent}% complete.</span>{" "}
          <span className="text-muted-foreground">{remainingText(remaining)}</span>
        </p>
      </div>
      <div className="flex items-center gap-1">
        <Button asChild size="sm"><Link to="/setup">Resume setup</Link></Button>
        <Button
          size="icon" variant="ghost" className="h-8 w-8" aria-label="Dismiss setup reminder"
          onClick={() => { const now = Date.now(); dismissSetupBanner(user.id, now); setDismissedAt(now); }}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

export default SetupResumeBanner;
