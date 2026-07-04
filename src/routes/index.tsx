import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import smlLogo from "@/assets/sml-logo.png";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  MessageSquare,
  Bot,
  Calendar,
  FileText,
  Sparkles,
  Zap,
  Shield,
  BarChart3,
  ArrowRight,
  Check,
  Users,
  Briefcase,
  Mail,
  Phone,
  Workflow,
  Target,
  TrendingUp,
  Clock,
  BookOpen,
  Layers,
  GitBranch,
  Webhook,
  Star,
  Building2,
  UserCog,
  LineChart,
  CheckCircle2,
  CalendarCheck,
  PhoneCall,
  Send,
  Database,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      {
        title:
          "SML Solutions — Business Agent Operating System for Agencies, Consultants & Service Firms",
      },
      {
        name: "description",
        content:
          "Capture leads, qualify prospects, book appointments, onboard clients, manage projects and automate daily operations from one Agent-powered platform.",
      },
      {
        property: "og:title",
        content: "SML Solutions — Your Business Agent, always on duty",
      },
      {
        property: "og:description",
        content:
          "Lead, Sales, Support, Appointment, Project & Operations Agents in one premium business operating system.",
      },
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

const TRUST_BADGES = [
  "Lead Management",
  "WhatsApp Automation",
  "Appointment Booking",
  "Project Tracking",
  "Team Collaboration",
  "Business Analytics",
];

const STATS = [
  { val: "120K+", label: "Leads Managed" },
  { val: "38K+", label: "Appointments Booked" },
  { val: "4,200+", label: "Projects Delivered" },
  { val: "2.1M+", label: "Messages Automated" },
];

const FEATURES = [
  { i: Target, t: "Lead Capture", d: "Capture leads from WhatsApp, web forms, Meta & LinkedIn ads — all unified." },
  { i: Sparkles, t: "Lead Qualification", d: "Lead Agent scores, tags and qualifies prospects automatically." },
  { i: GitBranch, t: "Pipeline Management", d: "Visual sales pipeline with drag-and-drop stages and forecasting." },
  { i: CalendarCheck, t: "Appointment Booking", d: "Appointment Agent books meetings 24/7 with calendar sync." },
  { i: MessageSquare, t: "WhatsApp Automation", d: "Two-way WhatsApp conversations powered by Sales & Support Agents." },
  { i: Mail, t: "Email Automation", d: "Sequenced emails, transactional triggers and inbox-grade deliverability." },
  { i: Briefcase, t: "Project Tracking", d: "Project Agent tracks milestones, deadlines and deliverables." },
  { i: Users, t: "Team Management", d: "Roles, assignments and workload visibility across your firm." },
  { i: BookOpen, t: "Knowledge Base", d: "Knowledge Agent answers from your SOPs, pricing and policies." },
  { i: BarChart3, t: "Analytics Dashboard", d: "Real-time KPIs across leads, appointments, projects and revenue." },
  { i: Workflow, t: "Workflow Automation", d: "Operations Agent runs triggers, conditions and multi-step actions." },
  { i: CheckCircle2, t: "Client Onboarding", d: "Automated intake forms, contracts and welcome sequences." },
];

const STEPS = [
  { n: "01", t: "Capture Leads", d: "Inbound from WhatsApp, forms and ad platforms — instantly enriched." },
  { n: "02", t: "Qualify Prospects", d: "Lead Agent asks the right questions and scores fit in seconds." },
  { n: "03", t: "Book Appointments", d: "Appointment Agent proposes slots from your live calendar." },
  { n: "04", t: "Convert Clients", d: "Proposals, e-sign and invoices — all from the same conversation." },
  { n: "05", t: "Manage Projects", d: "Project Agent assigns tasks, tracks milestones and chases deadlines." },
  { n: "06", t: "Track Results", d: "Dashboards for revenue, conversion, team and workflow performance." },
];

