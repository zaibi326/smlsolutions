# Production Upgrade Plan — Phase 1

Scope: Calendly, Google Calendar, Workflow Engine + Job Queue + Follow-ups. Stripe ko alag turn me karenge.

## 1. Calendly Integration

**Credentials needed from you:**
- Calendly Personal Access Token (Settings → Integrations → API & Webhooks)
- Calendly webhook signing key (auto-generate karenge subscription create karte waqt)

**Build:**
- `src/lib/calendly.functions.ts` — server fn: `createCalendlyWebhook`, `listCalendlyEvents`, `disconnectCalendly`
- `src/routes/api/public/webhooks/calendly.ts` — signed webhook receiver
  - Verify `Calendly-Webhook-Signature` (HMAC-SHA256)
  - Events: `invitee.created`, `invitee.canceled`
  - Match lead by email/phone → create `appointments` row → advance stage to `qualified` → log activity → enqueue 24h reminder
- `src/routes/_authenticated/settings.calendly.tsx` — connect/disconnect UI
- Store token in `integrations` table (encrypted via service role write)

## 2. Google Calendar Sync (per-user OAuth)

**Credentials needed from you:**
- Google OAuth Client ID + Secret (Google Cloud Console → Calendar API enabled, redirect URI: `https://<project>.lovable.app/api/public/oauth/google/callback`)

**Build:**
- `src/routes/api/public/oauth/google/start.ts` — initiate flow, store state in `google_oauth_states`
- `src/routes/api/public/oauth/google/callback.ts` — exchange code, store tokens in `google_oauth_tokens` (already exists)
- `src/lib/google-calendar.functions.ts` — `syncAppointmentToGoogle`, `listBusySlots`, `refreshGoogleToken`
- Auto-sync hook: jab `appointments` insert ho with `owner` connected, push to Google Calendar; store `google_event_id`
- Availability check before booking (used by Calendly flow)
- `src/routes/_authenticated/settings.google.tsx` — connect UI + sync toggle

## 3. Workflow Engine + Job Queue + Follow-ups

**Approach:** pg_cron + `delivery_logs`/new `job_queue` table for delayed jobs. No external dependency.

**DB migration:**
```sql
-- job_queue: persistent delayed jobs
CREATE TABLE public.job_queue (
  id uuid PK, owner_id uuid, contact_id uuid,
  job_type text,           -- followup_24h | followup_72h | followup_7d | workflow_action | reminder
  payload jsonb,
  run_at timestamptz,
  status text DEFAULT 'pending',  -- pending|running|done|failed|canceled
  attempts int DEFAULT 0,
  last_error text,
  created_at, updated_at
);
CREATE INDEX ON job_queue (status, run_at);

-- workflow_events: canonical event log that drives workflow engine
CREATE TABLE public.workflow_events (
  id uuid PK, owner_id uuid, contact_id uuid,
  event_type text,         -- lead_created|lead_qualified|appointment_booked|proposal_sent|proposal_accepted|invoice_created|invoice_paid|project_created|project_completed
  payload jsonb, created_at
);
```

**Triggers (DB-side, already partly built — extend):**
- `contacts AFTER INSERT` → emit `lead_created` + enqueue 24h/72h/7d follow-ups
- `contacts AFTER UPDATE OF lead_stage` → emit `lead_qualified` when stage becomes qualified
- `appointments AFTER INSERT` → emit `appointment_booked` + advance stage + cancel pending follow-ups (mark superseded)
- `proposals/invoices/projects` triggers already exist → extend to also insert into `workflow_events`
- `messages AFTER INSERT` (inbound) → cancel all pending follow-ups for that contact

**Workers (server route called by pg_cron every minute):**
- `src/routes/api/public/hooks/job-runner.ts` — pick `pending` jobs where `run_at <= now()`, mark `running`, execute by `job_type`, mark `done`/`failed`
- Job handlers in `src/lib/jobs/`:
  - `followup.ts` — send templated email/WhatsApp via existing channels, log to `delivery_logs`
  - `workflow-action.ts` — execute steps from `workflow_actions` table
  - `reminder.ts` — push to `notifications`
- `src/routes/api/public/hooks/workflow-dispatcher.ts` — drain unprocessed `workflow_events`, match `workflows` rules, enqueue actions

**pg_cron:** two jobs every minute calling job-runner and workflow-dispatcher with `apikey: <anon>`.

## 4. Activity Logging
All triggers already call `crm_log_activity`. Extending to cover proposal_viewed (already in client portal route) and project_completed (new trigger on `projects.status = completed`).

## 5. CRM Memory
Add `contacts.collected_data jsonb` (merged from every channel: form, AI qualification, Calendly, proposal). New `src/lib/crm-memory.ts` helper: `getContactMemory(contactId)` returns merged dict; AI prompts updated to pre-fill from memory.

---

## Order of execution
1. Run DB migration (job_queue, workflow_events, triggers, pg_cron)
2. Build job-runner + workflow-dispatcher routes
3. Build Calendly webhook + settings UI (waits for your token)
4. Build Google OAuth flow + sync (waits for your client id/secret)
5. Wire follow-up templates + cancellation on inbound reply
6. Final audit + completeness score

**Credentials I'll request after you approve this plan:**
- `CALENDLY_PERSONAL_ACCESS_TOKEN`
- `CALENDLY_WEBHOOK_SIGNING_KEY` (we generate)
- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`

Approve karein toh start karta hun.