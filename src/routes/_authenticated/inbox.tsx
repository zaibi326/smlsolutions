import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { listConversations, listMessages } from "@/lib/inbox.queries";
import { sendOutboundMessage, setConversationMode, markConversationRead, regenerateAIReply, sendInboundDemo, summarizeConversation } from "@/lib/inbox.functions";
import { sendVoiceMessage } from "@/lib/voice.functions";
import { VoiceRecorderButton } from "@/components/voice-recorder-button";
import { suggestFollowup } from "@/lib/ai-suggestions.functions";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Bot, Send, RefreshCw, MessageSquarePlus, User, Sparkles, Phone, Check, CheckCheck, Clock, AlertCircle, WifiOff, Flame, Zap, TrendingUp, HandMetal, ChevronDown, ChevronUp, History } from "lucide-react";
import { RealtimeStatus } from "@/components/realtime-status";
import { ChannelBadge, ChannelIcon } from "@/components/channel-badge";
import { ContactTimelineSheet } from "@/components/contact-timeline-sheet";
import { SavedViewsMenu } from "@/components/saved-views-menu";
import { useThrottledInvalidate } from "@/lib/use-throttled-invalidate";
import { formatRelativeTime, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useRole } from "@/hooks/use-role";
import { toast } from "sonner";

const convosOpts = queryOptions({ queryKey: ["conversations"], queryFn: () => listConversations() });

