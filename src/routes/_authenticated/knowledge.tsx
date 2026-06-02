import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { listKbDocuments, uploadKbDocument, deleteKbDocument, createKbSnippet, searchKbPlayground } from "@/lib/kb.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { BookOpen, Upload, Trash2, FileText, CheckCircle2, Loader2, AlertCircle, Sparkles, Search, Plus, ChevronDown, ChevronUp, Maximize2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

const opts = queryOptions({
  queryKey: ["kb-docs"],
  queryFn: () => listKbDocuments(),
  refetchInterval: 4000,
});

export const Route = createFileRoute("/_authenticated/knowledge")({
  head: () => ({ meta: [{ title: "Knowledge Base — Inboxly" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(opts),
  component: KnowledgePage,
});

function KnowledgePage() {
  const { data } = useSuspenseQuery(opts);
  const qc = useQueryClient();
  const upload = useServerFn(uploadKbDocument);
  const del = useServerFn(deleteKbDocument);
  const addSnippet = useServerFn(createKbSnippet);
  const search = useServerFn(searchKbPlayground);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  // snippet form
  const [snipName, setSnipName] = useState("");
  const [snipContent, setSnipContent] = useState("");
  const [savingSnip, setSavingSnip] = useState(false);

  // playground
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ content: string; similarity: number }[] | null>(null);
  const [searching, setSearching] = useState(false);

  const onFile = async (file: File) => {
    if (file.size > 15 * 1024 * 1024) return toast.error("File too large (15 MB max)");
    setUploading(true);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      const CHUNK = 0x8000;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)) as any);
      }
      const base64 = btoa(binary);
      toast.message("Uploading & indexing…", { description: file.name });
      const res = await upload({ data: { name: file.name, mime_type: file.type || "application/octet-stream", base64 } });
      toast.success(`Indexed ${res.chunks} chunks from ${file.name}`);
      qc.invalidateQueries({ queryKey: ["kb-docs"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const onDelete = async (id: string, name: string) => {
    if (!confirm(`Delete "${name}"?`)) return;
    try {
      await del({ data: { id } });
      toast.success("Deleted");
      qc.invalidateQueries({ queryKey: ["kb-docs"] });
    } catch (e) { toast.error((e as Error).message); }
  };

  const onSaveSnippet = async () => {
    if (!snipName.trim() || snipContent.trim().length < 10) {
      return toast.error("Name + at least 10 characters required");
    }
    setSavingSnip(true);
    try {
      const res = await addSnippet({ data: { name: snipName.trim(), content: snipContent } });
      toast.success(`Indexed ${res.chunks} chunks`);
      setSnipName(""); setSnipContent("");
      qc.invalidateQueries({ queryKey: ["kb-docs"] });
    } catch (e) { toast.error((e as Error).message); }
    finally { setSavingSnip(false); }
  };

  const onSearch = async () => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await search({ data: { query: query.trim(), k: 8 } });
      setHits(res.hits);
      if (res.hits.length === 0) toast.message("No matches", { description: "Try a different query or add more KB content." });
    } catch (e) { toast.error((e as Error).message); }
    finally { setSearching(false); }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <header>
        <div className="flex items-center gap-2 text-xs uppercase text-muted-foreground">
          <BookOpen className="h-3.5 w-3.5" /> Agent Training
        </div>
        <h1 className="font-display text-2xl font-semibold">Knowledge Base</h1>
        <p className="text-sm text-muted-foreground">
          Upload files or paste snippets. The AI agent semantically searches these on every WhatsApp reply.
        </p>
      </header>

      <Tabs defaultValue="upload" className="w-full">
        <TabsList>
          <TabsTrigger value="upload"><Upload className="mr-2 h-4 w-4" />Upload file</TabsTrigger>
          <TabsTrigger value="snippet"><Plus className="mr-2 h-4 w-4" />Add snippet</TabsTrigger>
          <TabsTrigger value="search"><Search className="mr-2 h-4 w-4" />Test search</TabsTrigger>
        </TabsList>

        <TabsContent value="upload">
          <label
            className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border bg-card p-10 text-center transition ${
              uploading ? "opacity-60" : "cursor-pointer hover:bg-accent/40"
            }`}
          >
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              accept=".pdf,.txt,.md,.markdown,.csv,application/pdf,text/plain,text/markdown,text/csv"
              disabled={uploading}
              onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
            />
            {uploading ? (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                <span className="text-sm">Processing… extracting text, chunking, embedding</span>
              </>
            ) : (
              <>
                <Upload className="h-8 w-8 text-muted-foreground" />
                <span className="text-sm font-medium">Click to upload</span>
                <span className="text-xs text-muted-foreground">PDF, TXT, MD, CSV — up to 15 MB</span>
              </>
            )}
          </label>
        </TabsContent>

        <TabsContent value="snippet">
          <div className="space-y-3 rounded-lg border border-border bg-card p-4">
            <Input
              placeholder="Snippet name (e.g. 'Pricing FAQ', 'Refund policy')"
              value={snipName}
              onChange={(e) => setSnipName(e.target.value)}
              maxLength={200}
            />
            <Textarea
              placeholder="Paste any text the agent should know — FAQs, policies, product details, scripts…"
              value={snipContent}
              onChange={(e) => setSnipContent(e.target.value)}
              rows={8}
              maxLength={50000}
            />
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{snipContent.length} / 50,000 chars</span>
              <Button onClick={onSaveSnippet} disabled={savingSnip}>
                {savingSnip ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                Index snippet
              </Button>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="search">
          <div className="space-y-3 rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">
              Preview what the agent retrieves for a given customer question. Higher similarity = better match.
            </p>
            <div className="flex gap-2">
              <Input
                placeholder="e.g. 'how much does the ERP cost?'"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && onSearch()}
              />
              <Button onClick={onSearch} disabled={searching}>
                {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              </Button>
            </div>
            {hits && hits.length > 0 && (
              <ul className="mt-3 space-y-2">
                {hits.map((h, i) => (
                  <SearchHit key={i} index={i} hit={h} />
                ))}
              </ul>
            )}
            {hits && hits.length === 0 && (
              <p className="text-sm text-muted-foreground">No matches above the similarity threshold.</p>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3 text-xs font-semibold uppercase text-muted-foreground">
          Indexed documents ({data.documents.length})
        </div>
        {data.documents.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            No documents yet. Upload a file or add a snippet above.
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {data.documents.map((d: any) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{d.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {fmtSize(d.size_bytes)} · {d.chunk_count} chunks · {new Date(d.created_at).toLocaleString()}
                    {d.error && <span className="ml-2 text-destructive">— {d.error}</span>}
                  </div>
                </div>
                <StatusBadge status={d.status} />
                <Button size="icon" variant="ghost" onClick={() => onDelete(d.id, d.name)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  if (status === "ready") return <span className="flex items-center gap-1 text-xs text-emerald-500"><CheckCircle2 className="h-3.5 w-3.5" /> ready</span>;
  if (status === "failed") return <span className="flex items-center gap-1 text-xs text-destructive"><AlertCircle className="h-3.5 w-3.5" /> failed</span>;
  return <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> processing</span>;
}

function fmtSize(b?: number) {
  if (!b) return "—";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

function SearchHit({ index, hit }: { index: number; hit: { content: string; similarity: number } }) {
  const [expanded, setExpanded] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const isLong = hit.content.length > 600;
  const firstLine = hit.content.split("\n").find((l) => l.trim().length > 0)?.slice(0, 80) || `Match #${index + 1}`;
  return (
    <li className="rounded border border-border bg-background p-3 text-sm">
      <div className="mb-2 flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-muted-foreground">Match #{index + 1}</div>
          <div className="truncate text-foreground/70">{firstLine}</div>
        </div>
        <span className="shrink-0 rounded bg-primary/10 px-2 py-0.5 font-mono text-primary">
          sim {hit.similarity.toFixed(3)}
        </span>
      </div>
      <div
        className={`w-full overflow-y-auto overscroll-contain rounded border border-border/50 bg-muted/20 p-3 ${
          expanded ? "max-h-[70vh]" : "max-h-[300px]"
        }`}
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        <p className="whitespace-pre-wrap break-words text-foreground/90">{hit.content}</p>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {isLong && (
          <Button size="sm" variant="outline" onClick={() => setExpanded((v) => !v)}>
            {expanded ? (<><ChevronUp className="mr-1 h-3.5 w-3.5" />Collapse</>) : (<><ChevronDown className="mr-1 h-3.5 w-3.5" />Expand</>)}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setShowFull(true)}>
          <Maximize2 className="mr-1 h-3.5 w-3.5" />View full
        </Button>
        <span className="text-xs text-muted-foreground">{hit.content.length} chars</span>
      </div>

      <Dialog open={showFull} onOpenChange={setShowFull}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Match #{index + 1} — full content</DialogTitle>
          </DialogHeader>
          <div
            className="max-h-[70vh] overflow-y-auto overscroll-contain rounded border border-border bg-muted/20 p-4 text-sm"
            style={{ WebkitOverflowScrolling: "touch" }}
          >
            <p className="whitespace-pre-wrap break-words text-foreground/90">{hit.content}</p>
          </div>
          <div className="text-xs text-muted-foreground">
            {hit.content.length} chars · similarity {hit.similarity.toFixed(3)}
          </div>
        </DialogContent>
      </Dialog>
    </li>
  );
}
