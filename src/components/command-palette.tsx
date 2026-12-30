import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  MessageSquare,
  Users,
  BarChart3,
  Bot,
  Settings as SettingsIcon,
  Building2,
  BookOpen,
  Calendar,
  Kanban,
  Bell,
  Users2,
  Zap,
  LayoutDashboard,
  FolderKanban,
  Receipt,
  FileText,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";

const NAV = [
  { to: "/dashboard", icon: LayoutDashboard, label: "Dashboard" },
  { to: "/inbox", icon: MessageSquare, label: "Inbox" },
  { to: "/contacts", icon: Users, label: "Contacts" },
  { to: "/pipeline", icon: Kanban, label: "Pipeline" },
  { to: "/reminders", icon: Bell, label: "Reminders" },
  { to: "/analytics", icon: BarChart3, label: "Analytics" },
  { to: "/business", icon: Building2, label: "Business" },
  { to: "/knowledge", icon: BookOpen, label: "Knowledge" },
  { to: "/appointments", icon: Calendar, label: "Appointments" },
  { to: "/prompts", icon: Bot, label: "Agent Prompts" },
  { to: "/invoices", icon: Receipt, label: "Invoices" },
  { to: "/proposals", icon: FileText, label: "Proposals" },
  { to: "/projects", icon: FolderKanban, label: "Projects" },
  { to: "/workflows", icon: Zap, label: "Workflows" },
  { to: "/team", icon: Users2, label: "Team" },
  { to: "/settings", icon: SettingsIcon, label: "Settings" },
];

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const go = (to: string) => {
    setOpen(false);
    navigate({ to });
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="gap-2 text-xs text-muted-foreground"
      >
        <Search className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Search…</span>
        <kbd className="hidden sm:inline-flex pointer-events-none h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium">
          ⌘K
        </kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Jump to a page or action…" />
        <CommandList>
          <CommandEmpty>No results.</CommandEmpty>
          <CommandGroup heading="Navigate">
            {NAV.map((n) => (
              <CommandItem
                key={n.to}
                value={n.label}
                onSelect={() => go(n.to)}
              >
                <n.icon className="mr-2 h-4 w-4" />
                {n.label}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Quick actions">
            <CommandItem value="new contact" onSelect={() => go("/contacts")}>
              <Users className="mr-2 h-4 w-4" />
              Add contact
            </CommandItem>
            <CommandItem value="new project" onSelect={() => go("/projects")}>
              <FolderKanban className="mr-2 h-4 w-4" />
              Add project
            </CommandItem>
            <CommandItem value="appointments today" onSelect={() => go("/appointments")}>
              <Calendar className="mr-2 h-4 w-4" />
              Today's appointments
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
