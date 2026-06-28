// Server-only helper to emit notifications into the in-app feed.
// Best-effort: failures are swallowed so they never break the calling flow.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type NotificationType =
  | "hot_lead"
  | "new_lead"
  | "appointment_booked"
  | "appointment_missed"
  | "reminder_overdue"
  | "workflow_failed"
  | "escalation"
  | "delivery_failure"
  | "followup_missed"
  | "system";

export interface EmitNotification {
  ownerId: string;
  type: NotificationType;
  title: string;
  body?: string | null;
  link?: string | null;
  metadata?: Record<string, any>;
}

export async function emitNotification(n: EmitNotification): Promise<void> {
  try {
    await supabaseAdmin.from("notifications").insert({
      owner_id: n.ownerId,
      type: n.type,
      title: n.title.slice(0, 200),
      body: n.body?.slice(0, 1000) ?? null,
      link: n.link ?? null,
      metadata: n.metadata ?? {},
    });
  } catch (err) {
    console.error("[notifications] emit failed:", (err as Error).message);
  }
}
