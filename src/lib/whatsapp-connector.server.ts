// Lovable WhatsApp Business connector (gateway-backed).
// This is an ADDITIONAL WhatsApp provider — Twilio and manual Meta Cloud setups
// remain untouched and keep working exactly as before.
const GATEWAY_URL = "https://connector-gateway.lovable.dev/whatsapp";

/**
 * Per-tenant connection key wins; the project-level key stays as fallback so the
 * existing connection keeps working untouched.
 */
function creds(tenantKey?: string | null) {
  const lovableKey = process.env.LOVABLE_API_KEY;
  const connKey = tenantKey || process.env.WHATSAPP_API_KEY;
  if (!lovableKey) throw new Error("LOVABLE_API_KEY is not configured");
  if (!connKey) throw new Error("No WhatsApp connection key — add your own connector key in Settings");
  return { lovableKey, connKey };
}

async function gateway(
  path: string,
  init: { method: string; body?: any; connKey?: string | null } = { method: "GET" },
) {
  const { lovableKey, connKey } = creds(init.connKey);
  const r = await fetch(`${GATEWAY_URL}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${lovableKey}`,
      "X-Connection-Api-Key": connKey,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`WhatsApp connector ${r.status}: ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

const MAX_MEDIA_BYTES = 16 * 1024 * 1024;

/** Download inbound media (voice notes etc.) through the gateway, size-bounded. */
export async function downloadConnectorMedia(mediaId: string, connKey?: string | null): Promise<{ bytes: Uint8Array; mime: string }> {
  const meta = await gateway(`/media/${encodeURIComponent(mediaId)}`, { method: "GET", connKey });
  if (!meta?.url) throw new Error("Media URL not returned");
  if (Number(meta.file_size) > MAX_MEDIA_BYTES) throw new Error("Media too large");
  const { lovableKey, connKey: ck } = creds(connKey);
  const r = await fetch(`${GATEWAY_URL}/media_download`, {
    headers: { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": ck, "X-WhatsApp-Media-URL": meta.url },
  });
  if (!r.ok || !r.body) throw new Error(`Media download failed ${r.status}`);
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_MEDIA_BYTES) { await reader.cancel(); throw new Error("Media too large"); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { bytes.set(c, off); off += c.byteLength; }
  return { bytes, mime: r.headers.get("content-type") || meta.mime_type || "application/octet-stream" };
}

const digits = (p: string) => p.replace(/^whatsapp:/, "").replace(/\D/g, "");

/** Read the connected business number / status from Meta through the gateway. */
export async function getConnectorPhoneNumber(connKey?: string | null) {
  return await gateway(
    "/phone_number?fields=display_phone_number,verified_name,quality_rating,platform_type,is_on_biz_app,status,code_verification_status",
    { method: "GET", connKey },
  );
}

export async function sendConnectorWhatsApp(opts: { to: string; body: string; connKey?: string | null }) {
  try {
    const j = await gateway("/messages", {
      method: "POST",
      connKey: opts.connKey,
      body: {
        messaging_product: "whatsapp",
        to: digits(opts.to),
        type: "text",
        text: { body: opts.body },
      },
    });
    return { ok: true as const, id: j?.messages?.[0]?.id ?? null };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function sendConnectorWhatsAppAudio(opts: { to: string; audioUrl: string; connKey?: string | null }) {
  try {
    const j = await gateway("/messages", {
      method: "POST",
      connKey: opts.connKey,
      body: {
        messaging_product: "whatsapp",
        to: digits(opts.to),
        type: "audio",
        audio: { link: opts.audioUrl },
      },
    });
    return { ok: true as const, id: j?.messages?.[0]?.id ?? null };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}
