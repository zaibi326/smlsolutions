## Phase 11 — Revenue & Client Experience Layer

Phase 10 ne lead capture + automation complete kar diya. Phase 11 focus: paisa banane wale workflows + client-facing surfaces. Future-stub files (`payments.server.ts`, `proposals.server.ts`, `esign.server.ts`, `voice.server.ts`) ko ab real implementations milengi, plus client portal aur reporting upgrades.

---

### A. Payments & Invoicing (Stripe)
- Migration: `invoices` (id, owner_id, contact_id, deal_id, amount_cents, currency, status, stripe_invoice_id, stripe_payment_intent_id, due_at, paid_at, line_items jsonb) + `payment_events` audit table — both with RLS + grants.
- `payments.server.ts`: `createStripeCheckout(ownerId, invoiceId)`, `createPaymentLink(...)`, `markInvoicePaid(...)`.
- Public route `/api/public/hooks/stripe-webhook` — verifies `stripe-signature`, handles `checkout.session.completed`, `invoice.paid`, `payment_intent.failed` → updates invoice + fires `payment.received` workflow trigger + notification.
- New `/invoices` route: list + create + send payment link via WhatsApp/email.
- Secret needed: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (ask via `add_secret` before shipping webhook).

### B. Proposals & E-Sign
- Migration: `proposals` (id, owner_id, contact_id, deal_id, title, content_md, status, public_token, sent_at, viewed_at, signed_at, signer_name, signer_ip) + RLS.
- `proposals.server.ts`: `generateProposalFromDeal()` — uses Lovable AI (`google/gemini-2.5-flash`) + KB context to draft scope/pricing in markdown.
- `esign.server.ts`: lightweight click-to-sign (typed name + IP + timestamp). No DocuSign dependency — keeps it edge-runtime safe.
- Public route `/api/public/v1/proposals/$token` (GET = view, POST = sign). Rate-limited, honeypot.
- New `/proposals` route: AI draft → preview → send link → track view/sign status.

### C. Client Portal (token-based, no auth)
- Migration: `client_portal_tokens` (token, owner_id, contact_id, expires_at, scopes[]) + RLS.
- Public routes under `/api/public/portal/$token/*`:
  - `summary` — deal stage, next appointment, open invoices
  - `messages` — last N conversations (read-only)
  - `invoices` — pay buttons (uses Stripe Checkout from A)
- New `/portal-preview/$token` route renders the portal (server-rendered from token, no Supabase auth).
- Generate portal link button on contact detail page.

### D. Voice AI (Twilio Voice + Lovable AI)
- `voice.server.ts`: outbound call helper using Twilio Voice TwiML. Inbound webhook `/api/public/hooks/twilio-voice` that:
  - Records call, transcribes via Twilio's transcription
  - Stores transcript in `messages` table with `channel='voice'`
  - Triggers AI qualification + creates conversation
- Schema additions: extend `channel` enum acceptance (already permissive — just `'voice'` string), add `call_recordings` table (id, owner_id, contact_id, recording_url, duration_sec, transcript).
- No UI builder this batch — calls show up in existing Inbox with phone icon.

### E. Revenue Analytics Dashboard
- Extend `analytics.functions.ts` with `getRevenueMetrics()`: MRR, total collected, outstanding invoices, top revenue contacts, avg deal cycle.
- Add Revenue tab to `/analytics` route with line chart (Recharts already in project).

### F. Multi-currency + tax-aware pricing
- `deals` table: add `currency` + `tax_rate` columns (migration).
- Settings → Business: currency + default tax UI.

### G. SLA escalations → Slack/Email digest
- Extend existing `runEscalations()` to post breach summary to a configurable webhook URL (`business_profiles.escalation_webhook_url`).

---

### Technical guardrails
- All new public routes under `src/routes/api/public/` with Zod + signature/token validation.
- Stripe SDK is edge-compatible (`stripe` v14+ with `httpClient: Stripe.createFetchHttpClient()`).
- No edits to `src/integrations/supabase/*`.
- Reuse existing `notifications.server.ts`, `webhooks-out.server.ts`, `email-sender.server.ts`.
- Future stubs not in this batch: SMS marketing campaigns, multi-language AI, white-label branding — leave TODOs.

### Order of work
1. Migrations (invoices, proposals, client_portal_tokens, call_recordings, deals.currency).
2. Payments (B blocker is Stripe secret — ask first).
3. Proposals + E-sign (no external secret needed).
4. Client portal.
5. Voice AI ingestion route.
6. Revenue analytics + currency UI.
7. Slack/webhook escalation digest.

Approve and I'll start with migrations + Stripe secret request.