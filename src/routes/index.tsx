import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { MessageSquare, Bot, Mic, FileText, Sparkles, Zap, Shield, BarChart3, ArrowRight, Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Inboxly — Agent WhatsApp Agent for ERP & Tax Consultancy" },
      { name: "description", content: "Turn WhatsApp into a 24/7 Agent sales & support desk. Multimodal Agent handles text, voice, images and PDFs — qualifies leads automatically." },
    ],
  }),
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const { data } = await supabase.auth.getSession();
      if (data.session) throw redirect({ to: "/inbox" });
    }
  },
  component: Landing,
});

function Landing() {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/70 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link to="/" className="flex items-center gap-2 font-display text-lg font-semibold">
            <span className="grid h-8 w-8 place-items-center rounded-lg gradient-brand text-white"><MessageSquare className="h-4 w-4" /></span>
            Inboxly
          </Link>
          <nav className="hidden items-center gap-8 text-sm text-muted-foreground md:flex">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#how" className="hover:text-foreground">How it works</a>
            <a href="#pricing" className="hover:text-foreground">Pricing</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/login"><Button variant="ghost" size="sm">Sign in</Button></Link>
            <Link to="/login"><Button size="sm" className="gradient-brand border-0 text-white">Get started</Button></Link>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,_var(--color-accent),transparent_60%)]" />
        <div className="mx-auto max-w-6xl px-6 py-24 text-center">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground shadow-soft">
            <Sparkles className="h-3 w-3 text-primary" /> Built for ERP, Tax & Accounting consultancies
          </div>
          <h1 className="mt-6 text-5xl font-bold tracking-tight md:text-6xl">
            Your <span className="text-gradient">Agent WhatsApp Agent</span>,<br />always on duty.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground">
            Inboxly replies to WhatsApp leads in seconds — handling text, voice notes, images and PDFs. It qualifies prospects, answers ERP & tax questions, and hands off to humans when it matters.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link to="/login"><Button size="lg" className="gradient-brand border-0 text-white">Start free <ArrowRight className="ml-2 h-4 w-4" /></Button></Link>
            <a href="#features"><Button size="lg" variant="outline">See features</Button></a>
          </div>
          <div className="mx-auto mt-16 max-w-4xl rounded-2xl border border-border bg-card p-2 shadow-elevated">
            <div className="overflow-hidden rounded-xl bg-gradient-to-br from-accent/40 to-background p-8">
              <div className="grid gap-4 md:grid-cols-3">
                {[
                  { icon: MessageSquare, label: "Live conversations", val: "1,284" },
                  { icon: Bot, label: "Agent replies sent", val: "8,927" },
                  { icon: BarChart3, label: "Leads qualified", val: "342" },
                ].map((s) => (
                  <div key={s.label} className="rounded-lg border border-border/50 bg-card p-4 text-left shadow-soft">
                    <s.icon className="h-5 w-5 text-primary" />
                    <div className="mt-3 text-2xl font-semibold">{s.val}</div>
                    <div className="text-xs text-muted-foreground">{s.label}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="border-t border-border/60 bg-secondary/40 py-24">
        <div className="mx-auto max-w-6xl px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-4xl font-bold">Everything your WhatsApp desk needs</h2>
            <p className="mt-3 text-muted-foreground">From the first hello to the closed deal — fully automated, fully observable.</p>
          </div>
          <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[
              { i: Bot, t: "Agent agent with memory", d: "Context-aware replies with conversation memory window. Specializes in ERP, tax, POS, CRM, HR/payroll." },
              { i: Mic, t: "Voice in, voice out", d: "Transcribes voice notes and replies with natural Agent-generated audio. Voice-to-voice support." },
              { i: FileText, t: "PDF & image analysis", d: "Extracts and summarizes documents, reads invoices, analyzes screenshots." },
              { i: Zap, t: "Real-time inbox", d: "Live conversations with typing indicators, message status and instant updates." },
              { i: Shield, t: "Human handoff", d: "Toggle Agent/human anytime. Admin takeover with full context preserved." },
              { i: BarChart3, t: "Built-in CRM", d: "Auto lead scoring, qualification, tags, follow-up reminders and analytics." },
            ].map((f) => (
              <div key={f.t} className="rounded-xl border border-border bg-card p-6 shadow-soft transition hover:shadow-elevated">
                <div className="grid h-10 w-10 place-items-center rounded-lg bg-accent text-primary"><f.i className="h-5 w-5" /></div>
                <h3 className="mt-4 text-lg font-semibold">{f.t}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="how" className="py-24">
        <div className="mx-auto max-w-5xl px-6">
          <h2 className="text-center text-4xl font-bold">Live in 5 minutes</h2>
          <div className="mt-12 grid gap-8 md:grid-cols-3">
            {[
              { n: "1", t: "Connect WhatsApp", d: "Twilio WhatsApp or Meta Cloud API — both supported out of the box." },
              { n: "2", t: "Train your agent", d: "Customize the system prompt for your ERP/tax practice. Add product info, pricing rules." },
              { n: "3", t: "Go live", d: "Inboxly handles inbound 24/7. You step in only when needed." },
            ].map((s) => (
              <div key={s.n} className="rounded-xl border border-border p-6">
                <div className="grid h-10 w-10 place-items-center rounded-full gradient-brand font-display text-lg font-semibold text-white">{s.n}</div>
                <h3 className="mt-4 text-lg font-semibold">{s.t}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="pricing" className="border-t border-border/60 bg-secondary/40 py-24">
        <div className="mx-auto max-w-3xl px-6 text-center">
          <h2 className="text-4xl font-bold">Start free. Scale when you grow.</h2>
          <div className="mt-12 rounded-2xl border border-primary/30 bg-card p-8 text-left shadow-elevated">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-medium text-primary">Starter</div>
                <div className="mt-1 text-4xl font-bold">$0<span className="text-base font-normal text-muted-foreground">/mo</span></div>
              </div>
              <Link to="/login"><Button className="gradient-brand border-0 text-white">Get started</Button></Link>
            </div>
            <ul className="mt-6 space-y-2 text-sm">
              {["Unlimited conversations during beta", "Multimodal Agent (text, voice, images, PDFs)", "Twilio & Meta WhatsApp support", "CRM with lead scoring", "Real-time inbox & analytics"].map((f) => (
                <li key={f} className="flex items-center gap-2"><Check className="h-4 w-4 text-success" /> {f}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <footer className="border-t border-border/60 py-10 text-center text-sm text-muted-foreground">
        © {new Date().getFullYear()} Inboxly. Agent WhatsApp Agent for modern consultancies.
      </footer>
    </div>
  );
}