export const Route = createFileRoute("/_authenticated/inbox")({
  head: () => ({ meta: [{ title: "Inbox — SML Solutions" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(convosOpts),
  component: InboxPage,
});

function InboxPage() {
  const { data } = useSuspenseQuery(convosOpts);
  const qc = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(data.conversations[0]?.id ?? null);
  const [listConnected, setListConnected] = useState(true);

  const invalidateConvos = useThrottledInvalidate(qc, ["conversations"], 1000);

  useEffect(() => {
    const ch = supabase.channel(`inbox-conversations-list-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, invalidateConvos)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, invalidateConvos)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setListConnected(true);
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setListConnected(false);
      });
    const onFocus = () => invalidateConvos();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      supabase.removeChannel(ch);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, [invalidateConvos]);

  useEffect(() => {
    if (!activeId && data.conversations[0]) setActiveId(data.conversations[0].id);
  }, [data.conversations, activeId]);

  return (
    <div className="grid h-full min-h-0 overflow-hidden md:grid-cols-[340px_1fr]">
      <ConversationList convos={data.conversations} activeId={activeId} onSelect={setActiveId} connected={listConnected} />
      <div className="hidden h-full min-h-0 overflow-hidden md:block">
        {activeId ? <ChatPane key={activeId} conversationId={activeId} /> : <EmptyChat />}
      </div>
      <div className="h-full min-h-0 overflow-hidden md:hidden">
        {activeId && <ChatPane key={activeId} conversationId={activeId} onBack={() => setActiveId(null)} />}
      </div>
    </div>
  );
}

type FilterKey = "all" | "unread" | "hot" | "warm" | "vip" | "ai" | "human" | "urgent" | "followup" | "booked" | "closed" | "pricing" | "demo";

function ConversationList({ convos, activeId, onSelect, connected }: { convos: any[]; activeId: string | null; onSelect: (id: string) => void; connected: boolean }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<FilterKey>(() => {
    if (typeof window === "undefined") return "all";
    return (localStorage.getItem("inbox-filter") as FilterKey) || "all";
  });
  useEffect(() => { try { localStorage.setItem("inbox-filter", filter); } catch {} }, [filter]);

  const counts = useMemo(() => ({
    all: convos.length,
    unread: convos.filter((c) => (c.unread_count ?? 0) > 0).length,
    hot: convos.filter((c) => c.qualification === "hot" || (c.lead_score ?? 0) >= 70).length,
    warm: convos.filter((c) => c.qualification === "warm").length,
    vip: convos.filter((c) => c.lead_priority === "vip").length,
    ai: convos.filter((c) => c.mode === "ai").length,
    human: convos.filter((c) => c.mode === "human").length,
    urgent: convos.filter((c) => c.urgency === "high").length,
    followup: convos.filter((c) => c.followup_stage && !["none", "stopped", "completed"].includes(c.followup_stage)).length,
    booked: convos.filter((c) => c.lead_stage === "won").length,
    closed: convos.filter((c) => c.lead_stage === "lost").length,
    pricing: convos.filter((c) => c.buying_intent === "pricing").length,
    demo: convos.filter((c) => c.buying_intent === "demo").length,
  }), [convos]);

  const filtered = convos.filter((c) => {
    const name = c.contact_name || c.contact_phone || "";
    const matchesSearch = name.toLowerCase().includes(q.toLowerCase()) || (c.last_message_preview ?? "").toLowerCase().includes(q.toLowerCase());
    if (!matchesSearch) return false;
    if (filter === "unread") return (c.unread_count ?? 0) > 0;
    if (filter === "hot") return c.qualification === "hot" || (c.lead_score ?? 0) >= 70;
    if (filter === "warm") return c.qualification === "warm";
    if (filter === "vip") return c.lead_priority === "vip";
    if (filter === "ai") return c.mode === "ai";
    if (filter === "human") return c.mode === "human";
    if (filter === "urgent") return c.urgency === "high";
    if (filter === "followup") return c.followup_stage && !["none", "stopped", "completed"].includes(c.followup_stage);
    if (filter === "booked") return c.lead_stage === "won";
    if (filter === "closed") return c.lead_stage === "lost";
    if (filter === "pricing") return c.buying_intent === "pricing";
    if (filter === "demo") return c.buying_intent === "demo";
    return true;
  });

  const chips: { key: FilterKey; label: string; tone?: string }[] = [
    { key: "all", label: "All" },
    { key: "unread", label: "Unread" },
    { key: "hot", label: "Hot", tone: "bg-red-500/10 text-red-600 border-red-500/30" },
    { key: "warm", label: "Warm", tone: "bg-orange-400/10 text-orange-600 border-orange-400/30" },
    { key: "vip", label: "VIP", tone: "bg-violet-500/10 text-violet-600 border-violet-500/30" },
    { key: "urgent", label: "Urgent", tone: "bg-amber-500/10 text-amber-700 border-amber-500/30" },
    { key: "pricing", label: "Pricing", tone: "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" },
    { key: "demo", label: "Demo", tone: "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" },
    { key: "followup", label: "Follow-up" },
    { key: "booked", label: "Won" },
    { key: "closed", label: "Lost" },
    { key: "ai", label: "Agent" },
    { key: "human", label: "Human" },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden border-r border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border p-3">
        <Input placeholder="Search conversations" value={q} onChange={(e) => setQ(e.target.value)} className="h-9" />
        <RealtimeStatus connected={connected} />
        <SavedViewsMenu
          scope="inbox"
          currentFilters={{ filter, q }}
          onApply={(f) => { if (f.filter) setFilter(f.filter as FilterKey); if (typeof f.q === "string") setQ(f.q); }}
        />
        <NewConversationDialog />
      </div>
      <div className="scrollbar-thin flex gap-1.5 overflow-x-auto border-b border-border/60 px-3 py-2">
        {chips.map((ch) => {
          const active = filter === ch.key;
          const count = counts[ch.key];
          return (
            <button
              key={ch.key}
              onClick={() => setFilter(ch.key)}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : ch.tone ?? "border-border bg-background text-muted-foreground hover:bg-accent",
              )}
            >
              {ch.label}{count > 0 && <span className="ml-1 opacity-70">{count}</span>}
            </button>
          );
        })}
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {filtered.length === 0 && (
          <div className="p-6 text-center text-sm text-muted-foreground">
            {convos.length === 0 ? <>No conversations yet. Click <strong>+</strong> to simulate one.</> : "No matches for this filter."}
          </div>
        )}
        {filtered.map((c) => {
          const active = c.id === activeId;
          const isHot = c.qualification === "hot" || (c.lead_score ?? 0) >= 70;
          return (
            <button key={c.id} onClick={() => onSelect(c.id)}
              className={cn("relative flex w-full items-start gap-3 border-b border-border/50 px-4 py-3 text-left transition hover:bg-accent/40", active && "bg-accent/60")}>
              {isHot && <span className="absolute left-0 top-0 h-full w-0.5 bg-red-500" />}
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold uppercase text-primary">
                {initials(c.contact_name, c.contact_phone)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <ChannelIcon channel={c.channel} className="shrink-0 opacity-70" />
                    <div className="truncate text-sm font-medium">{c.contact_name || c.contact_phone}</div>
                  </div>
                  <div className="shrink-0 text-[10px] text-muted-foreground">{c.last_message_at ? formatRelativeTime(c.last_message_at) : ""}</div>
                </div>
                <div className="flex items-center gap-2">
                  <p className="truncate text-xs text-muted-foreground">{c.last_message_preview ?? "No messages yet"}</p>
                  {c.unread_count > 0 && <span className="shrink-0 rounded-full bg-primary px-1.5 text-[10px] font-medium text-primary-foreground">{c.unread_count}</span>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <Badge variant={c.mode === "ai" ? "default" : "secondary"} className={cn("h-4 text-[10px]", c.mode === "ai" && "gradient-brand border-0 text-white")}>
                    {c.mode === "ai" ? <><Bot className="mr-1 h-2.5 w-2.5" />Agent</> : <><User className="mr-1 h-2.5 w-2.5" />Human</>}
                  </Badge>
                  {c.qualification && c.qualification !== "new" && (
                    <Badge variant="outline" className={cn(
                      "h-4 border-0 text-[10px] capitalize text-white",
                      c.qualification === "hot" && "bg-red-500",
                      c.qualification === "qualified" && "bg-amber-500",
                      c.qualification === "warm" && "bg-orange-400",
                      c.qualification === "not_interested" && "bg-zinc-400",
                    )}>{c.qualification}</Badge>
                  )}
                  {c.urgency === "high" && (
                    <Badge variant="outline" className="h-4 gap-0.5 border-amber-500 text-[10px] text-amber-600">
                      <Zap className="h-2.5 w-2.5" />urgent
                    </Badge>
                  )}
                  {typeof c.lead_score === "number" && c.lead_score > 0 && (
                    <Badge variant="outline" className="h-4 text-[10px]">★ {c.lead_score}</Badge>
                  )}
                  {c.buying_intent && ["pricing", "demo"].includes(c.buying_intent) && (
                    <Badge variant="outline" className="h-4 gap-0.5 border-emerald-500 text-[10px] text-emerald-600">
                      <TrendingUp className="h-2.5 w-2.5" />{c.buying_intent}
                    </Badge>
                  )}
                  {c.followup_stage && c.followup_stage !== "none" && c.followup_stage !== "stopped" && (
                    <Badge variant="outline" className="h-4 border-amber-400 text-[10px] text-amber-600">⏱ {c.followup_stage}</Badge>
                  )}
                  {c.lead_priority === "vip" && (
                    <Badge variant="outline" className="h-4 border-violet-500 text-[10px] text-violet-600">★ VIP</Badge>
                  )}
                  {c.lead_source && (
                    <Badge variant="secondary" className="h-4 text-[10px] capitalize">{c.lead_source}</Badge>
                  )}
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
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">Pick a thread from the list or simulate an inbound message to see the Agent agent respond.</p>
    </div>
  );
}

const messagesOpts = (id: string) => queryOptions({ queryKey: ["messages", id], queryFn: () => listMessages({ data: { conversation_id: id } }) });

type OptimisticMsg = {
  id: string; conversation_id: string; direction: "outbound"; sender: "human"; type: "text";
  content: string; status: "sending" | "failed"; created_at: string; media_url: null; transcription: null;
  _optimistic: true; _tempKey: string;
};

function ChatPane({ conversationId, onBack }: { conversationId: string; onBack?: () => void }) {
  const { data } = useSuspenseQuery(messagesOpts(conversationId));
  const qc = useQueryClient();
  const send = useServerFn(sendOutboundMessage);
  const toggle = useServerFn(setConversationMode);
  const markRead = useServerFn(markConversationRead);
  const regen = useServerFn(regenerateAIReply);
  const suggest = useServerFn(suggestFollowup);
  const sendVoice = useServerFn(sendVoiceMessage);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [optimistic, setOptimistic] = useState<OptimisticMsg[]>([]);
  const [connected, setConnected] = useState(true);
  const [aiTyping, setAiTyping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);


  // Mark conversation read on open
  useEffect(() => { markRead({ data: { conversation_id: conversationId } }).catch(() => {}); }, [conversationId, markRead]);

  // Per-conversation realtime: incremental cache updates (no full refetch)
  useEffect(() => {
    let cancelled = false;

    const applyInsert = (row: any) => {
      qc.setQueryData(["messages", conversationId], (prev: any) => {
        if (!prev) return prev;
        const existing: any[] = prev.messages ?? [];
        if (existing.some((m) => m.id === row.id)) return prev;
        // dedupe optimistic placeholders (same content + human + within 30s)
        setOptimistic((opts) => opts.filter((o) => !(o.content === row.content && row.sender === "human")));
        const merged = [...existing, row].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        return { ...prev, messages: merged };
      });
      if (row.sender === "ai") setAiTyping(false);
    };

    const applyUpdate = (row: any) => {
      qc.setQueryData(["messages", conversationId], (prev: any) => {
        if (!prev) return prev;
        const messages = (prev.messages ?? []).map((m: any) => m.id === row.id ? { ...m, ...row } : m);
        return { ...prev, messages };
      });
    };

    const applyConvo = (row: any) => {
      // Agent typing indicator from server-side lock/debounce
      const now = Date.now();
      const lock = row.ai_lock_until ? new Date(row.ai_lock_until).getTime() : 0;
      const deb = row.ai_debounce_until ? new Date(row.ai_debounce_until).getTime() : 0;
      setAiTyping(row.mode === "ai" && (lock > now || deb > now));
    };

    const channel = supabase.channel(`conv-${conversationId}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` }, (p) => applyInsert(p.new))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` }, (p) => applyUpdate(p.new))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversations", filter: `id=eq.${conversationId}` }, (p) => applyConvo(p.new))
      .subscribe((status) => {
        if (cancelled) return;
        if (status === "SUBSCRIBED") {
          setConnected(true);
          // Recovery: refetch on (re)connect to catch anything missed
          qc.invalidateQueries({ queryKey: ["messages", conversationId] });
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setConnected(false);
        }
      });

    // Recovery on tab focus / network back online
    const onFocus = () => qc.invalidateQueries({ queryKey: ["messages", conversationId] });
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, [conversationId, qc]);

  // Merged ordered messages (real + optimistic, deduped, sorted)
  const merged = useMemo(() => {
    const seen = new Set<string>();
    const all = [...data.messages, ...optimistic].filter((m: any) => {
      const k = m.id;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return all.sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }, [data.messages, optimistic]);

  // Auto-scroll to bottom on new messages / typing
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [merged.length, aiTyping]);

  // Clear optimistic typing fallback if Agent doesn't reply after 25s
  useEffect(() => {
    if (!aiTyping) return;
    const t = setTimeout(() => setAiTyping(false), 25000);
    return () => clearTimeout(t);
  }, [aiTyping]);

  const conv = data.conversation;

  const handleSend = useCallback(async () => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    const tempKey = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg: OptimisticMsg = {
      id: tempKey, conversation_id: conversationId, direction: "outbound", sender: "human",
      type: "text", content: trimmed, status: "sending", created_at: new Date().toISOString(),
      media_url: null, transcription: null, _optimistic: true, _tempKey: tempKey,
    };
    setOptimistic((o) => [...o, optimisticMsg]);
    setText("");
    setSending(true);
    try {
      await send({ data: { conversation_id: conversationId, content: trimmed } });
      // realtime INSERT will arrive and the matcher above will drop the optimistic row
      // safety: drop after 4s even if realtime is slow
      setTimeout(() => setOptimistic((o) => o.filter((m) => m._tempKey !== tempKey)), 4000);
    } catch (e) {
      setOptimistic((o) => o.map((m) => m._tempKey === tempKey ? { ...m, status: "failed" } : m));
      toast.error(e instanceof Error ? e.message : "Send failed");
    } finally {
      setSending(false);
    }
  }, [text, sending, conversationId, send]);

  const onToggleMode = async (ai: boolean) => {
    await toggle({ data: { conversation_id: conversationId, mode: ai ? "ai" : "human" } });
    qc.invalidateQueries({ queryKey: ["conversations"] });
  };

  const onRegen = async () => {
    setAiTyping(true);
    toast.promise(regen({ data: { conversation_id: conversationId } }),
      { loading: "Agent is thinking...", success: "Agent replied", error: (e) => e?.message ?? "Failed" });
  };

  const summarize = useServerFn(summarizeConversation);
  const [summarizing, setSummarizing] = useState(false);
  const [showSummary, setShowSummary] = useState(true);
  const onSummarize = async () => {
    setSummarizing(true);
    try {
      await summarize({ data: { conversation_id: conversationId } });
      qc.invalidateQueries({ queryKey: ["messages", conversationId] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      toast.success("Conversation analyzed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setSummarizing(false);
    }
  };

  if (!conv) return <EmptyChat />;

  return (
    <div className="flex h-full min-h-0 max-h-full flex-col overflow-hidden bg-secondary/20">
      <header className="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="flex min-w-0 items-center gap-3">
          {onBack && <button onClick={onBack} className="text-sm text-muted-foreground">←</button>}
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold uppercase text-primary">
            {initials(conv.contact_name, conv.contact_phone)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 truncate text-sm font-semibold">
              {conv.contact_name || conv.contact_phone}
              {conv.qualification === "hot" && <Flame className="h-3.5 w-3.5 text-red-500" />}
              <ChannelBadge channel={(conv as any).channel} />
            </div>
            <div className="flex items-center gap-1 truncate text-xs text-muted-foreground"><Phone className="h-3 w-3" /> {conv.contact_phone}</div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {(conv as any).contact_id && (
            <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => setTimelineOpen(true)}>
              <History className="h-3.5 w-3.5" />Timeline
            </Button>
          )}
          {!connected && (
            <span title="Reconnecting realtime…" className="hidden items-center gap-1 rounded-md bg-destructive/10 px-2 py-1 text-[11px] text-destructive sm:flex">
              <WifiOff className="h-3 w-3" /> offline
            </span>
          )}
          <ModeBadge mode={conv.mode} aiTyping={aiTyping} />
          {conv.mode === "ai" ? (
            <Button size="sm" variant="outline" onClick={() => onToggleMode(false)} className="gap-1.5">
              <HandMetal className="h-3.5 w-3.5" />Take over
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => onToggleMode(true)} className="gap-1.5">
              <Bot className="h-3.5 w-3.5" />Resume Agent
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onRegen} className="hidden md:inline-flex"><RefreshCw className="mr-1.5 h-3.5 w-3.5" />Regenerate</Button>
        </div>
      </header>

      <ConversationInsights conv={conv} show={showSummary} onToggle={() => setShowSummary((s) => !s)} onSummarize={onSummarize} summarizing={summarizing} />


      <div ref={scrollRef} className="scrollbar-thin flex-1 min-h-0 space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain scroll-smooth px-3 pt-5 pb-24 pr-4 sm:px-6 sm:pr-8">
        {merged.length === 0 && !aiTyping && (
          <div className="grid h-full place-items-center text-center text-sm text-muted-foreground">No messages yet</div>
        )}
        {merged.map((m: any) => {
          const outgoing = m.direction === "outbound";
          return (
            <div key={m.id} className={cn("flex w-full flex-col gap-1", outgoing ? "items-end" : "items-start")}>
              <div
                style={{ overflowWrap: "break-word", wordBreak: "break-word" }}
                className={cn(
                  "inline-block max-w-[60%] break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-soft",
                  outgoing
                    ? (m.sender === "ai" ? "gradient-brand rounded-br-sm text-white" : "rounded-br-sm bg-primary text-primary-foreground")
                    : "rounded-bl-sm bg-card",
                  m.status === "sending" && "opacity-70",
                  m.status === "failed" && "ring-1 ring-destructive",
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
                <span>{m.sender === "ai" ? "Agent" : m.sender === "human" ? "You" : conv.contact_name || "Contact"}</span>
                <span>· {formatRelativeTime(m.created_at)}</span>
                {outgoing && <DeliveryIcon status={m.status} />}
                {m.status === "failed" && <span className="text-destructive">· failed</span>}
              </div>
            </div>
          );
        })}
        {aiTyping && <TypingBubble />}
      </div>

      <div className="sticky bottom-0 z-10 w-full shrink-0 border-t border-border bg-card/95 p-3 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="flex w-full items-end gap-2">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message..." rows={2}
            className="min-w-0 flex-1 resize-none"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); } }} />
          <div className="flex shrink-0 flex-col gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={suggesting}
              onClick={async () => {
                setSuggesting(true);
                try {
                  const r = await suggest({ data: { conversation_id: conversationId } });
                  if (r?.suggestion) setText(r.suggestion);
                  else toast.error("No suggestion returned");
                } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
                finally { setSuggesting(false); }
              }}
              title="AI suggest reply"
            >
              <Sparkles className={cn("h-4 w-4", suggesting && "animate-pulse")} />
            </Button>
            <VoiceRecorderButton
              onAudio={async ({ base64, mime, duration_sec }) => {
                const r = await sendVoice({ data: { conversation_id: conversationId, audio_base64: base64, mime, duration_sec } });
                if (r?.transcript) toast.success(`Voice sent: ${r.transcript.slice(0, 60)}`);
                qc.invalidateQueries({ queryKey: ["messages", conversationId] });
              }}
            />
            <Button onClick={handleSend} disabled={sending || !text.trim()} className="gradient-brand border-0 text-white" size="sm"><Send className="h-4 w-4" /></Button>
          </div>
        </div>

        <div className="mt-1 text-[11px] text-muted-foreground">Press Enter to send · ✨ AI suggest · Toggle Agent off to type as yourself</div>
      </div>

      {(conv as any).contact_id && (
        <ContactTimelineSheet contactId={(conv as any).contact_id} open={timelineOpen} onOpenChange={setTimelineOpen} />
      )}
    </div>
  );
}

function ModeBadge({ mode, aiTyping }: { mode: string; aiTyping: boolean }) {
  if (mode === "human") {
    return <Badge variant="secondary" className="h-6 gap-1 border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"><User className="h-3 w-3" />Human Active</Badge>;
  }
  if (aiTyping) {
    return <Badge variant="secondary" className="h-6 gap-1 border-primary/30 bg-primary/10 text-primary"><RefreshCw className="h-3 w-3 animate-spin" />Agent Retrying</Badge>;
  }
  return <Badge className="h-6 gap-1 gradient-brand border-0 text-white"><Bot className="h-3 w-3" />Agent Active</Badge>;
}

function DeliveryIcon({ status }: { status?: string }) {
  if (status === "sending") return <Clock className="h-2.5 w-2.5" />;
  if (status === "failed") return <AlertCircle className="h-2.5 w-2.5 text-destructive" />;
  if (status === "delivered" || status === "read") return <CheckCheck className="h-2.5 w-2.5" />;
  return <Check className="h-2.5 w-2.5" />;
}

function TypingBubble() {
  return (
    <div className="flex w-full flex-col items-end gap-1">
      <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-br-sm gradient-brand px-4 py-2.5 text-white shadow-soft">
        <Bot className="h-3 w-3" />
        <span className="text-xs">Agent is typing</span>
        <span className="flex gap-0.5">
          <span className="h-1 w-1 animate-bounce rounded-full bg-white [animation-delay:-0.2s]" />
          <span className="h-1 w-1 animate-bounce rounded-full bg-white [animation-delay:-0.1s]" />
          <span className="h-1 w-1 animate-bounce rounded-full bg-white" />
        </span>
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
      toast.success("Inbound message simulated — Agent is replying");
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

function ConversationInsights({ conv, show, onToggle, onSummarize, summarizing }: {
  conv: any; show: boolean; onToggle: () => void; onSummarize: () => void; summarizing: boolean;
}) {
  const hasSummary = !!conv.ai_summary;
  const tags: string[] = Array.isArray(conv.tags) ? conv.tags : [];
  return (
    <div className="shrink-0 border-b border-border bg-card/60">
      <button onClick={onToggle} className="flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <span className="font-semibold">Conversation Intelligence</span>
          {conv.urgency === "high" && (
            <Badge variant="outline" className="h-4 gap-0.5 border-amber-500 text-[10px] text-amber-600">
              <Zap className="h-2.5 w-2.5" />urgent
            </Badge>
          )}
          {conv.qualification === "hot" && (
            <Badge className="h-4 border-0 bg-red-500 text-[10px] text-white">hot</Badge>
          )}
          {conv.qualification === "warm" && (
            <Badge className="h-4 border-0 bg-orange-400 text-[10px] text-white">warm</Badge>
          )}
          {conv.qualification === "qualified" && (
            <Badge className="h-4 border-0 bg-amber-500 text-[10px] text-white">qualified</Badge>
          )}
          {typeof conv.lead_score === "number" && conv.lead_score > 0 && (
            <Badge variant="outline" className="h-4 text-[10px]">★ {conv.lead_score}</Badge>
          )}
          {conv.buying_intent && (
            <Badge variant="outline" className="h-4 text-[10px] capitalize">intent: {conv.buying_intent}</Badge>
          )}
          {conv.service_interest && (
            <Badge variant="secondary" className="h-4 text-[10px]">{conv.service_interest}</Badge>
          )}
          {conv.lead_source && (
            <Badge variant="secondary" className="h-4 text-[10px] capitalize">src: {conv.lead_source}</Badge>
          )}
          {conv.language && (
            <Badge variant="outline" className="h-4 text-[10px] uppercase" title={`Detected language (confidence ${Math.round((Number(conv.language_confidence) || 0) * 100)}%)`}>
              🌐 {conv.language}
            </Badge>
          )}
        </div>
        {show ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
      </button>
      {show && (
        <div className="px-4 pb-3 text-xs text-muted-foreground">
          {hasSummary ? (
            <p className="leading-relaxed text-foreground/80">{conv.ai_summary}</p>
          ) : (
            <p className="italic">No AI summary yet. Click <span className="font-semibold">Analyze</span> to generate one from the latest messages.</p>
          )}
          <LanguageDebugPanel conv={conv} />
          {tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {tags.slice(0, 8).map((t) => (
                <Badge key={t} variant="outline" className="h-4 text-[10px]">#{t}</Badge>
              ))}
            </div>
          )}
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[10px]">
              {conv.ai_analyzed_at ? `Analyzed ${formatRelativeTime(conv.ai_analyzed_at)}` : "Never analyzed"}
            </span>
            <Button size="sm" variant="outline" onClick={onSummarize} disabled={summarizing} className="h-7 gap-1.5">
              {summarizing ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
              {hasSummary ? "Re-analyze" : "Analyze"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// Admin/developer-only language diagnostics — never shown to customers or non-admin staff.
function LanguageDebugPanel({ conv }: { conv: any }) {
  const { isAdmin } = useRole();
  if (!isAdmin) return null;
  const d = conv.dialect_debug || {};
  const label = (v?: string | null) => (v ? String(v).replace(/_/g, " ") : "—");
  const pct = (n: any) => (n == null ? "—" : `${Math.round(Number(n) * 100)}%`);
  return (
    <div className="mt-2 rounded-md border border-dashed border-border bg-muted/40 p-2 text-[11px]">
      <div className="mb-1 font-semibold text-foreground">Language debug (admin only)</div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
        <span>Language detected:</span><span className="capitalize text-foreground">{label(d.detected ?? conv.dialect)}</span>
        <span>Confidence:</span><span className="text-foreground">{pct(d.confidence ?? conv.dialect_confidence)}</span>
        <span>Detection source:</span><span className="capitalize text-foreground">{label(d.source ?? conv.dialect_source)}</span>
        <span>Previous language:</span><span className="capitalize text-foreground">{label(d.previous)}</span>
        <span>Response language:</span><span className="capitalize text-foreground">{label(d.response_language ?? conv.dialect)}</span>
      </div>
      {d.transcription && <p className="mt-1 break-words"><span className="font-medium">Transcription:</span> {d.transcription}</p>}
      {d.reason && <p className="mt-0.5 break-words opacity-70">Reason: {d.reason}{d.needs_clarification ? " (asked to clarify)" : ""}</p>}
    </div>
  );
}
