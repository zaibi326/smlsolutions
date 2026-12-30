// Knowledge Base: upload, parse, chunk, embed, search.
// Runs in TanStack server functions (Cloudflare Worker runtime).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { extractText, getDocumentProxy } from "unpdf";

async function getSupabaseAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

const EMBED_MODEL = "openai/text-embedding-3-small";
const EMBED_DIMS = 1536;
const CHUNK_SIZE = 1200;       // chars
const CHUNK_OVERLAP = 200;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

// ---------- helpers ----------
export async function embedTexts(inputs: string[]): Promise<number[][]> {
  const key = process.env.LOVABLE_API_KEY;
  if (!key) throw new Error("LOVABLE_API_KEY not configured");
  const res = await fetch("https://ai.gateway.lovable.dev/v1/embeddings", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: EMBED_MODEL, input: inputs, dimensions: EMBED_DIMS }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Embedding failed [${res.status}]: ${body.slice(0, 240)}`);
  }
  const json = await res.json() as { data: { embedding: number[]; index: number }[] };
  return json.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

function chunkText(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  const clean = text.replace(/\u0000/g, "").replace(/\s+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length <= size) return clean ? [clean] : [];
  const chunks: string[] = [];
  let i = 0;
  while (i < clean.length) {
    const end = Math.min(i + size, clean.length);
    let slice = clean.slice(i, end);
    // try to break on paragraph/sentence boundary
    if (end < clean.length) {
      const cut = Math.max(slice.lastIndexOf("\n\n"), slice.lastIndexOf(". "), slice.lastIndexOf("\n"));
      if (cut > size * 0.6) slice = slice.slice(0, cut + 1);
    }
    chunks.push(slice.trim());
    // The rest of the text is in this chunk. Without this the loop crept forward
    // one character at a time and stored ~180 near-identical chunks per file.
    if (i + slice.length >= clean.length) break;
    i += Math.max(slice.length - overlap, 1);
  }
  return chunks.filter((c) => c.length > 20);
}

async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(bytes);
  const { text } = await extractText(pdf, { mergePages: true });
  return Array.isArray(text) ? text.join("\n\n") : text;
}

// ---------- server functions ----------
export const listKbDocuments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("kb_documents").select("*")
      .eq("owner_id", context.userId)
      .order("created_at", { ascending: false });
    return { documents: data ?? [] };
  });

export const uploadKbDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    name: z.string().min(1).max(255),
    mime_type: z.string().min(1).max(120),
    // base64-encoded file body (no data: prefix)
    base64: z.string().min(1).max(25_000_000),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const ownerId = context.userId;
    const supabaseAdmin = await getSupabaseAdmin();
    const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    if (bytes.byteLength > MAX_FILE_BYTES) throw new Error("File too large (15 MB max)");

    // create doc row
    const { data: doc, error: docErr } = await supabaseAdmin.from("kb_documents").insert({
      owner_id: ownerId, name: data.name, mime_type: data.mime_type,
      size_bytes: bytes.byteLength, status: "processing",
    }).select("*").single();
    if (docErr || !doc) throw new Error(docErr?.message ?? "Could not create document row");

    const storagePath = `${ownerId}/${doc.id}-${data.name.replace(/[^\w.\-]/g, "_").slice(0, 120)}`;

    try {
      // upload to storage
      const up = await supabaseAdmin.storage.from("kb-files").upload(storagePath, bytes, {
        contentType: data.mime_type, upsert: false,
      });
      if (up.error) throw new Error(up.error.message);
      await supabaseAdmin.from("kb_documents").update({ storage_path: storagePath }).eq("id", doc.id);

      // extract text
      let text = "";
      if (data.mime_type === "application/pdf" || data.name.toLowerCase().endsWith(".pdf")) {
        text = await extractPdfText(bytes);
      } else if (
        data.mime_type.startsWith("text/") ||
        /\.(txt|md|markdown|csv)$/i.test(data.name)
      ) {
        text = new TextDecoder().decode(bytes);
      } else {
        throw new Error("Unsupported file type. Use PDF, TXT, MD, or CSV.");
      }
      if (!text || text.trim().length < 20) throw new Error("No readable text found in file");

      // chunk
      const chunks = chunkText(text);
      if (chunks.length === 0) throw new Error("Could not chunk document text");

      // embed in batches of 64
      const rows: { document_id: string; owner_id: string; chunk_index: number; content: string; embedding: number[] }[] = [];
      const BATCH = 64;
      for (let i = 0; i < chunks.length; i += BATCH) {
        const slice = chunks.slice(i, i + BATCH);
        const vectors = await embedTexts(slice);
        slice.forEach((c, j) => rows.push({
          document_id: doc.id, owner_id: ownerId,
          chunk_index: i + j, content: c, embedding: vectors[j],
        }));
      }

      // insert chunks (pgvector accepts JS arrays)
      const { error: chunkErr } = await supabaseAdmin.from("kb_chunks").insert(rows as any);
      if (chunkErr) throw new Error(chunkErr.message);

      await supabaseAdmin.from("kb_documents").update({
        status: "ready", chunk_count: rows.length, error: null,
      }).eq("id", doc.id);

      return { id: doc.id, chunks: rows.length };
    } catch (e) {
      const msg = (e as Error).message;
      await supabaseAdmin.from("kb_documents").update({ status: "failed", error: msg }).eq("id", doc.id);
      throw new Error(msg);
    }
  });

export const deleteKbDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = await getSupabaseAdmin();
    const { data: doc } = await supabaseAdmin.from("kb_documents")
      .select("storage_path, owner_id").eq("id", data.id).maybeSingle();
    if (!doc || doc.owner_id !== context.userId) throw new Error("Not found");
    if (doc.storage_path) {
      await supabaseAdmin.storage.from("kb-files").remove([doc.storage_path]);
    }
    const { error } = await supabaseAdmin.from("kb_documents").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Add a manual text snippet (no file upload) — chunks + embeds it directly
export const createKbSnippet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    name: z.string().min(1).max(200),
    content: z.string().min(10).max(50_000),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const ownerId = context.userId;
    const supabaseAdmin = await getSupabaseAdmin();
    const { data: doc, error: docErr } = await supabaseAdmin.from("kb_documents").insert({
      owner_id: ownerId, name: data.name, mime_type: "text/plain",
      size_bytes: data.content.length, status: "processing",
    }).select("*").single();
    if (docErr || !doc) throw new Error(docErr?.message ?? "Could not create snippet");
    try {
      const chunks = chunkText(data.content);
      if (chunks.length === 0) throw new Error("Snippet too short to index");
      const rows: any[] = [];
      const BATCH = 64;
      for (let i = 0; i < chunks.length; i += BATCH) {
        const slice = chunks.slice(i, i + BATCH);
        const vectors = await embedTexts(slice);
        slice.forEach((c, j) => rows.push({
          document_id: doc.id, owner_id: ownerId,
          chunk_index: i + j, content: c, embedding: vectors[j],
        }));
      }
      const { error: chunkErr } = await supabaseAdmin.from("kb_chunks").insert(rows);
      if (chunkErr) throw new Error(chunkErr.message);
      await supabaseAdmin.from("kb_documents").update({
        status: "ready", chunk_count: rows.length, error: null,
      }).eq("id", doc.id);
      return { id: doc.id, chunks: rows.length };
    } catch (e) {
      const msg = (e as Error).message;
      await supabaseAdmin.from("kb_documents").update({ status: "failed", error: msg }).eq("id", doc.id);
      throw new Error(msg);
    }
  });

// Playground: search KB chunks for a query and return matches with similarity
export const searchKbPlayground = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    query: z.string().min(1).max(2000),
    k: z.number().int().min(1).max(15).default(5),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const hits = await searchKb(context.userId, data.query, data.k);
    return { hits };
  });

// Used by the WhatsApp pipeline to fetch top-k relevant chunks for a query.
export async function searchKb(ownerId: string, query: string, k = 5): Promise<{ content: string; similarity: number }[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const supabaseAdmin = await getSupabaseAdmin();
  const { count } = await supabaseAdmin.from("kb_chunks")
    .select("id", { count: "exact", head: true }).eq("owner_id", ownerId);
  if (!count) return [];
  try {
    const [vec] = await embedTexts([trimmed.slice(0, 4000)]);
    const { data, error } = await supabaseAdmin.rpc("match_kb_chunks", {
      _owner_id: ownerId, _query_embedding: vec as any, _match_count: k,
    });
    if (error) return [];
    return (data ?? []).filter((r: any) => r.similarity > 0.25).map((r: any) => ({
      content: r.content, similarity: r.similarity,
    }));
  } catch {
    return [];
  }
}

