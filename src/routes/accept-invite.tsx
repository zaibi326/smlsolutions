import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { acceptInvite, getInviteInfo } from "@/lib/team.functions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Loader2, CheckCircle2, AlertCircle, MessageSquare } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/accept-invite")({
  validateSearch: z.object({ token: z.string().optional() }),
  head: () => ({ meta: [{ title: "Accept invite — SML Solutions" }] }),
  component: AcceptInvitePage,
});

function AcceptInvitePage() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();
  const [state, setState] = useState<"loading" | "ready" | "no-auth" | "accepted" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [invite, setInvite] = useState<any>(null);
  const [inviterName, setInviterName] = useState<string | null>(null);

  useEffect(() => {
    if (!token) { setState("error"); setErrorMsg("No invite token in URL"); return; }
    (async () => {
      try {
        const info = await getInviteInfo({ data: { token } });
        if (!info.invite) { setState("error"); setErrorMsg("Invite not found or expired"); return; }
        if (info.invite.status !== "pending") { setState("error"); setErrorMsg(`Invite is ${info.invite.status}`); return; }
        setInvite(info.invite); setInviterName(info.inviter_name);

        const { data: sess } = await supabase.auth.getSession();
        if (!sess.session) { setState("no-auth"); return; }
        setState("ready");
      } catch (e) {
        setState("error"); setErrorMsg(e instanceof Error ? e.message : "Failed to load invite");
      }
    })();
  }, [token]);

  const onAccept = async () => {
    if (!token) return;
    try {
      await acceptInvite({ data: { token } });
      setState("accepted");
      toast.success("Welcome to the team!");
      setTimeout(() => navigate({ to: "/inbox" }), 1200);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not accept invite");
    }
  };

  const onSignIn = async () => {
    if (!invite?.email) return;
    const { error } = await supabase.auth.signInWithOtp({
      email: invite.email,
      options: { emailRedirectTo: `${window.location.origin}/accept-invite?token=${token}` },
    });
    if (error) toast.error(error.message);
    else toast.success("Check your email for the sign-in link");
  };

  return (
    <div className="grid min-h-screen place-items-center bg-background p-4">
      <Card className="w-full max-w-md p-8">
        <div className="mb-6 flex items-center justify-center">
          <div className="grid h-12 w-12 place-items-center rounded-xl gradient-brand text-white">
            <MessageSquare className="h-6 w-6" />
          </div>
        </div>

        {state === "loading" && (
          <div className="py-8 text-center">
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">Loading invite…</p>
          </div>
        )}

        {state === "error" && (
          <div className="py-4 text-center">
            <AlertCircle className="mx-auto h-10 w-10 text-destructive" />
            <h1 className="mt-3 font-display text-xl font-semibold">Invite unavailable</h1>
            <p className="mt-2 text-sm text-muted-foreground">{errorMsg}</p>
            <Button className="mt-6 w-full" variant="outline" onClick={() => navigate({ to: "/" })}>Go home</Button>
          </div>
        )}

        {state === "accepted" && (
          <div className="py-4 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
            <h1 className="mt-3 font-display text-xl font-semibold">You're in!</h1>
            <p className="mt-2 text-sm text-muted-foreground">Redirecting to your inbox…</p>
          </div>
        )}

        {state === "no-auth" && invite && (
          <div>
            <h1 className="font-display text-xl font-semibold">You've been invited</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {inviterName ? <strong>{inviterName}</strong> : "A workspace admin"} has invited{" "}
              <strong>{invite.email}</strong> to join their workspace as <strong>{invite.role}</strong>.
            </p>
            <p className="mt-4 text-sm">
              Sign in with <strong>{invite.email}</strong> to accept.
            </p>
            <Button className="mt-6 w-full gradient-brand border-0 text-white" onClick={onSignIn}>
              Email me a sign-in link
            </Button>
            <Button className="mt-2 w-full" variant="ghost" onClick={() => navigate({ to: "/login" })}>
              I already have an account
            </Button>
          </div>
        )}

        {state === "ready" && invite && (
          <div>
            <h1 className="font-display text-xl font-semibold">Join the team</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {inviterName ? <strong>{inviterName}</strong> : "A workspace admin"} has invited you to join as <strong>{invite.role}</strong>.
            </p>
            <Button className="mt-6 w-full gradient-brand border-0 text-white" onClick={onAccept}>
              Accept invite
            </Button>
            <Button className="mt-2 w-full" variant="ghost" onClick={() => navigate({ to: "/inbox" })}>
              Decline
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
