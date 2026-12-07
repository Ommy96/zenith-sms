# Stage 2 roadmap
## Ocean Breeze palette
- [x] Colour settings, logo files, icons, social image, landing, charts, chips, PDFs (deployed) and email header switched to navy / sky blue / mint
- [x] Checked landing, login and parent login in the browser; hex search shows no old brand colours left in app code
- [ ] Publish so the new social image, icons and email logo go live (owner's action)
- [ ] Signed-in checks: sidebar, dashboard, downloaded receipt/invoice/statement, sent email, home-screen icon, WhatsApp preview (blocked: external unmanaged sign-in / needs publish)
## Delete buttons and landing rule
- [x] Delete for guardians (new permission, School Admin + Super Admin), students (blocked when fee records exist — owner confirmed) and staff, through permission-checked database functions
- [x] Landing rule (setup only under 50% with no session in 7 days) and dismissible dashboard setup banner; top-bar badge unchanged
- [x] Rollback-only database trial: teacher refused, admin delete leaves no orphan links, child kept (nothing saved)
- [ ] Signed-in walkthrough steps 1–9, including deleting Edwin Sifuna and Jennifer Awino (blocked: external unmanaged sign-in; owner to click through)
- [ ] Top-bar badge's "Open Setup Wizard" button opens the older /onboarding screen, not /setup (left unchanged as instructed — owner to decide)
## Kenya 2026 compliance corrections
- [x] NEMIS → KEMIS in the database (student UPI, school code), background functions and every screen; old page address redirects
- [x] KCPE removed (column was empty); KPSEA and KJSEA index numbers added; KCSE kept and noted as 8-4-4 only; KJSEA shows for Grade 9 only (owner confirmed)
- [x] KEMIS readiness page with missing-data list, row links that mark the missing fields, and CSV export
- [ ] KEMIS submission file in the Ministry's format (deferred: official column layout not confirmed)
- [ ] `kemis-import`, `kemis-credentials` and `compliance-export` do not work with the rebuilt database (old membership table and permission check; no credentials table) — separate repair job
- [ ] Signed-in walkthrough steps 1–6 and the two screenshots (blocked: external unmanaged sign-in)
## Programme grouping
- [x] Programme on grade levels and fee structures, programmes-offered table (Karama seeded), existing grade levels placed
- [x] Settings → School "Programmes offered"; Classes, Grade Levels and Fee Structures grouped; dashboard split; student report filter
- [x] Ten Junior Secondary learning areas added for Karama (curriculum list was empty)
- [ ] Junior Secondary strands and sub-strands (needs a separate seeding job with the KICD content)
- [ ] Karama's three classes have no grade level, so they sit under "No programme yet" until one is chosen on the Classes tab (owner's choice)
- [ ] Signed-in walkthrough steps 1–8 and the two screenshots (blocked: external unmanaged sign-in)
## Academic year and term creation
- [x] Single-current triggers run before the save; date rules for terms and years; Ministry calendar defaults table (Kenya 2027, unverified)
- [x] Shared year/term rules and screens used by the setup wizard and Academics → Calendar; plain-language errors
- [x] Rollback-only database trial in a temporary second school (nothing kept); 21 calendar tests pass
- [ ] Signed-in click-through as Karama and as a real second school (blocked: external unmanaged sign-in)
- [ ] Attendance registers do not read the school calendar yet, so half-term days are stored but not skipped (outside this brief)
## Opening balances (onboarding)
- [x] Reserved Opening Balance fee item, invoice flag, atomic save rules; trial run on Karama data rolled back (nothing saved)
- [x] Settings → Onboarding tab (manual + CSV), brought-forward badge, Outstanding sub-line, statement first line
- [ ] Signed-in walkthrough steps 1–8 and the three screenshots (blocked: external unmanaged sign-in)
- [ ] Legacy /finance-reports page not updated (it reads tables that no longer exist)
## Finalized Zenith identity
- [x] Create supplied Stepped Summit SVG lockups, favicons, home-screen icons and social preview
- [x] Rebuild landing, replace sidebar product mark, preserve school logos and add portal attribution
- [x] Add email headers and PDF footer monograms without altering delivery or layouts
- [x] Verify desktop/mobile landing, asset dimensions and loading, rendered sample PDF footer and email header; preview build OK
- [ ] Verify signed-in sidebar, parent attribution, regenerated receipt and delivered email (blocked: external unmanaged sign-in and live delivery access)
- [ ] Replace placeholder legal email links with approved Privacy/Terms pages (blocked: approved legal content not supplied)

## School logo access
- [x] Diagnose bucket privacy, logo policies, and Karama logo path
- [ ] Make only tenant-logos publicly readable (blocked: workspace public_buckets_blocked; owner/admin must allow public buckets in Settings → Privacy & Security)
- [x] Implement private fallback: own-school parent read policy, 24-hour cached logo links, initials on image failure; admin helper unchanged
- [x] Verify all four buckets remain private; anonymous URLs return HTTP 400; seven portal tests pass and build OK
- [ ] Verify signed-in admin/parent display and upload permissions (blocked: external unmanaged sign-in)

- [x] Add staff management permission and secure invite acceptance linking
- [x] Build classes list/create/detail and class-subject assignment
- [x] Build subjects list/create and 16-subject CBC seed
- [x] Build staff list/create/edit/detail and invitation flow
- [x] Wire routes/sidebar and preserve legacy staff links
- [ ] Verify authenticated acceptance paths (blocked: external unmanaged sign-in)

## Stage 3 (students, guardians, enrollment)
- [x] Built; signed-in acceptance steps 1-16 pending user test (external sign-in)

## Stage 4 — Fees, Invoices, Payments
- [x] Fees (items, structures, assignments), invoices, payments, receipts, invoice PDF built
- [ ] Acceptance steps 1–25 — needs signed-in test by user (external sign-in)

## Parent portal (6 pages)
- [x] DB: parent read access for activity, attendance dates, school info, guardian messages; self-edit profile
- [x] Portal layout + Dashboard, Fees, Attendance, Report Cards, Messages, Profile
- [x] Report card downloads via download proxy
- [x] WhatsApp template sends + OTP WhatsApp-first with SMS fallback; login wording
- [x] Rebuild fee reminder job for current schema, WhatsApp-first and daily deduplication
- [x] Verify isolated full dry-run flow, tier boundaries, duplicate skip and tenant opt-out; 15 tests pass
- [x] Invoke deployed worker twice safely; HTTP 200, zero errors, unauthorized request HTTP 401
- [ ] Live reminder/message read-back (blocked: no overdue invoices; Brian due 22 October, live invoice unchanged)
- [ ] Custom school send-time execution (blocked: retained single daily 08:00 EAT schedule; requires separate scheduling decision)
- [ ] Real WhatsApp delivery (blocked: user must submit three Meta Utility templates and configure provider credentials; dry-run flag untouched)
- [ ] Test parent account (blocked: needs Brian's WhatsApp number)
- [ ] Phone/email change with verification (deferred — parents told to contact school)
- [ ] Parent signed-in walkthrough + 375px dashboard screenshot (blocked: needs test parent)
