# Inboxly AI CRM — Audit + Phase 10 Upgrade Plan

## Part 1 — Audit of current system

Based on the existing codebase (server fns, routes, tables), here is the honest status of every area you listed.

### ✅ Fully working (keep, don't rebuild)
- **AI Inbox** — `inbox.tsx` + `inbox.functions.ts` + `inbox.queries.ts`, realtime with throttled invalidation, channel badges, timeline drawer, saved views.
- **AI Replies** — `ai-suggestions.functions.ts`, `whatsapp-pipeline.server.ts`, multi-provider routing (`ai.server.ts`: Lovable, OpenAI, OpenRouter, Anthropic, Gemini).
- **Contacts CRM** — virtual table, filters, tags, lead score, saved views, timeline.
- **Pipeline** — Kanban with drag/drop stages, deal value, CSV export, channel badge, timeline.
- **Analytics** — `analytics.functions.ts` + `crm.functions.ts` (funnel, response rate, conversion, meetings, overdue).
- **Reminders** — CRUD + completion + escalation.
- **Knowledge Base** — file upload to `kb-files` bucket, chunking, embeddings (`match_kb_chunks`).
- **Appointments** — CRUD, reminders cron (`run-appointment-reminders`), Google + Outlook calendar sync.
- **Agent Prompts** — CRUD + A/B variants + usage tracking.
- **Settings / Integrations** — Twilio, Meta WhatsApp, Meta Messenger/IG, Google Calendar OAuth, Outlook OAuth.
- **API Keys** — hashed keys, public `/api/public/v1/leads` and `/v1/events`.
- **Webhooks (outbound)** — `webhook_endpoints` + `webhook_deliveries` + `webhooks-out.server.ts`.
- **Team + Roles** — `user_roles` (admin/manager/sales/member), `team_members`, `team_invites`, `is_workspace_member()` security definer.
- **Workflows engine** — `workflows.functions.ts` + `workflows.server.ts` with triggers + actions.
- **Notifications** — table + bell + server helpers.
- **SLA + Timeline + Saved Views** — Phase 9 just shipped.

### ⚠️ Partial / needs completion
1. **Lead capture sources**
   - ✅ Public API `/api/public/v1/leads` works.
   - ❌ **Meta Lead Ads webhook** — not wired (webhook only handles Messenger/IG DMs).
   - ❌ **LinkedIn Lead Gen Forms** — no endpoint.
   - ❌ **Generic website form embed** — no public form-submit endpoint with anti-spam.
2. **Campaign + source attribution** — `contacts.campaign_name` + `lead_source` columns exist but no UI to filter/report by them.
3. **Email channel** — schema supports `channel='email'` but no SMTP inbound parser; only outbound `email-sender.server.ts`.
4. **Appointment confirmations** — reminders cron exists, but no automatic confirmation email/SMS on booking.
5. **Follow-up cadences** — `followup.server.ts` runs but no UI to configure 24h / 72h / 7d sequences per workspace.
6. **AI auto-tagging + buying intent** — `qualifyLead()` extracts it, stored on `conversations.buying_intent`, but not surfaced in Inbox list filters.
7. **Project management** — tables exist (`projects`, `project_tasks`) + route, but no onboarding checklist template, no milestones, no weekly digest.
8. **Integration health** — `last_tested_at`, `status`, `last_error` columns exist; no unified "Connection Health" panel.
9. **Role-based route guards** — roles stored, but routes don't restrict by role (manager-only dashboards, etc.).
10. **Notification preferences** — `business_profiles.notification_prefs` exists but no UI toggles.

### ❌ Missing entirely
- Meta Lead Ads ingestion endpoint
- LinkedIn Lead Forms ingestion endpoint
- Public website-form endpoint (`/api/public/v1/forms/:slug`) with hCaptcha-style honeypot
- Follow-up sequence builder UI (24h/72h/7d templates)
- Connection Health dashboard
- Role-gated routes/components
- Project onboarding checklist templates
- Weekly project digest cron
- Notification preferences UI

---

## Part 2 — Phase 10 Implementation (this batch)

Scope kept tight: backend completion + the highest-value missing pieces. Future-only items (voice AI, client portal, payments, e-sign) get scaffolded folders/tables only, no UI.

