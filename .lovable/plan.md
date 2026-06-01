## Inboxly Upgrade — Audit & Phased Plan

This is a large scope. I'll first share an audit of what already exists vs. what's missing, then a phased build plan so we ship without breaking working modules.

---

### Audit (current state)

**Fully working (backend + UI, leave alone):**
- AI Inbox + AI replies (`inbox.tsx`, `inbox.functions.ts`, `whatsapp-pipeline.server.ts`)
- Contacts CRM with stages, scoring, tags, qualification, source/campaign, deal value, follow-ups, activities, reminders, assigned agent
- Pipeline kanban + mobile view
- Reminders (`lead_reminders` + `crm.functions.ts`)
- Appointments + Google Calendar OAuth + reminders/escalations cron
- Knowledge Base (uploads, chunking, embeddings, `match_kb_chunks`)
- Agent Prompts (`ai_prompts`)
- Analytics (funnel, response rate, conversion, meetings)
- Settings / Integrations (Twilio, Meta WhatsApp, Meta Messenger/IG webhook, SMTP, Google Calendar)
- API Keys (hashed, public `/api/public/v1/leads` + `/events`)
- Outbound Webhooks (`webhook_endpoints`, `webhook_deliveries`, HMAC signed)
- Workflows engine (triggers → actions, runs log) with UI
- Bulk actions (inbox + contacts)
- Team invites + roles + workspace
- Realtime status indicators, mobile responsive Pipeline/Contacts

**Partially complete / needs wiring:**
- **Outlook Calendar**: OAuth callback exists (`outlook/callback.ts`) but no settings UI to connect, no sync helper. → add connect button + sync.
- **AI conversation analysis** (`ai_summary`, `urgency`, `buying_intent`, `ai_priority` on conversations table): columns exist, no code populates them. → add AI analysis step in pipeline + surface badges in Inbox.
- **Auto-tagging / urgency detection / opportunity prioritization**: not implemented as automatic flow; only manual.
- **AI follow-up suggestions**: no generator. → add server fn that drafts next-touch text per contact using KB + business profile.
- **Escalation alerts**: appointment escalations exist; lead-level escalations (no-reply) only via workflow `no_reply_for_hours`. → add notification surface (in-app feed).
- **Inactive lead detection**: handled implicitly via workflow trigger; no dedicated dashboard list. → add "Stale leads" view in Reminders.
- **Multi-provider AI** (OpenAI/Claude/OpenRouter): `whatsapp_settings.ai_provider` exists but only Lovable AI Gateway is wired. → expose provider/model selector + route through respective SDKs (server-only).

**Missing entirely (new modules):**
- **Projects / Operations**: client onboarding, projects, milestones, tasks, assignees, deadlines, completion. New tables + routes.
- **Team dashboard / Manager dashboard**: per-agent KPIs (leads handled, response time, conversions, overdue tasks).
- **In-app notification feed**: hot-lead, escalation, missed-appointment, overdue-task events surfaced in header bell.
- **Revenue tracking**: pipeline has `deal_value` but no won-revenue chart over time; analytics missing revenue series + delayed-task report.
- **Multi-business / workspace switching UI**: schema supports it via `owner_id`/`team_members`, but no switcher.

---

### Phased build plan

**Phase 1 — AI intelligence layer (highest leverage, no UI redesign)**
1. Server fn `analyzeConversation(conversation_id)` → calls Lovable AI to produce `ai_summary`, `urgency` (low/normal/high/critical), `buying_intent` (cold/warm/hot), `ai_priority` (0-100), auto-tags. Stores on `conversations` + mirrors hot/warm/cold + score to `contacts`. Triggered after each inbound message (hook into `whatsapp-pipeline.server.ts`).
2. Server fn `suggestFollowup(contact_id)` → returns AI-drafted next message using KB + business profile + last 10 messages. Surface as "Suggest reply" button in Inbox composer and "Generate follow-up" on Contact detail.
3. Surface in UI: Inbox conversation row shows urgency dot + intent chip; Contacts detail shows AI summary panel. No layout redesign.

