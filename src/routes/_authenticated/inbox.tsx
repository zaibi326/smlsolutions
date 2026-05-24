import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { listConversations, listMessages } from "@/lib/inbox.queries";
import { sendOutboundMessage, setConversationMode, markConversationRead, regenerateAIReply, sendInboundDemo } from "@/lib/inbox.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Bot, Send, RefreshCw, MessageSquarePlus, User, Sparkles, Phone } from "lucide-react";
import { formatRelativeTime, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const convosOpts = queryOptions({ queryKey: ["conversations"], queryFn: () => listConversations() });

export const Route = createFileRoute("/_authenticated/inbox")({
  head: () => ({ meta: [{ title: "Inbox — Inboxly" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(convosOpts),
  component: InboxPage,
});

function InboxPage() {
  const { data } = useSuspenseQuery(convosOpts);
  const qc = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(data.conversations[0]?.id ?? null);

  useEffect(() => {
    const ch = supabase.channel("inbox-conversations")
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, () => qc.invalidateQueries({ queryKey: ["conversations"] }))
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
        qc.invalidateQueries({ queryKey: ["conversations"] });
        qc.invalidateQueries({ queryKey: ["messages"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [qc]);

  useEffect(() => {
    if (!activeId && data.conversations[0]) setActiveId(data.conversations[0].id);
  }, [data.conversations, activeId]);

  return (
    <div className="grid h-full md:grid-cols-[340px_1fr]">
      <ConversationList convos={data.conversations} activeId={activeId} onSelect={setActiveId} />
      <div className="hidden md:block">
        {activeId ? <ChatPane conversationId={activeId} /> : <EmptyChat />}
      </div>
      <div className="md:hidden">
        {activeId && <ChatPane conversationId={activeId} onBack={() => setActiveId(null)} />}
      </div>
    </div>
  );
}

function ConversationList({ convos, activeId, onSelect }: { convos: any[]; activeId: string | null; onSelect: (id: string) => void }) {
  const [q, setQ] = useState("");
  const filtered = convos.filter((c) => {
    const name = c.contact_name || c.contact_phone || "";
    return name.toLowerCase().includes(q.toLowerCase()) || (c.last_message_preview ?? "").toLowerCase().includes(q.toLowerCase());
  });
  return (
    <div className="flex h-full flex-col border-r border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border p-3">
        <Input placeholder="Search conversations" value={q} onChange={(e) => setQ(e.target.value)} className="h-9" />
        <NewConversationDialog />
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {filtered.length === 0 && (
          <div className="p-6 text-center text-sm text-muted-foreground">
            No conversations yet. Click <strong>+</strong> to simulate one.
          </div>
        )}
        {filtered.map((c) => {
          const active = c.id === activeId;
          return (
            <button key={c.id} onClick={() => onSelect(c.id)}
              className={cn("flex w-full items-start gap-3 border-b border-border/50 px-4 py-3 text-left transition hover:bg-accent/40", active && "bg-accent/60")}>
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold uppercase text-primary">
                {initials(c.contact_name, c.contact_phone)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="truncate text-sm font-medium">{c.contact_name || c.contact_phone}</div>
                  <div className="shrink-0 text-[10px] text-muted-foreground">{c.last_message_at ? formatRelativeTime(c.last_message_at) : ""}</div>
                </div>
                <div className="flex items-center gap-2">
                  <p className="truncate text-xs text-muted-foreground">{c.last_message_preview ?? "No messages yet"}</p>
                  {c.unread_count > 0 && <span className="shrink-0 rounded-full bg-primary px-1.5 text-[10px] font-medium text-primary-foreground">{c.unread_count}</span>}
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  <Badge variant={c.mode === "ai" ? "default" : "secondary"} className={cn("h-4 text-[10px]", c.mode === "ai" && "gradient-brand border-0 text-white")}>
                    {c.mode === "ai" ? <><Bot className="mr-1 h-2.5 w-2.5" />AI</> : <><User className="mr-1 h-2.5 w-2.5" />Human</>}
                  </Badge>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function EmptyChat() {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-secondary/30 text-center">
      <div className="grid h-16 w-16 place-items-center rounded-2xl gradient-brand text-white shadow-elevated">
        <Sparkles className="h-7 w-7" />
      </div>
      <h3 className="mt-4 font-display text-lg font-semibold">Select a conversation</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">Pick a thread from the list or simulate an inbound message to see the AI agent respond.</p>
    </div>
  );
}

const messagesOpts = (id: string) => queryOptions({ queryKey: ["messages", id], queryFn: () => listMessages({ data: { conversation_id: id } }) });

function ChatPane({ conversationId, onBack }: { conversationId: string; onBack?: () => void }) {
  const { data } = useSuspenseQuery(messagesOpts(conversationId));
  const qc = useQueryClient();
  const send = useServerFn(sendOutboundMessage);
  const toggle = useServerFn(setConversationMode);
  const markRead = useServerFn(markConversationRead);
  const regen = useServerFn(regenerateAIReply);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => { markRead({ data: { conversation_id: conversationId } }).catch(() => {}); }, [conversationId, markRead]);
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [data.messages.length]);

  const conv = data.conversation;
  if (!conv) return <EmptyChat />;

  const handleSend = async () => {
    if (!text.trim()) return;
    setSending(true);
    try {
      await send({ data: { conversation_id: conversationId, content: text.trim() } });
      setText("");
      qc.invalidateQueries({ queryKey: ["messages", conversationId] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Send failed"); }
    finally { setSending(false); }
  };

  const onToggleMode = async (ai: boolean) => {
    await toggle({ data: { conversation_id: conversationId, mode: ai ? "ai" : "human" } });
    qc.invalidateQueries({ queryKey: ["conversations"] });
    qc.invalidateQueries({ queryKey: ["messages", conversationId] });
  };

  const onRegen = async () => {
    toast.promise(regen({ data: { conversation_id: conversationId } }).then(() => qc.invalidateQueries({ queryKey: ["messages", conversationId] })),
      { loading: "AI is thinking...", success: "AI replied", error: (e) => e?.message ?? "Failed" });
  };

  return (
    <div className="flex h-full flex-col bg-secondary/20">
      <header className="flex items-center justify-between border-b border-border bg-card px-4 py-3">
        <div className="flex items-center gap-3">
          {onBack && <button onClick={onBack} className="text-sm text-muted-foreground">← Back</button>}
          <div className="grid h-10 w-10 place-items-center rounded-full bg-primary/10 text-sm font-semibold uppercase text-primary">
            {initials(conv.contact_name, conv.contact_phone)}
          </div>
          <div>
            <div className="text-sm font-semibold">{conv.contact_name || conv.contact_phone}</div>
            <div className="flex items-center gap-1 text-xs text-muted-foreground"><Phone className="h-3 w-3" /> {conv.contact_phone}</div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-md border border-border bg-background px-3 py-1.5 text-xs">
            <Bot className="h-3.5 w-3.5 text-primary" /> AI auto-reply
            <Switch checked={conv.mode === "ai"} onCheckedChange={onToggleMode} />
          </div>
          <Button size="sm" variant="outline" onClick={onRegen}><RefreshCw className="mr-1.5 h-3.5 w-3.5" />Regenerate</Button>
        </div>
      </header>

      <div ref={scrollRef} className="scrollbar-thin flex-1 space-y-3 overflow-y-auto p-6">
        {data.messages.length === 0 && (
          <div className="grid h-full place-items-center text-center text-sm text-muted-foreground">No messages yet</div>
        )}
        {data.messages.map((m: any) => {
          const outgoing = m.direction === "outbound";
          return (
            <div key={m.id} className={cn("flex w-full flex-col gap-1", outgoing ? "items-end" : "items-start")}>
              <div className={cn(
                "inline-block max-w-[78%] break-words rounded-2xl px-4 py-2 text-sm shadow-soft",
                outgoing
                  ? (m.sender === "ai" ? "gradient-brand rounded-br-sm text-white" : "rounded-br-sm bg-primary text-primary-foreground")
                  : "rounded-bl-sm bg-card",
              )}>
                {m.type === "image" && m.media_url && (
                  <img src={m.media_url} alt="" className="mb-2 max-h-64 rounded-lg" />
                )}
                {m.type === "audio" && (
                  <div className="mb-1 text-xs opacity-80">🎙️ Voice note</div>
                )}
                {m.transcription && <div className="mb-1 text-xs italic opacity-80">"{m.transcription}"</div>}
                <div className="whitespace-pre-wrap break-words">{m.content}</div>
              </div>
              <div className="flex items-center gap-1.5 px-1 text-[10px] text-muted-foreground">
                {m.sender === "ai" && <Bot className="h-2.5 w-2.5" />}
                {m.sender === "human" && <User className="h-2.5 w-2.5" />}
                <span>{m.sender === "ai" ? "AI" : m.sender === "human" ? "You" : conv.contact_name || "Contact"}</span>
                <span>· {formatRelativeTime(m.created_at)}</span>
                {m.status === "failed" && <span className="text-destructive">· failed</span>}
              </div>
            </div>
          );
        })}
      </div>

      <div className="border-t border-border bg-card p-3">
        <div className="flex items-end gap-2">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message..." rows={2}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); } }} />
          <Button onClick={handleSend} disabled={sending || !text.trim()} className="gradient-brand border-0 text-white"><Send className="h-4 w-4" /></Button>
        </div>
        <div className="mt-1 text-[11px] text-muted-foreground">Press Enter to send · Toggle AI off to type as yourself</div>
      </div>
    </div>
  );
}

function NewConversationDialog() {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [content, setContent] = useState("Hi, I'm interested in your ERP services. Can you help?");
  const [busy, setBusy] = useState(false);
  const fn = useServerFn(sendInboundDemo);
  const qc = useQueryClient();

  const submit = async () => {
    setBusy(true);
    try {
      await fn({ data: { phone, name: name || undefined, content } });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      setOpen(false);
      toast.success("Inbound message simulated — AI is replying");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="icon" variant="outline" className="h-9 w-9"><MessageSquarePlus className="h-4 w-4" /></Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Simulate inbound message</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>Phone (E.164)</Label><Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+923001234567" /></div>
          <div><Label>Name (optional)</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ali Khan" /></div>
          <div><Label>Message</Label><Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={3} /></div>
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={busy || !phone || !content} className="gradient-brand border-0 text-white">Send</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