### A. Lead capture completion
1. **`/api/public/hooks/meta-lead-ads`** — Meta Lead Ads webhook. Verifies `X-Hub-Signature-256` against `META_APP_SECRET`. On `leadgen` event, fetches the lead via Graph API using stored page token, maps fields → `contacts` row with `lead_source='meta_lead_ads'`, fires `lead.created` workflow trigger + outbound webhook.
2. **`/api/public/v1/forms/:formId`** — generic website-form endpoint. Owner pre-creates a form record (`lead_forms` table) with allowed origins + honeypot field name. POST validated with Zod, rate-limited via existing `api_keys` pattern (per-form token).
3. **`/api/public/hooks/linkedin-lead-forms`** — accepts LinkedIn Lead Sync push (or scheduled pull when token present). Same mapping as Meta.

New migration: `lead_forms` table (id, owner_id, name, slug, allowed_origins[], honeypot_field, redirect_url, is_active) + grants + RLS + form-submission counter.

### B. Follow-up sequences
- New table `followup_sequences` (owner_id, name, trigger_stage, steps jsonb) + RLS.
- Extend `followup.server.ts` to read sequence steps (24h/72h/7d) instead of hardcoded interval.
- Add `/sequences` route with a simple template editor (3 steps, channel per step, message body).

### C. Integration health panel
- New `getIntegrationHealth` server fn: aggregates `whatsapp_settings`, `meta_messaging_settings`, `integrations`, `google_oauth_tokens` into a single status list (provider, connected, last_tested, last_error, last_inbound).
- Add "Connection Health" card to `settings.tsx` with per-provider Test buttons (reuses existing test endpoints).

### D. Role-based guards
- Add `useRole()` hook + `<RoleGate roles={['admin','manager']}>` component reading from `user_roles` via `me.functions.ts`.
- Gate `/team`, `/analytics`, `/business` to admin/manager; show "Access restricted" fallback for sales agents.

### E. Notification preferences UI
- Add Preferences tab in `settings.tsx` reading/writing `business_profiles.notification_prefs` (email_new_lead, email_hot_lead, email_appointment, email_escalation, inapp_all).

### F. Appointment auto-confirmation
- On `appointments` insert (server fn `createAppointment` already exists), enqueue confirmation email via `email-sender.server.ts` and WhatsApp message via `whatsapp-pipeline.server.ts` if channel known.

### G. Buying-intent filter in Inbox
- Add a chip filter row to Inbox header: Hot / Warm / Urgent — filters by `conversations.urgency` + `buying_intent`.

### H. Project onboarding template
- New server fn `createProjectFromTemplate` that inserts a project + 6 default tasks (Kickoff, Requirements, Setup, Build, QA, Handoff).

### I. Weekly project digest cron
- New `/api/public/hooks/weekly-digest` route → per workspace, emails owner a summary of open projects, overdue tasks, won deals, SLA breaches.

### J. Future-ready stubs (architecture only)
- Create empty `src/lib/voice.server.ts`, `src/lib/payments.server.ts`, `src/lib/proposals.server.ts`, `src/lib/esign.server.ts` with `// TODO Phase 11+` comments so future expansion has stable entry points.

---

## Part 3 — Technical notes

- **All new endpoints** live under `src/routes/api/public/` (no auth required by platform, security enforced in handler with signature verification + Zod).
- **Lead-source tracking** flows: webhook → `contacts.lead_source` + `lead_source_at` + `campaign_name` → workflow trigger `lead.created` → outbound webhook + AI qualification job.
- **Migrations**: 2 new tables (`lead_forms`, `followup_sequences`) — both with GRANTs + RLS scoped to `auth.uid()` and admin role.
- **No breaking changes** to existing routes, components, or types files.

---

## What I will NOT do in this batch
- Rebuild any working page.
- Touch `src/integrations/supabase/{client,types,auth-middleware,auth-attacher,client.server}.ts`.
- Build voice AI, client portal, Stripe checkout, proposal/e-sign UIs (only scaffold files).
- Change existing design tokens or theme.

Approve and I'll ship A–J in order, starting with the migration.
