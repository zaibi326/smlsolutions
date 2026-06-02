
# Communications v2: Multi-Provider with Failover

## Goal

Treat each provider as an independent channel with its own credentials, status, and test button. Add priority-ordered failover routing used by every outbound notification across Inboxly.

## Data model (new migration)

Extend `whatsapp_settings` (keep table name; it already holds Meta + Twilio creds) with:

- `twilio_wa_account_sid`, `twilio_wa_auth_token`, `twilio_wa_phone_number`, `twilio_wa_status`, `twilio_wa_last_error`, `twilio_wa_last_tested_at`
- `channel_priority text[]` default `'{meta_whatsapp,twilio_whatsapp,twilio_sms,email}'`
- `auto_failover boolean` default `true`
- `max_retry_attempts int` default `2`

Repurpose existing Twilio fields (`twilio_account_sid` / `twilio_auth_token` / `twilio_phone_number`) strictly for **SMS**. WhatsApp via Twilio uses the new `twilio_wa_*` fields.

New table `delivery_logs`:
- `id`, `owner_id`, `contact_id?`, `to_address`, `channel` (meta_whatsapp|twilio_whatsapp|twilio_sms|email), `attempt int`, `status` (sent|failed|skipped), `provider_message_id?`, `error?`, `body_preview`, `created_at`
- RLS: owner scoped + service_role; grants for authenticated SELECT, service_role ALL.

## Server logic

New `src/lib/comms-router.server.ts` exporting `sendOwnerMessage({ ownerId, to: {phone?, email?}, subject?, body, channels? })`:

1. Load settings + SMTP integration once.
2. Iterate `channel_priority`; skip channels missing creds or disabled.
3. For each channel, try send with up to `max_retry_attempts` retries.
4. Log every attempt to `delivery_logs`.
5. On success → return `{ ok, channel, attempts }`. On failure → next channel (only if `auto_failover`).
6. Channel adapters:
   - `meta_whatsapp` → existing Meta call
   - `twilio_whatsapp` → new Twilio WA send using `twilio_wa_*`
   - `twilio_sms` → existing `sms-sender.server`
   - `email` → `sendOwnerEmail`

Refactor `whatsapp-sender.server.ts` to split into `sendMetaWhatsApp` / `sendTwilioWhatsApp`. Update call sites (appointment reminders, follow-ups, project automation, completion notifications) to call `sendOwnerMessage` instead of provider-specific helpers.

## Server functions (`settings.functions.ts`)

- Extend `saveSchema` with new Twilio-WA fields, `channel_priority`, `auto_failover`, `max_retry_attempts`.
- Add `testTwilioWhatsApp` (calls Twilio Accounts API with new creds, updates `twilio_wa_status`).
- Add `getDeliveryLogs` (latest 100, optional channel filter).
- Keep existing `testTwilio` but rename intent to SMS (uses `twilio_account_sid`).

## UI (`src/routes/_authenticated/settings.tsx` → Communications tab)

Four independent cards with badges:

1. **Meta WhatsApp Cloud API** — Recommended (Primary)
2. **Twilio WhatsApp** — Secondary
3. **Twilio SMS** — Optional fallback
4. **Email SMTP** — Required (kept; existing card)

Each card: credential inputs, status pill, "Test connection" button, disconnect.

New **Routing & Failover** card:
- Drag-to-reorder channel priority list
- Auto-failover switch
- Max retry attempts (1–5)
- "Delivery logs" table (last 50: time, channel, to, attempt, status, error)

## Out of scope

- No change to inbound webhook routing.
- No new auth/RBAC work.
- No UI redesign outside the Communications tab.

## Files

- New: `supabase/migrations/<ts>_comms_v2.sql`
- New: `src/lib/comms-router.server.ts`
- Edit: `src/lib/whatsapp-sender.server.ts` (split Meta vs Twilio WA)
- Edit: `src/lib/settings.functions.ts` (schema + new test fn + logs fn)
- Edit: `src/lib/appointment-reminders.server.ts`, `followup.server.ts`, `project-automation.server.ts` (use router)
- Edit: `src/routes/_authenticated/settings.tsx` (new cards + routing panel + logs)
