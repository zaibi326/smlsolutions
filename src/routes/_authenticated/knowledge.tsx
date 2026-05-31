import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { listKbDocuments, uploadKbDocument, deleteKbDocument } from "@/lib/kb.functions";
import { Button } from "@/components/ui/button";
import { BookOpen, Upload, Trash2, FileText, CheckCircle2, Loader2, AlertCircle } from "lucide-react";
import { toast } from "sonner";

const opts = queryOptions({
  queryKey: ["kb-docs"],
  queryFn: () => listKbDocuments(),
  refetchInterval: 4000, // poll while processing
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
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const onFile = async (file: File) => {
    if (file.size > 15 * 1024 * 1024) {
      toast.error("File too large (15 MB max)");
      return;
    }
    setUploading(true);
    try {
      const buf = await file.arrayBuffer();
      // base64-encode (chunked to avoid stack overflow)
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
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <header>
        <div className="flex items-center gap-2 text-xs uppercase text-muted-foreground">
          <BookOpen className="h-3.5 w-3.5" /> Agent Training
        </div>
        <h1 className="font-display text-2xl font-semibold">Knowledge Base</h1>
        <p className="text-sm text-muted-foreground">
          Upload PDFs, TXT, MD, or CSV. Agent will semantically search these to answer customer questions.
        </p>
      </header>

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

      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-3 text-xs font-semibold uppercase text-muted-foreground">
          Indexed documents ({data.documents.length})
        </div>
        {data.documents.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            No documents yet. Upload your first file above.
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
