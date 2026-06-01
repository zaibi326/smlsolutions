// Twilio status callback: updates messages.status / delivered_at / failed_reason.
// Configure this URL in Twilio Messaging → Status callback.
import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { emitNotification } from "@/lib/notifications.server";

export const Route = createFileRoute("/api/public/hooks/twilio-status")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let form: FormData;
        try { form = await request.formData(); } catch { return new Response("bad form", { status: 400 }); }
        const sid = String(form.get("MessageSid") || form.get("SmsSid") || "");
        const status = String(form.get("MessageStatus") || form.get("SmsStatus") || "").toLowerCase();
        const errorCode = form.get("ErrorCode") ? String(form.get("ErrorCode")) : null;
        if (!sid || !status) return Response.json({ ok: false, reason: "missing fields" });

        const { data: msg } = await supabaseAdmin
          .from("messages")
          .select("id, owner_id, conversation_id")
          .eq("provider_message_id", sid)
          .maybeSingle();
        if (!msg) return Response.json({ ok: true, matched: false });

        const patch: any = { status };
        if (status === "delivered" || status === "read") patch.delivered_at = new Date().toISOString();
        if (status === "failed" || status === "undelivered") {
          patch.failed_reason = errorCode ? `Twilio error ${errorCode}` : "failed";
        }
        await supabaseAdmin.from("messages").update(patch).eq("id", msg.id);

        if (status === "failed" || status === "undelivered") {
          await emitNotification({
            ownerId: msg.owner_id,
            type: "workflow_failed",
            title: "WhatsApp delivery failed",
            body: `Message could not be delivered${errorCode ? ` (code ${errorCode})` : ""}.`,
            link: `/inbox?c=${msg.conversation_id ?? ""}`,
            metadata: { sid, errorCode },
          });
        }
        return Response.json({ ok: true });
      },
      GET: async () => new Response("twilio-status live", { status: 200 }),
    },
  },
});
