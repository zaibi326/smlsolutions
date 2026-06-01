# Audit Summary

**Already built & working (no rework needed):**
- Inbox, Pipeline, Contacts, Reminders, Knowledge Base, Appointments, Prompts, Settings, API Keys, Webhooks, Workflows (+ templates), Projects, Team, Manager Dashboard, Analytics, Workspaces, Command Palette
- AI: qualification, intent, urgency, priority, summaries, suggestions, escalation (columns on `conversations`)
- Lead source/campaign/score/tags/assigned agent/internal notes — present on `contacts`
- Activity logs — `lead_activities` table written from contacts + followups + pipeline
- Multi-channel — Twilio + Meta webhooks live (`/api/public/webhooks/{twilio,meta}`)
- OAuth — Google + Outlook callbacks live; integrations UI present
- Email — `email-sender.server.ts`; Notifications — server + UI bell
- CSV import/export, realtime sync, role-based RLS, team invites

**Genuinely missing / weak (Phase 9 scope):**

1. **Contact 360° drawer** — currently contact details are scattered (inbox vs pipeline vs contacts page). No single timeline view stitching: messages + activities + reminders + appointments + projects + workflow runs ordered chronologically.

2. **SLA & response-time metrics** — no first-response-time, avg-reply-time, or SLA breach tracking per agent / per conversation. Manager dashboard shows volume, not speed.

3. **Saved views (Inbox + Pipeline)** — users can filter on the fly but cannot save "My hot leads", "Unassigned VIPs", etc. Stored per user.

4. **Channel badges across UI** — `conversations.channel` exists (whatsapp / instagram / messenger) but UI shows everything as WhatsApp. Add channel icons/filters in inbox & contact list.

# Phase 9 Plan

## 1. Contact 360° Timeline
- New server fn `getContactTimeline({contactId})` aggregating from `messages`, `lead_activities`, `lead_reminders`, `appointments`, `projects`, `workflow_runs` → unified array sorted by timestamp with `kind`, `icon`, `title`, `meta`.
- New `<ContactTimelineSheet />` component (uses existing Sheet) — opens from contacts table, pipeline cards, inbox header.
- Wire "View profile" buttons in inbox & pipeline to open the same sheet.

## 2. SLA / Response-Time Tracking
- Server fn `getResponseMetrics({range})`: for each conversation compute time between first inbound and first human/AI outbound; aggregate avg + p90 per agent.
- Add SLA card row to Manager Dashboard with: avg first response, avg reply, % breached (>1h).
- Add per-conversation badge in inbox: "Waiting 23m" if last message is inbound & unanswered.

## 3. Saved Views
- New table `saved_views` (user_id, scope: 'inbox'|'pipeline', name, filters jsonb).
- Dropdown in inbox/pipeline header to pick or save current filters.
- RLS: owner only.

## 4. Channel Awareness
- Channel icon component (WhatsApp / Instagram / Messenger / Email).
- Show on conversation rows in inbox, contact rows, pipeline cards.
- Channel filter chips in inbox.

# Technical Notes

- One migration: `saved_views` table + GRANTs + RLS.
- All new server logic in `*.functions.ts` (createServerFn).
- Reuses existing realtime subscriptions; no new channels needed.
- No UI redesign — additive components only.

# Out of scope (already covered or future)
- Instagram/Messenger inbound (Meta webhook handles them).
- Outlook calendar (callback exists; UI wiring is fine).
- Mobile responsiveness — done in prior phases.

Approve to implement, ya kisi item ko drop/add karna hai?
