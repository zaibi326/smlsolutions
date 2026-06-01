import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// 1x1 transparent GIF
const PIXEL = Buffer.from(
  "R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==",
  "base64",
);

export const Route = createFileRoute("/api/public/track/open/$id")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const raw = decodeURIComponent(params.id || "");
        const messageRef = raw.replace(/\.gif$/i, "");
        if (messageRef) {
          // Look up owner via existing event row (if sent was recorded), else best-effort blank insert.
          const { data: prior } = await supabaseAdmin
            .from("email_events")
            .select("owner_id, contact_id")
            .eq("message_ref", messageRef)
            .limit(1)
            .maybeSingle();
          if (prior?.owner_id) {
            await supabaseAdmin.from("email_events").insert({
              owner_id: prior.owner_id,
              contact_id: prior.contact_id ?? null,
              message_ref: messageRef,
              event: "open",
            });
          }
        }
        return new Response(PIXEL, {
          status: 200,
          headers: {
            "Content-Type": "image/gif",
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
          },
        });
      },
    },
  },
});
