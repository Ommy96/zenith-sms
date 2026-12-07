/** Where an admin lands after signing in, and when the dashboard setup banner shows. */

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const SETUP_NUDGE_BELOW = 50;

const sessionKey = (userId: string) => `zenith.last_session.${userId}`;
const bannerKey = (userId: string) => `zenith.setup_banner_dismissed.${userId}`;

function readTime(key: string): number | null {
  try {
    const raw = window.localStorage.getItem(key);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  } catch { return null; }
}
function writeTime(key: string, at: number) {
  try { window.localStorage.setItem(key, String(at)); } catch { /* storage unavailable */ }
}

/**
 * Setup wizard only for a school under 50% set up whose admin has had no session
 * in the last 7 days; everyone else goes to the dashboard.
 */
export function landingPath(opts: { percent: number | null | undefined; lastSessionAt: number | null; now?: number }): "/setup" | "/app" {
  const now = opts.now ?? Date.now();
  const percent = opts.percent ?? 0;
  const recentSession = opts.lastSessionAt != null && now - opts.lastSessionAt < WEEK_MS;
  return percent < SETUP_NUDGE_BELOW && !recentSession ? "/setup" : "/app";
}

export const readLastSession = (userId: string) => readTime(sessionKey(userId));
export const markSession = (userId: string, now = Date.now()) => writeTime(sessionKey(userId), now);

export function showSetupBanner(opts: { percent: number; dismissedAt: number | null; now?: number }): boolean {
  if (opts.percent >= 100) return false;
  const now = opts.now ?? Date.now();
  return opts.dismissedAt == null || now - opts.dismissedAt >= WEEK_MS;
}

export const readBannerDismissed = (userId: string) => readTime(bannerKey(userId));
export const dismissSetupBanner = (userId: string, now = Date.now()) => writeTime(bannerKey(userId), now);

/** "Fee structure and Communications still need attention." */
export function remainingText(labels: string[]): string {
  if (!labels.length) return "A few items still need attention.";
  if (labels.length === 1) return `${labels[0]} still needs attention.`;
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]} still need attention.`;
}
