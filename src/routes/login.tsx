import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  MessageSquare,
  Check,
  Users,
  Calendar,
  Briefcase,
  Send,
  TrendingUp,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import smlLogo from "@/assets/sml-logo.png";
import { lovable } from "@/integrations/lovable";
import { toast } from "sonner";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in — SML Solutions" }] }),
  validateSearch: (s: Record<string, unknown>): { next?: string } => {
    const next =
      typeof s.next === "string" && s.next.startsWith("/") && !s.next.startsWith("//") ? s.next : undefined;
    return next ? { next } : {};
  },
  component: Login,
});

const TRUST_POINTS = [
  "Lead Capture Automation",
  "Appointment Booking",
  "Follow-Up Sequences",
  "Project Management",
  "Team Collaboration",
  "WhatsApp & Email Communication",
];

const STATS = [
  { label: "Leads Managed", value: "128K+", icon: Users },
  { label: "Appointments Booked", value: "42K+", icon: Calendar },
  { label: "Projects Delivered", value: "9.6K+", icon: Briefcase },
  { label: "Messages Sent", value: "3.1M+", icon: Send },
];

function Login() {
  const navigate = useNavigate();
  const { next } = Route.useSearch();
  const nextPath = next ?? "/dashboard";
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState("");

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getUser().then(({ data }) => {
      if (!cancelled && data.user) window.location.href = nextPath;
    });
    return () => {
      cancelled = true;
    };
  }, [nextPath]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin + nextPath,
            data: { display_name: name },
          },
        });
        if (error) throw error;
        setPendingVerificationEmail(email);
        toast.success("Account created! Check your email to verify, then sign in.");
        setMode("signin");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        window.location.href = nextPath;
        return;
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const resendVerification = async () => {
    if (!pendingVerificationEmail) return;
    setLoading(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: pendingVerificationEmail,
      options: { emailRedirectTo: window.location.origin + nextPath },
    });
    setLoading(false);
    if (error) toast.error(error.message);
    else toast.success("Verification email sent again.");
  };

  const onGoogle = async () => {
    setLoading(true);
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin + nextPath,
    });
    if (result.error) {
      toast.error(result.error.message);
      setLoading(false);
      return;
    }
    if (result.redirected) return;
    window.location.href = nextPath;
  };

  // silence unused import
  void navigate;


  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      {/* LEFT: Hero */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-[oklch(0.28_0.16_265)] via-[oklch(0.22_0.14_270)] to-[oklch(0.16_0.10_275)] p-10 text-white lg:flex lg:flex-col xl:p-14">
        {/* decorative glows */}
        <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-[oklch(0.65_0.22_280)] opacity-25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -right-20 h-[28rem] w-[28rem] rounded-full bg-[oklch(0.70_0.18_220)] opacity-20 blur-3xl" />
        <div className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:32px_32px]" />

        <div className="relative flex items-center font-display text-lg font-semibold">
          <img src={smlLogo} alt="SML Solutions" className="h-32 w-auto max-w-[18rem] object-contain brightness-0 invert" />
        </div>


        <div className="relative mt-12 max-w-xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur">
            <Sparkles className="h-3 w-3" />
            Customer Communication & Operations Platform
          </span>
          <h2 className="mt-5 font-display text-4xl font-bold leading-[1.1] xl:text-5xl">
            Turn Every Inquiry Into a Customer.
          </h2>
          <p className="mt-4 text-base text-white/75 xl:text-lg">
            Manage leads, appointments, follow-ups, projects and customer communication
            from one platform — built for agencies, accountants, tax firms and modern
            service businesses.
          </p>

          <ul className="mt-7 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {TRUST_POINTS.map((t) => (
              <li key={t} className="flex items-center gap-2 text-sm text-white/85">
                <span className="grid h-5 w-5 place-items-center rounded-full bg-emerald-400/20 text-emerald-300">
                  <Check className="h-3 w-3" />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>

        {/* Dashboard mockup */}
        <div className="relative mt-8 hidden xl:block">
          <div className="rounded-2xl border border-white/15 bg-white/[0.07] p-4 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-red-400/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-yellow-400/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
              </div>
              <span className="text-[10px] uppercase tracking-wider text-white/50">
                SML Solutions · Dashboard
              </span>
              <span className="text-[10px] text-emerald-300">● Live</span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {STATS.map(({ label, value, icon: Icon }) => (
                <div
                  key={label}
                  className="rounded-xl border border-white/10 bg-white/[0.04] p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-white/10">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <TrendingUp className="h-3 w-3 text-emerald-300" />
                  </div>
                  <div className="mt-2 font-display text-xl font-semibold">{value}</div>
                  <div className="text-[11px] text-white/60">{label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="relative mt-auto pt-8 text-xs text-white/55">
          Trusted by agencies, accountants and service teams worldwide.
        </div>
      </div>

      {/* Mobile compact stats strip */}
      <div className="lg:hidden bg-gradient-to-br from-[oklch(0.28_0.16_265)] to-[oklch(0.16_0.10_275)] px-6 py-8 text-white">
        <div className="flex items-center font-display text-lg font-semibold">
          <img src={smlLogo} alt="SML Solutions" className="h-20 w-auto max-w-[14rem] object-contain brightness-0 invert" />
        </div>

        <h2 className="mt-4 font-display text-2xl font-bold">
          Turn Every Inquiry Into a Customer.
        </h2>
        <p className="mt-2 text-sm text-white/75">
          The complete CRM, onboarding and operations platform for modern service
          businesses.
        </p>
      </div>

      {/* RIGHT: Auth form */}
      <div className="flex items-center justify-center bg-background p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-7">
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
              {mode === "signin" ? "Welcome back" : "Create your account"}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {mode === "signin"
                ? "Sign in to manage your leads, projects and customer communication."
                : "Start running your customer operations on one platform."}
            </p>
          </div>

          <Button
            onClick={onGoogle}
            variant="outline"
            className="h-11 w-full font-medium"
            disabled={loading}
          >
            <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            Continue with Google
          </Button>

          <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wider text-muted-foreground">
            <div className="h-px flex-1 bg-border" /> or
            <div className="h-px flex-1 bg-border" />
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            {mode === "signup" && (
              <div className="space-y-1.5">
                <Label>Full name</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jane Cooper"
                  className="h-11"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Work email</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="you@firm.com"
                className="h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Password</Label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                placeholder="••••••••"
                className="h-11"
              />
            </div>
            <Button
              type="submit"
              className="h-11 w-full gradient-brand border-0 text-white font-medium shadow-lg shadow-primary/20"
              disabled={loading}
            >
              {loading
                ? "Please wait…"
                : mode === "signin"
                  ? "Sign in to SML Solutions"
                  : "Create free account"}
            </Button>
          </form>

          <div className="mt-6 rounded-lg border bg-muted/40 p-3 text-center text-xs text-muted-foreground">
            Trusted by agencies and service businesses
          </div>

          {pendingVerificationEmail && (
            <div className="mt-4 rounded-lg border border-primary/20 bg-primary/5 p-3 text-center text-xs">
              <p className="text-muted-foreground">Didn't get the verification email?</p>
              <button
                type="button"
                onClick={resendVerification}
                disabled={loading}
                className="mt-1 font-medium text-primary hover:underline disabled:opacity-60"
              >
                Resend verification email
              </button>
            </div>
          )}

          <p className="mt-5 text-center text-sm text-muted-foreground">
            {mode === "signin" ? "No account yet?" : "Already have an account?"}{" "}
            <button
              onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
              className="font-medium text-primary hover:underline"
            >
              {mode === "signin" ? "Create one" : "Sign in"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
