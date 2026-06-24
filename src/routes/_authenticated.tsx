import {
  createFileRoute,
  Outlet,
  redirect,
  Link,
  useNavigate,
  useLocation,
} from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { getMyRole, type AppRole } from "@/lib/me.functions";
import {
  MessageSquare,
  Users,
  BarChart3,
  Bot,
  Settings as SettingsIcon,
  LogOut,
  Menu,
  X,
  Sparkles,
  Building2,
  BookOpen,
  Calendar,
  Kanban,
  Bell,
  Users2,
  Zap,
  LayoutDashboard,
  FolderKanban,
  Repeat,
  Receipt,
  FileText,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { NotificationBell } from "@/components/notification-bell";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { CommandPalette } from "@/components/command-palette";

async function waitForRestoredSession(): Promise<Session | null> {
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session;

  return await new Promise<Session | null>((resolve) => {
    const timeout = window.setTimeout(() => {
      subscription.unsubscribe();
      resolve(null);
    }, 2500);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "INITIAL_SESSION" && event !== "SIGNED_IN") return;
      window.clearTimeout(timeout);
      subscription.unsubscribe();
      resolve(session);
    });
  });
}


export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const session = await waitForRestoredSession();
    if (!session) throw redirect({ to: "/login" });
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/login" });
  },
  component: AuthenticatedLayout,
  pendingComponent: () => (
    <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
      Loading dashboard…
    </div>
  ),
  errorComponent: ({ error, reset }) => (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">Couldn't load this page</h1>
        <p className="mt-2 text-sm text-muted-foreground">{error.message}</p>
        <button
          onClick={() => reset()}
          className="mt-6 inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          Try again
        </button>
      </div>
    </div>
  ),
});

// Each nav item can opt-in to role gating. Empty `roles` = visible to everyone.
const NAV: { to: string; icon: any; label: string; roles?: AppRole[] }[] = [
  { to: "/dashboard", icon: LayoutDashboard, label: "Dashboard", roles: ["admin", "manager"] },
  { to: "/inbox", icon: MessageSquare, label: "Inbox" },
  { to: "/contacts", icon: Users, label: "Contacts", roles: ["admin", "manager", "sales"] },
  { to: "/pipeline", icon: Kanban, label: "Pipeline", roles: ["admin", "manager", "sales"] },
  { to: "/reminders", icon: Bell, label: "Reminders" },
  { to: "/analytics", icon: BarChart3, label: "Analytics", roles: ["admin", "manager"] },
  { to: "/business", icon: Building2, label: "Business", roles: ["admin", "manager"] },
  { to: "/knowledge", icon: BookOpen, label: "Knowledge" },
  { to: "/appointments", icon: Calendar, label: "Appointments" },
  { to: "/prompts", icon: Bot, label: "Agent Prompts", roles: ["admin", "manager"] },
  { to: "/projects", icon: FolderKanban, label: "Projects", roles: ["admin", "manager", "sales", "support"] },
  { to: "/workflows", icon: Zap, label: "Workflows", roles: ["admin", "manager"] },
  { to: "/sequences", icon: Repeat, label: "Sequences", roles: ["admin", "manager"] },
  { to: "/invoices", icon: Receipt, label: "Invoices", roles: ["admin", "manager", "sales"] },
  { to: "/proposals", icon: FileText, label: "Proposals", roles: ["admin", "manager", "sales"] },
  { to: "/team", icon: Users2, label: "Team", roles: ["admin", "manager"] },
  // Admin Panel — hidden from sidebar; access via direct URL /admin (admin role only)
  { to: "/settings", icon: SettingsIcon, label: "Settings", roles: ["admin"] },
];

function AuthenticatedLayout() {
  const navigate = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState("");
  const [open, setOpen] = useState(false);
  const fetchRole = useServerFn(getMyRole);
  const roleQ = useQuery({ queryKey: ["my-role"], queryFn: () => fetchRole() });
  const myRole: AppRole = roleQ.data?.role ?? "admin";
  const visibleNav = NAV.filter((n) => !n.roles || n.roles.includes(myRole));

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? ""));
  }, []);

  const logout = async () => {
    await supabase.auth.signOut();
    toast.success("Signed out");
    navigate({ to: "/login" });
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform lg:relative lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-5">
          <Link
            to="/inbox"
            className="flex items-center gap-2 font-display text-base font-semibold"
          >
            <span className="grid h-8 w-8 place-items-center rounded-lg gradient-brand text-white">
              <MessageSquare className="h-4 w-4" />
            </span>
            Inboxly
          </Link>
          <button className="lg:hidden" onClick={() => setOpen(false)}>
            <X className="h-5 w-5" />
          </button>
        </div>
        <nav className="flex-1 space-y-1 p-3">
          {visibleNav.map((n) => {
            const active = loc.pathname.startsWith(n.to);
            return (
              <Link
                key={n.to}
                to={n.to}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition",
                  active
                    ? "bg-sidebar-accent text-foreground"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-foreground",
                )}
              >
                <n.icon className="h-4 w-4" />
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-sidebar-border p-3">
          <div className="mb-3 rounded-md border border-sidebar-border bg-sidebar-accent/40 p-3">
            <div className="flex items-center gap-2 text-xs font-medium">
              <Sparkles className="h-3 w-3 text-primary" />
              Agent status
            </div>
            <div className="mt-1 text-xs text-muted-foreground">Smart Engine connected</div>
          </div>
          <div className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm">
            <div className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
              {email[0]?.toUpperCase() ?? "U"}
            </div>
            <div className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{email}</div>
            <button
              onClick={logout}
              className="rounded p-1 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {open && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />
      )}

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-16 items-center gap-3 border-b border-border bg-card px-4">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          <Link to="/inbox" className="font-display text-base font-semibold lg:hidden">
            Inboxly
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <CommandPalette />
            <WorkspaceSwitcher />
            <NotificationBell />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
