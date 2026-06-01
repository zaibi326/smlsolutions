import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const Route = createFileRoute("/api/public/track/click/$id")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const messageRef = decodeURIComponent(params.id || "");
        const url = new URL(request.url);
        const target = url.searchParams.get("u") || "/";
        // safety: only http(s)
        let safe = "/";
        try {
          const u = new URL(target);
          if (u.protocol === "http:" || u.protocol === "https:") safe = u.toString();
        } catch {}
        if (messageRef) {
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
              event: "click",
              url: safe,
            });
          }
        }
        return new Response(null, { status: 302, headers: { Location: safe } });
      },
    },
  },
});
