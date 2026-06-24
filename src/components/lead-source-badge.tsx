import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  MessageCircle, Facebook, Linkedin, Globe, UserPlus, Webhook, Instagram, Mail,
} from "lucide-react";

export const LEAD_SOURCES: Record<string, { label: string; Icon: any; cls: string }> = {
  whatsapp:           { label: "WhatsApp",        Icon: MessageCircle, cls: "bg-green-500/10 text-green-700 border-green-500/30 dark:text-green-400" },
  facebook:           { label: "Facebook",        Icon: Facebook,      cls: "bg-blue-500/10 text-blue-700 border-blue-500/30 dark:text-blue-400" },
  meta_lead_ads:      { label: "FB Lead Ads",     Icon: Facebook,      cls: "bg-blue-500/10 text-blue-700 border-blue-500/30 dark:text-blue-400" },
  messenger:          { label: "Messenger",       Icon: Facebook,      cls: "bg-sky-500/10 text-sky-700 border-sky-500/30 dark:text-sky-400" },
  instagram:          { label: "Instagram",       Icon: Instagram,     cls: "bg-pink-500/10 text-pink-700 border-pink-500/30 dark:text-pink-400" },
  linkedin:           { label: "LinkedIn",        Icon: Linkedin,      cls: "bg-blue-700/10 text-blue-800 border-blue-700/30 dark:text-blue-300" },
  linkedin_lead_forms:{ label: "LinkedIn Forms",  Icon: Linkedin,      cls: "bg-blue-700/10 text-blue-800 border-blue-700/30 dark:text-blue-300" },
  website:            { label: "Website",         Icon: Globe,         cls: "bg-indigo-500/10 text-indigo-700 border-indigo-500/30 dark:text-indigo-400" },
  webhook:            { label: "Webhook",         Icon: Webhook,       cls: "bg-purple-500/10 text-purple-700 border-purple-500/30 dark:text-purple-400" },
  api:                { label: "API",             Icon: Webhook,       cls: "bg-purple-500/10 text-purple-700 border-purple-500/30 dark:text-purple-400" },
  manual:             { label: "Manual",          Icon: UserPlus,      cls: "bg-muted text-foreground border-border" },
  email:              { label: "Email",           Icon: Mail,          cls: "bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-400" },
};

function normalize(src?: string | null): string {
  if (!src) return "manual";
  const s = src.toLowerCase().replace(/[\s-]+/g, "_");
  if (LEAD_SOURCES[s]) return s;
  if (s.includes("whatsapp")) return "whatsapp";
  if (s.includes("meta") || s.includes("facebook")) return "facebook";
  if (s.includes("linkedin")) return "linkedin";
  if (s.includes("instagram")) return "instagram";
  if (s.includes("messenger")) return "messenger";
  if (s.includes("web")) return "website";
  if (s.includes("api") || s.includes("hook")) return "api";
  return "manual";
}

export function LeadSourceBadge({ source, showLabel = true, className }: { source?: string | null; showLabel?: boolean; className?: string }) {
  const key = normalize(source);
  const c = LEAD_SOURCES[key];
  const Icon = c.Icon;
  return (
    <Badge variant="outline" className={cn("gap-1 px-1.5 py-0 text-[10px] font-medium", c.cls, className)}>
      <Icon className="h-3 w-3" />
      {showLabel && <span>{c.label}</span>}
    </Badge>
  );
}

export const LEAD_SOURCE_OPTIONS = [
  "whatsapp", "facebook", "meta_lead_ads", "messenger", "instagram",
  "linkedin", "linkedin_lead_forms", "website", "webhook", "api", "manual", "email",
];
