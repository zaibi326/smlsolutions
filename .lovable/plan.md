# Phase F — Remaining Items (2, 5, 6)

Implementing the three remaining production-grade features in one pass.

---

## 2. Workflow Builder (Triggers → Actions)

A visual rules engine so users can automate CRM behaviour without code.

**Database (new tables):**
- `workflows` — id, owner_id, name, description, trigger_type, trigger_config (jsonb), is_active, created_at
- `workflow_actions` — id, workflow_id, action_type, action_config (jsonb), order_index
- `workflow_runs` — id, workflow_id, contact_id, status (success/failed), error, ran_at (audit log)

**Trigger types:**
- `lead_created`
- `lead_score_threshold` (e.g., score > 80)
- `lead_qualification_changed` (e.g., became "hot")
- `lead_stage_changed`
- `tag_added`
- `no_reply_for_hours` (e.g., 24h silence)

**Action types:**
- `assign_agent` (to user_id)
- `add_tag`
- `set_stage`
- `send_whatsapp_template`
- `send_email` (uses Phase 1 SMTP)
- `create_reminder`
- `webhook_out` (POST to external URL — see #6)

**Execution:**
- `src/lib/workflows.server.ts` — `runWorkflowsForEvent(ownerId, triggerType, contact, payload)` evaluates active workflows, runs matching action chain, logs to `workflow_runs`.
- Hooks added to existing pipeline points:
  - `whatsapp-pipeline.server.ts` → on new lead / score change / qualification change
  - `crm.functions.ts` → on stage change, tag added
  - Cron `run-followups` extended → emits `no_reply_for_hours` checks

**UI:** `src/routes/_authenticated/workflows.tsx` — list + create/edit form (trigger dropdown + action chain builder). Admin/manager only. Added to sidebar nav.

---

## 5. Bulk Actions (Inbox & Contacts)

**Inbox (`src/routes/_authenticated/inbox.tsx`):**
- Checkbox column on conversation list
- Selection bar appears when ≥1 selected: **Assign agent**, **Add tag**, **Change status** (open/closed/snoozed), **Mark Hot/Warm/Cold**, **Clear selection**

**Contacts (`src/routes/_authenticated/contacts.tsx`):**
- Checkbox column + bulk: **Assign agent**, **Add tag**, **Set stage**, **Delete**, **Export CSV**

**Backend:** `src/lib/bulk.functions.ts` — `bulkUpdateConversations`, `bulkUpdateContacts`, `bulkDeleteContacts`, `bulkExportContacts`. Validates ownership per row.

---

## 6. Public API + Outbound Webhooks

### Inbound public API (for external systems to push leads/events into the CRM)
- `src/routes/api/public/v1/leads.ts` (POST) — create/upsert a lead
- `src/routes/api/public/v1/events.ts` (POST) — log lead activity
- Auth: `X-API-Key` header validated against new `api_keys` table (hashed, scoped to owner_id)
- Input validation with Zod, rate-limited per key (simple DB-backed counter)

### Outbound webhooks
- New table `webhook_endpoints` — id, owner_id, url, secret, events[] (array of event names), is_active
- New table `webhook_deliveries` — id, endpoint_id, event, payload, status, response_code, attempts, last_attempt_at
- Helper `src/lib/webhooks-out.server.ts` — `emitEvent(ownerId, eventName, payload)` enqueues deliveries; signs body with HMAC-SHA256 using endpoint secret, retries 3x with backoff.
- Events emitted: `lead.created`, `lead.qualified`, `lead.stage_changed`, `appointment.booked`, `message.received`.

### UI (`src/routes/_authenticated/settings.tsx` — new sections)
- **API Keys** card — generate/revoke keys, copy once on create
- **Outgoing Webhooks** card — add URL, select events, view recent deliveries with retry button

---

## Technical Section

```text
NEW FILES
src/lib/workflows.server.ts
src/lib/workflows.functions.ts
src/lib/bulk.functions.ts
src/lib/webhooks-out.server.ts
src/lib/api-keys.functions.ts
src/routes/_authenticated/workflows.tsx
src/routes/api/public/v1/leads.ts
src/routes/api/public/v1/events.ts

EDITED FILES
src/routes/_authenticated.tsx              (+ Workflows nav)
src/routes/_authenticated/inbox.tsx        (bulk selection bar)
src/routes/_authenticated/contacts.tsx     (bulk selection bar)
src/routes/_authenticated/settings.tsx     (+ API Keys, + Webhooks cards)
src/lib/whatsapp-pipeline.server.ts        (workflow + webhook hooks)
src/lib/crm.functions.ts                   (workflow + webhook hooks on stage/tag)
src/lib/calendar.functions.ts              (appointment.booked event)

MIGRATIONS
- workflows, workflow_actions, workflow_runs (+ RLS, grants)
- api_keys (hashed), api_key_usage (rate limit counter) (+ RLS, grants)
- webhook_endpoints, webhook_deliveries (+ RLS, grants)
```

**Security:**
- API keys stored as SHA-256 hash; only prefix shown after creation
- All public endpoints validate signature/key before any DB write
- Outbound webhook bodies HMAC-signed; `X-Lovable-Signature` header
- Workflow actions execute under owner's context only

**Scope kept tight:** No conditional branching in workflows (linear action chain only — can extend later). No GraphQL. No OpenAPI doc generation in this phase (can add).

Proceed?