const WORKFLOW = [
  { i: Target, t: "Lead" },
  { i: Sparkles, t: "Qualification" },
  { i: Send, t: "Follow-Up" },
  { i: CalendarCheck, t: "Appointment" },
  { i: Users, t: "Client" },
  { i: Briefcase, t: "Project" },
  { i: CheckCircle2, t: "Completion" },
];

const INTEGRATIONS = [
  "Meta WhatsApp",
  "Twilio WhatsApp",
  "Twilio SMS",
  "Google Calendar",
  "Outlook Calendar",
  "SMTP Email",
  "Webhooks",
  "Public API",
  "LinkedIn Leads",
  "Facebook Leads",
];

const ROLES = [
  { i: Shield, t: "Admin", d: "Full access. Billing, integrations, roles and global settings." },
  { i: UserCog, t: "Manager", d: "Team oversight, pipeline, project assignment and reporting." },
  { i: Briefcase, t: "Salesperson", d: "Owns leads, conversations, appointments and proposals." },
  { i: Users, t: "Team Member", d: "Executes assigned tasks and project deliverables." },
];

const TESTIMONIALS = [
  { n: "Sara K.", r: "Managing Partner, Tax Advisory", q: "We replaced three tools with SML Solutions. Our Appointment Agent alone books 40+ qualified meetings a week." },
  { n: "Daniel M.", r: "Founder, ERP Consulting", q: "Our Lead Agent qualifies WhatsApp inbound in seconds. Close rate up 32% this quarter." },
  { n: "Aisha R.", r: "Operations Lead, Agency", q: "Project Agent keeps every client deliverable visible. Manager dashboard is a game-changer." },
];

const FAQS = [
  { q: "How does WhatsApp Automation work?", a: "Connect Meta Cloud API or Twilio WhatsApp. Sales and Support Agents handle conversations 24/7 with human handoff when needed." },
  { q: "Can I manage leads from multiple sources?", a: "Yes — WhatsApp, web forms, Meta Lead Ads, LinkedIn Lead Gen and the public API all flow into one pipeline." },
  { q: "Does SML Solutions handle appointments and calendars?", a: "Appointment Agent syncs with Google and Outlook, proposes slots and sends reminders automatically." },
  { q: "How do projects and team management work?", a: "Project Agent tracks milestones, tasks, deadlines and assignments. Managers get a live dashboard across all engagements." },
  { q: "What integrations are supported?", a: "Meta WhatsApp, Twilio WhatsApp/SMS, Google & Outlook Calendar, SMTP, Webhooks, Public API, LinkedIn and Facebook Lead Forms." },
  { q: "How does role-based team access work?", a: "Admin, Manager, Salesperson and Team Member roles control what each user can see, edit and assign." },
];

