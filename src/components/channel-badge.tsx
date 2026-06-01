import { MessageCircle, Instagram, Facebook, Mail, Phone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const CHANNELS: Record<string, { label: string; Icon: any; cls: string }> = {
  whatsapp: { label: "WhatsApp", Icon: MessageCircle, cls: "bg-green-500/10 text-green-700 border-green-500/30 dark:text-green-400" },
  instagram: { label: "Instagram", Icon: Instagram, cls: "bg-pink-500/10 text-pink-700 border-pink-500/30 dark:text-pink-400" },
  messenger: { label: "Messenger", Icon: Facebook, cls: "bg-blue-500/10 text-blue-700 border-blue-500/30 dark:text-blue-400" },
  email: { label: "Email", Icon: Mail, cls: "bg-muted text-foreground border-border" },
  sms: { label: "SMS", Icon: Phone, cls: "bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-400" },
};

export function ChannelIcon({ channel, className }: { channel?: string | null; className?: string }) {
  const c = CHANNELS[(channel || "whatsapp").toLowerCase()] ?? CHANNELS.whatsapp;
  const Icon = c.Icon;
  return <Icon className={cn("h-3.5 w-3.5", className)} aria-label={c.label} />;
}

export function ChannelBadge({ channel, showLabel = false }: { channel?: string | null; showLabel?: boolean }) {
  const c = CHANNELS[(channel || "whatsapp").toLowerCase()] ?? CHANNELS.whatsapp;
  const Icon = c.Icon;
  return (
    <Badge variant="outline" className={cn("gap-1 px-1.5 py-0 text-[10px] font-medium", c.cls)}>
      <Icon className="h-3 w-3" />
      {showLabel && <span>{c.label}</span>}
    </Badge>
  );
}

export const CHANNEL_OPTIONS = Object.entries(CHANNELS).map(([key, v]) => ({ value: key, label: v.label }));
