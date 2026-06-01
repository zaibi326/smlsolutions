# Inboxly — Audit Result & Gap-Fill Plan

Maine pura system scan kiya. Neeche **audit summary** + sirf woh gaps hain jo abhi missing/half-done hain. Approve karo to seedha implement kar deta hoon — kuch bhi rebuild nahi hoga.

---

## 1. Audit Summary (what already exists)

| Area | Status | Notes |
|---|---|---|
| Lead capture — Meta Lead Ads | ✅ Done | `api/public/hooks/meta-lead-ads.ts` |
| Lead capture — LinkedIn | ✅ Done | `api/public/hooks/linkedin-lead-forms.ts` |
| Website forms | ✅ Done | `lead-forms.functions.ts` + `v1/forms.$slug.ts` |
| Manual lead entry | ✅ Done | contacts.tsx |
| API imports | ✅ Done | `api-keys` + `v1/leads.ts` |
| Source / campaign / assigned agent | ✅ Schema present | columns on `contacts` |
| Contact timeline | ✅ Done | `timeline.functions.ts` + sheet |
| Appointments + Google/Outlook sync | ✅ Done | oauth callbacks + `calendar-sync.server.ts` |
| Reminders 24h/1h + post-meeting | ✅ Done | `appointment-reminders.server.ts` |
| Follow-up 1h/24h/72h/7d | ✅ Done | `followup.server.ts` + sequences |
| Escalations (internal + email + WA + optional webhook) | ✅ Just shipped | last turn |
| AI scoring / hot-lead / summary / intent | ✅ Done | `whatsapp-pipeline.server.ts` |
| Projects + tasks + templates | ✅ Done | projects + project_tasks tables |
| Analytics + revenue | ✅ Done | analytics + revenue-analytics |
| Workflows engine + runs | ✅ Done | `workflows.server.ts` |
| Integrations (Twilio/Meta/SMTP/Google/Outlook/AI) | ✅ Done | `integrations` table + health |
| Roles (admin/manager/sales/member) | ✅ Done | `user_roles`, `has_role`, sidebar gating |
| Webhooks out + API keys | ✅ Done | `webhook_endpoints` + `api_keys` |
| In-app notifications + bell + realtime | ✅ Done | `notifications` + `NotificationBell` |
| Knowledge base + RAG | ✅ Done | `kb_documents` + `kb_chunks` |
| Invoices / Proposals UI | ✅ Done | Stripe gated as "Coming soon" |
| Client portal | ✅ Done | `portal.$token.tsx` |
| Voice / call recordings | ✅ Skeleton | `voice.server.ts` + `twilio-voice.ts` |

---

## 2. Real Gaps (these will be implemented)

### G1 — Manager / Team Activity Feed
Schema has `lead_activities` and `workflow_runs` but no dedicated **manager activity stream** UI. Add:
- `manager.functions.ts → getTeamActivity()` aggregating: new leads, replies sent, appointments, completed reminders, workflow runs, escalations — grouped per agent, last 7 days.
- New section in `team.tsx`: "Live activity" with per-agent counters + recent events list, 30s refresh.

### G2 — Missed-appointment handling
Reminders engine doesn't auto-mark **no-shows**. Add to `appointment-reminders.server.ts`:
- If `status='confirmed'` and `scheduled_at + duration + 15min < now` and no `outcome` → set `status='missed'`, emit `appointment_missed` notification, create escalation reminder, push to `lead_activities`.

### G3 — Email open / link-click tracking
Currently emails go out but no open/click signal. Add:
- `email_events` table (event, message_id, contact_id, ts).
- `api/public/hooks/email-events.ts` route for SMTP provider postbacks (generic JSON + optional HMAC).
- Tracking pixel injected by `email-sender.server.ts` (`<img src="/api/public/track/open/{id}.gif">`) and link rewriter for clicks.
- Surface counts in `analytics.tsx` ("Email engagement" card).

### G4 — SMS delivery reports
Twilio status callback not wired. Add:
- `api/public/hooks/twilio-status.ts` — verify Twilio signature, update `messages.status` (`queued/sent/delivered/failed`), emit `workflow_failed` notification on failure.
- Setup hint banner in Settings → Integrations → Twilio with the URL.

### G5 — Inactive-lead auto detect
Followup engine handles stages, but contacts that **never** entered a sequence and have no inbound msg for 14d are silent. Add nightly job inside `runFollowups`:
- Flag `contacts` with `last_contacted_at < now-14d` and `lead_stage NOT IN ('won','lost')` → push to `inactive` view + in-app notification once per contact (idempotent via `metadata.flag`).

### G6 — Project weekly digest
We have `weekly-digest.ts` hook but it only covers leads/revenue. Extend to include:
- Open milestones, overdue tasks, projects due this week.
- Send via email to workspace admin + manager role.

### G7 — Multi-business / workspace switcher polish
`WorkspaceSwitcher` exists but `workspace.functions.ts → listMyWorkspaces` returns only owned + invited; add **active workspace persistence** in localStorage and pass through to server fns via header `x-workspace-id` honored in `auth-middleware` (fallback to owner_id). This unlocks true multi-business without rebuild.

### G8 — Future-ready skeletons (architecture only, no UI work)
Per spec, prepare scaffolding (no full impl):
- `payments.server.ts` already has Stripe stub → add `paddle.server.ts` empty adapter with same interface.
- `voice.server.ts` already handles inbound; add `outbound_call()` stub function.
- `esign.server.ts` already exists; expose `requestSignature()` typed interface used by proposals.
- All marked with `// SCAFFOLD — not wired to UI yet`.

---

## 3. Out of scope (explicitly skipped)
- Rebuilding any existing page.
- Visual redesign.
- Removing Slack/Zapier webhook (already optional after last turn).
- Activating Stripe checkout (kept as "Coming soon" per your earlier instruction).
- Building new AI chatbot / voice AI / payment UI — only scaffolds per spec.

---

## 4. Database changes (one migration)

```text
CREATE TABLE email_events (id, owner_id, message_ref, contact_id, event, url, ts, metadata)
  + RLS + GRANTs
ALTER TABLE messages ADD COLUMN delivered_at, failed_reason
ALTER TABLE contacts ADD COLUMN inactive_flagged_at
```

That's it — schema mostly already supports everything else.

---

## 5. Files touched

**New**
- `src/lib/email-tracking.server.ts`
- `src/routes/api/public/hooks/email-events.ts`
- `src/routes/api/public/hooks/twilio-status.ts`
- `src/routes/api/public/track/open.$id.ts`
- `src/routes/api/public/track/click.$id.ts`
- `src/lib/paddle.server.ts` (scaffold)
- migration file

**Edited (surgical)**
- `appointment-reminders.server.ts` (G2)
- `followup.server.ts` (G5)
- `manager.functions.ts` (G1)
- `team.tsx` (G1 UI section)
- `analytics.tsx` (G3 card)
- `weekly-digest.ts` (G6)
- `auth-middleware.ts` (G7 — accept `x-workspace-id`)
- `WorkspaceSwitcher.tsx` (G7 persistence)
- `email-sender.server.ts` (G3 pixel + link rewrite)
- `voice.server.ts`, `esign.server.ts` (G8 stubs)

---

**Approve karo to migration submit karke baki sab ek ke baad ek ship kar deta hoon — koi existing flow break nahi hoga.**