**Phase 2 — Notifications + stale lead detection**
4. New table `notifications` (owner_id, type, title, body, link, read_at). Emit on: hot lead detected, appointment in 1h, appointment missed, reminder overdue, workflow failed, new lead from public API.
5. Header bell dropdown (mounts in `_authenticated.tsx` topbar) — realtime subscribe.
6. Reminders page: add "Stale leads" tab (no inbound > 48h, stage in new/contacted/qualified).

**Phase 3 — Outlook + multi-provider AI**
7. Outlook: add Connect button in Settings (mirrors Google flow), `outlook-sync.server.ts`, appointment push on booking.
8. AI provider selector in Settings → wire OpenAI/Claude/OpenRouter via server-only fetch (keys stored encrypted in `whatsapp_settings`). Default stays Lovable.

**Phase 4 — Projects / Operations module (new)**
9. Tables: `projects`, `project_milestones`, `project_tasks` (with assignee, due_at, status, priority). RLS by workspace.
10. Routes: `/projects` list, `/projects/$id` detail with milestones + tasks. Add nav item.
11. Notifications: deadline approaching, task assigned, milestone complete.

**Phase 5 — Manager dashboards + revenue analytics**
12. New `/dashboard` route (manager view): per-agent leaderboard (leads, response time, conversion, revenue, overdue), date range filter.
13. Analytics: add monthly revenue line chart (sum `deal_value` where `lead_stage=won` grouped by month), delayed-task counter.

**Phase 6 — Workspace switcher + polish**
14. Workspace switcher dropdown (for users who are members of multiple workspaces).
15. Mobile polish pass on Settings, Workflows, new routes.

---

### Technical section

```text
NEW FILES (Phase 1-2)
src/lib/ai-analysis.server.ts          # analyzeConversation, suggestFollowup
src/lib/notifications.functions.ts     # list, markRead
src/lib/notifications.server.ts        # emit(ownerId, type, payload)
src/components/notification-bell.tsx
src/components/conversation-ai-panel.tsx

NEW FILES (Phase 3)
src/lib/outlook-sync.server.ts
src/lib/ai-providers.server.ts         # multi-provider router

NEW FILES (Phase 4-5)
src/lib/projects.functions.ts
src/routes/_authenticated/projects.tsx
src/routes/_authenticated/projects.$id.tsx
src/routes/_authenticated/dashboard.tsx

EDITED
src/lib/whatsapp-pipeline.server.ts    # call analyzeConversation post-process
src/routes/_authenticated/inbox.tsx    # urgency dot, intent chip, AI panel, Suggest reply
src/routes/_authenticated/contacts.tsx # AI summary on detail
src/routes/_authenticated/reminders.tsx# stale leads tab
src/routes/_authenticated/settings.tsx # Outlook connect, AI provider selector
src/routes/_authenticated/analytics.tsx# revenue chart, delayed tasks
src/routes/_authenticated.tsx          # bell, Projects/Dashboard nav

MIGRATIONS
- notifications (owner_id, type, title, body, link, read_at, created_at) + RLS + grants + realtime publication
- projects, project_milestones, project_tasks + RLS + grants
- outlook_oauth_tokens (mirror google_oauth_tokens) + RLS
```

**Security:** All new tables RLS-scoped by `owner_id` with `has_role('admin')` bypass and workspace membership via `is_workspace_member`. AI provider keys stored in existing `whatsapp_settings` (already RLS-protected, server-only reads).

**No UI redesign.** All new surfaces follow existing shadcn tokens and sidebar pattern.

---

### What I need from you

Confirm and I'll start with **Phase 1** (AI intelligence layer) — biggest visible win, smallest risk to existing modules. Or tell me which phase to prioritize.