function Landing() {
  return (
    <div className="min-h-screen bg-background">
      {/* NAV */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-28 max-w-7xl items-center justify-between px-6">
          <Link to="/" className="flex min-w-0 items-center font-display text-lg font-semibold">
            <img src={smlLogo} alt="SML Solutions" className="h-20 w-auto max-w-[15rem] object-contain" />
          </Link>

          <nav className="hidden items-center gap-8 text-sm text-muted-foreground lg:flex">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#workflow" className="hover:text-foreground">Workflow</a>
            <a href="#projects" className="hover:text-foreground">Projects</a>
            <a href="#integrations" className="hover:text-foreground">Integrations</a>
            <a href="#analytics" className="hover:text-foreground">Analytics</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/login"><Button variant="ghost" size="sm">Sign in</Button></Link>
            <Link to="/login">
              <Button size="sm" className="gradient-brand border-0 text-white">Book Demo</Button>
            </Link>
          </div>
        </div>
      </header>

      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,_var(--color-accent),transparent_65%)]" />
        <div className="absolute inset-x-0 top-0 -z-10 h-[600px] bg-[radial-gradient(circle_at_50%_0%,hsl(var(--primary)/0.15),transparent_60%)]" />

        <div className="mx-auto max-w-7xl px-6 pt-20 pb-16 text-center">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground shadow-soft">
            <Sparkles className="h-3 w-3 text-primary" /> Business Agent Operating System
          </div>
          <h1 className="mt-6 text-5xl font-bold tracking-tight md:text-7xl">
            Your <span className="text-gradient">Business Agent</span>,<br />
            always on duty.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground">
            Capture leads, qualify prospects, book appointments, onboard clients,
            manage projects and automate daily operations — from one Agent-powered platform.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link to="/login">
              <Button size="lg" className="gradient-brand border-0 text-white">
                Book Demo <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
            <Link to="/login">
              <Button size="lg" variant="outline">Start Free Trial</Button>
            </Link>
          </div>

          {/* Trust badges */}
          <div className="mx-auto mt-10 flex max-w-3xl flex-wrap items-center justify-center gap-2">
            {TRUST_BADGES.map((b) => (
              <Badge key={b} variant="outline" className="bg-card/80 text-xs font-normal">
                <Check className="mr-1 h-3 w-3 text-primary" />
                {b}
              </Badge>
            ))}
          </div>

          {/* Dashboard mock */}
          <div className="mx-auto mt-16 max-w-6xl rounded-2xl border border-border bg-card p-2 shadow-elevated">
            <div className="rounded-xl bg-gradient-to-br from-accent/40 via-background to-background p-6 md:p-8">
              {/* Top bar */}
              <div className="flex items-center justify-between border-b border-border/60 pb-4">
                <div className="flex items-center gap-2 text-sm">
                  <span className="h-2.5 w-2.5 rounded-full bg-destructive/60" />
                  <span className="h-2.5 w-2.5 rounded-full bg-warning/60" />
                  <span className="h-2.5 w-2.5 rounded-full bg-success/60" />
                  <span className="ml-3 text-muted-foreground">SML Solutions / dashboard</span>
                </div>
                <Badge variant="outline" className="text-xs">Live</Badge>
              </div>

              {/* KPI row */}
              <div className="mt-6 grid gap-3 md:grid-cols-4">
                {[
                  { i: Target, l: "New Leads", v: "284", d: "+18%" },
                  { i: CalendarCheck, l: "Appointments", v: "62", d: "+24%" },
                  { i: Briefcase, l: "Active Projects", v: "47", d: "+9%" },
                  { i: TrendingUp, l: "Revenue", v: "$184K", d: "+31%" },
                ].map((k) => (
                  <div key={k.l} className="rounded-lg border border-border/50 bg-card p-4 text-left shadow-soft">
                    <div className="flex items-center justify-between">
                      <k.i className="h-4 w-4 text-primary" />
                      <span className="text-xs font-medium text-success">{k.d}</span>
                    </div>
                    <div className="mt-3 text-2xl font-semibold">{k.v}</div>
                    <div className="text-xs text-muted-foreground">{k.l}</div>
                  </div>
                ))}
              </div>

              {/* Lower row: pipeline + chart */}
              <div className="mt-4 grid gap-3 md:grid-cols-3">
                <div className="md:col-span-2 rounded-lg border border-border/50 bg-card p-4 text-left shadow-soft">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">Pipeline this week</span>
                    <span className="text-xs text-muted-foreground">Lead Agent</span>
                  </div>
                  <div className="mt-4 flex h-32 items-end gap-2">
                    {[40, 65, 55, 80, 72, 95, 88].map((h, i) => (
                      <div key={i} className="flex-1 rounded-t-md gradient-brand opacity-90" style={{ height: `${h}%` }} />
                    ))}
                  </div>
                </div>
                <div className="rounded-lg border border-border/50 bg-card p-4 text-left shadow-soft">
                  <div className="text-sm font-semibold">Agents on duty</div>
                  <div className="mt-3 space-y-2 text-sm">
                    {["Lead Agent", "Sales Agent", "Appointment Agent", "Project Agent"].map((a) => (
                      <div key={a} className="flex items-center justify-between">
                        <span className="text-muted-foreground">{a}</span>
                        <span className="inline-flex items-center gap-1 text-xs text-success">
                          <span className="h-1.5 w-1.5 rounded-full bg-success" /> active
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SOCIAL PROOF */}
      <section className="border-y border-border/60 bg-secondary/30 py-14">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid gap-6 md:grid-cols-4">
            {STATS.map((s) => (
              <div key={s.label} className="text-center">
                <div className="text-4xl font-bold text-gradient">{s.val}</div>
                <div className="mt-1 text-sm text-muted-foreground">{s.label}</div>
              </div>
            ))}
          </div>
          <div className="mt-12">
            <div className="text-center text-xs uppercase tracking-wider text-muted-foreground">
              Trusted by service firms, agencies and consultancies
            </div>
            <div className="mt-6 grid grid-cols-2 gap-6 opacity-60 md:grid-cols-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex h-10 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
                  <Building2 className="mr-2 h-3 w-3" /> Client {i + 1}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="py-24">
        <div className="mx-auto max-w-7xl px-6">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="outline" className="mb-3">Platform</Badge>
            <h2 className="text-4xl font-bold">One platform. Every business operation.</h2>
            <p className="mt-3 text-muted-foreground">
              From the first hello to project delivery — handled by specialized Agents working together.
            </p>
          </div>
          <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <Card key={f.t} className="p-6 transition hover:shadow-elevated">
                <div className="grid h-10 w-10 place-items-center rounded-lg bg-accent text-primary">
                  <f.i className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-lg font-semibold">{f.t}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.d}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="workflow" className="border-y border-border/60 bg-secondary/30 py-24">
        <div className="mx-auto max-w-7xl px-6">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="outline" className="mb-3">How it works</Badge>
            <h2 className="text-4xl font-bold">Six steps. Fully automated.</h2>
          </div>
          <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {STEPS.map((s) => (
              <Card key={s.n} className="p-6">
                <div className="font-display text-3xl font-bold text-gradient">{s.n}</div>
                <h3 className="mt-3 text-lg font-semibold">{s.t}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{s.d}</p>
              </Card>
            ))}
          </div>

          {/* Workflow visual */}
          <div className="mt-16">
            <div className="text-center text-sm font-medium text-muted-foreground">
              Automation Workflow
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              {WORKFLOW.map((w, i) => (
                <div key={w.t} className="flex items-center gap-2">
                  <div className="flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm shadow-soft">
                    <w.i className="h-4 w-4 text-primary" />
                    <span className="font-medium">{w.t}</span>
                  </div>
                  {i < WORKFLOW.length - 1 && (
                    <ArrowRight className="h-4 w-4 text-muted-foreground" />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* PROJECT MANAGEMENT */}
      <section id="projects" className="py-24">
        <div className="mx-auto grid max-w-7xl gap-12 px-6 lg:grid-cols-2 lg:items-center">
          <div>
            <Badge variant="outline" className="mb-3">Project Agent</Badge>
            <h2 className="text-4xl font-bold">Deliver every project on time.</h2>
            <p className="mt-3 text-muted-foreground">
              From kickoff to completion — milestones, tasks, deadlines and team assignments
              tracked in one manager dashboard.
            </p>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {[
                { i: Layers, t: "Projects" },
                { i: Target, t: "Milestones" },
                { i: CheckCircle2, t: "Tasks" },
                { i: Clock, t: "Deadlines" },
                { i: Users, t: "Team Assignments" },
                { i: LineChart, t: "Manager Dashboard" },
                { i: TrendingUp, t: "Progress Tracking" },
              ].map((x) => (
                <li key={x.t} className="flex items-center gap-2 text-sm">
                  <x.i className="h-4 w-4 text-primary" /> {x.t}
                </li>
              ))}
            </ul>
          </div>
          <Card className="overflow-hidden p-0">
            <div className="border-b border-border/60 bg-secondary/50 p-4 text-sm font-semibold">
              Active projects
            </div>
            <div className="divide-y divide-border/60">
              {[
                { n: "ERP rollout — Acme Inc", p: 78, s: "On track" },
                { n: "Tax filing Q4 — Northwind", p: 45, s: "In progress" },
                { n: "CRM migration — Globex", p: 92, s: "Wrapping up" },
                { n: "Audit prep — Initech", p: 30, s: "Just started" },
              ].map((pr) => (
                <div key={pr.n} className="p-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">{pr.n}</span>
                    <span className="text-xs text-muted-foreground">{pr.s}</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div className="h-full gradient-brand" style={{ width: `${pr.p}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </section>

      {/* COMMUNICATION */}
      <section className="border-y border-border/60 bg-secondary/30 py-24">
        <div className="mx-auto max-w-7xl px-6">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="outline" className="mb-3">Communication</Badge>
            <h2 className="text-4xl font-bold">Multi-channel. Multi-Agent.</h2>
            <p className="mt-3 text-muted-foreground">
              WhatsApp, Email and SMS work in parallel — with automated reminders and follow-ups.
            </p>
          </div>
          <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[
              { i: MessageSquare, t: "WhatsApp Agent", d: "Two-way conversations with Meta & Twilio WhatsApp." },
              { i: Mail, t: "Email Notifications", d: "Transactional and sequenced campaigns via SMTP." },
              { i: Phone, t: "SMS Fallback", d: "Twilio SMS as an optional backup channel." },
              { i: CalendarCheck, t: "Appointment Reminders", d: "Automated 24h and 1h reminders to reduce no-shows." },
              { i: Send, t: "Follow-Up Sequences", d: "Drip campaigns triggered by lead stage and behavior." },
              { i: PhoneCall, t: "Customer Notifications", d: "Proactive updates across projects, invoices and bookings." },
            ].map((f) => (
              <Card key={f.t} className="p-6">
                <div className="grid h-10 w-10 place-items-center rounded-lg bg-accent text-primary">
                  <f.i className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-lg font-semibold">{f.t}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.d}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* INTEGRATIONS */}
      <section id="integrations" className="py-24">
        <div className="mx-auto max-w-6xl px-6">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="outline" className="mb-3">Integrations</Badge>
            <h2 className="text-4xl font-bold">Plugs into your stack.</h2>
            <p className="mt-3 text-muted-foreground">
              Native integrations with the channels, calendars and platforms you already use.
            </p>
          </div>
          <div className="mt-12 grid grid-cols-2 gap-3 md:grid-cols-5">
            {INTEGRATIONS.map((n) => (
              <div
                key={n}
                className="flex items-center gap-2 rounded-lg border border-border bg-card p-4 text-sm shadow-soft transition hover:shadow-elevated"
              >
                <Webhook className="h-4 w-4 text-primary" />
                <span className="font-medium">{n}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ANALYTICS */}
      <section id="analytics" className="border-y border-border/60 bg-secondary/30 py-24">
        <div className="mx-auto grid max-w-7xl gap-12 px-6 lg:grid-cols-2 lg:items-center">
          <div>
            <Badge variant="outline" className="mb-3">Analytics</Badge>
            <h2 className="text-4xl font-bold">Decisions backed by real data.</h2>
            <p className="mt-3 text-muted-foreground">
              KPI cards and charts across every part of your operation.
            </p>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {[
                "Lead Conversion Tracking",
                "Appointment Conversion Rates",
                "Team Performance",
                "Project Performance",
                "Workflow Reports",
                "Communication Reports",
              ].map((x) => (
                <li key={x} className="flex items-center gap-2 text-sm">
                  <Check className="h-4 w-4 text-primary" /> {x}
                </li>
              ))}
            </ul>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { l: "Lead → Client", v: "28.4%", i: Target },
              { l: "Appt. conversion", v: "61%", i: CalendarCheck },
              { l: "Avg. response", v: "42s", i: Clock },
              { l: "On-time delivery", v: "94%", i: CheckCircle2 },
            ].map((k) => (
              <Card key={k.l} className="p-5">
                <k.i className="h-5 w-5 text-primary" />
                <div className="mt-3 text-3xl font-bold">{k.v}</div>
                <div className="text-xs text-muted-foreground">{k.l}</div>
                <div className="mt-4 flex h-16 items-end gap-1">
                  {[30, 50, 40, 70, 60, 85, 75].map((h, i) => (
                    <div key={i} className="flex-1 rounded-t bg-primary/70" style={{ height: `${h}%` }} />
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* ROLES */}
      <section className="py-24">
        <div className="mx-auto max-w-7xl px-6">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="outline" className="mb-3">Roles & Access</Badge>
            <h2 className="text-4xl font-bold">Granular role management.</h2>
            <p className="mt-3 text-muted-foreground">
              Give every team member exactly the access they need — nothing more.
            </p>
          </div>
          <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {ROLES.map((r) => (
              <Card key={r.t} className="p-6">
                <div className="grid h-10 w-10 place-items-center rounded-lg bg-accent text-primary">
                  <r.i className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-lg font-semibold">{r.t}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{r.d}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* TESTIMONIALS */}
      <section className="border-y border-border/60 bg-secondary/30 py-24">
        <div className="mx-auto max-w-7xl px-6">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="outline" className="mb-3">Customer stories</Badge>
            <h2 className="text-4xl font-bold">Loved by modern service businesses.</h2>
          </div>
          <div className="mt-12 grid gap-4 md:grid-cols-3">
            {TESTIMONIALS.map((t) => (
              <Card key={t.n} className="p-6">
                <div className="flex gap-1 text-warning">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star key={i} className="h-4 w-4 fill-current" />
                  ))}
                </div>
                <p className="mt-4 text-sm leading-relaxed">"{t.q}"</p>
                <div className="mt-6 border-t border-border/60 pt-4">
                  <div className="text-sm font-semibold">{t.n}</div>
                  <div className="text-xs text-muted-foreground">{t.r}</div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-24">
        <div className="mx-auto max-w-3xl px-6">
          <div className="text-center">
            <Badge variant="outline" className="mb-3">FAQ</Badge>
            <h2 className="text-4xl font-bold">Questions, answered.</h2>
          </div>
          <Accordion type="single" collapsible className="mt-10">
            {FAQS.map((f, i) => (
              <AccordionItem key={i} value={`item-${i}`}>
                <AccordionTrigger>{f.q}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="relative overflow-hidden border-t border-border/60 py-24">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_center,_hsl(var(--primary)/0.18),transparent_70%)]" />
        <div className="mx-auto max-w-3xl px-6 text-center">
          <h2 className="text-4xl font-bold md:text-5xl">
            Ready to automate your <span className="text-gradient">business operations?</span>
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
            Put your Business Agent on duty today — and unify lead, sales, project and operations workflows.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link to="/login">
              <Button size="lg" className="gradient-brand border-0 text-white">
                Book Demo <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
            <Link to="/login">
              <Button size="lg" variant="outline">Start Free Trial</Button>
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-border/60 py-10 text-center text-sm text-muted-foreground">
        <div>
          © {new Date().getFullYear()} SML Solutions — Business Agent Operating System for modern service firms.
        </div>
        <div className="mt-2">
          <Link to="/connect" className="text-primary underline underline-offset-4">
            Connect your AI assistant (ChatGPT, Claude)
          </Link>
        </div>
      </footer>
    </div>
  );
}
