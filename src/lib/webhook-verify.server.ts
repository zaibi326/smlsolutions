// Signature checks for inbound provider webhooks. These endpoints are public,
// so an unsigned request must never be able to pose as a customer message.
import { createHmac, timingSafeEqual } from "crypto";

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Meta signs the raw body with the app secret: `x-hub-signature-256: sha256=<hex>`. */
export function verifyMetaSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  return safeEqual(header, "sha256=" + createHmac("sha256", secret).update(rawBody, "utf8").digest("hex"));
}

/** Twilio signs the public URL followed by the sorted POST fields. */
export function twilioSignature(url: string, params: Record<string, string>, authToken: string): string {
  const payload = Object.keys(params).sort().reduce((s, k) => s + k + params[k], url);
  return createHmac("sha1", authToken).update(payload, "utf8").digest("base64");
}

export function verifyTwilioSignature(request: Request, params: Record<string, string>, authToken: string): boolean {
  const header = request.headers.get("x-twilio-signature");
  if (!header) return false;
  // The app runs behind a proxy, so the URL Twilio signed can differ from
  // request.url in host or scheme. Accept a match on any of the known forms.
  const u = new URL(request.url);
  const hosts = new Set(
    [request.headers.get("x-forwarded-host"), request.headers.get("host"), u.host]
      .flatMap((h) => (h ? h.split(",").map((x) => x.trim()) : []))
      .filter(Boolean),
  );
  for (const host of hosts) {
    for (const scheme of ["https", "http"]) {
      if (safeEqual(header, twilioSignature(`${scheme}://${host}${u.pathname}${u.search}`, params, authToken))) return true;
    }
  }
  return false;
}

export function formToRecord(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  form.forEach((v, k) => { if (typeof v === "string") out[k] = v; });
  return out;
}
