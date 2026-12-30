// Accounting software reads invoices here (GET) and reports back (POST):
// its own invoice number, and whether it was issued, rejected, paid or voided.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { apiJson, apiPreflight, authenticateApiKey } from "@/lib/api-auth.server";
import { applyAccountingUpdate, buildInvoices } from "@/lib/accounting.server";

const query = z.object({
  id: z.string().uuid().optional(),
  status: z.enum(["draft", "sent", "paid", "void", "failed"]).optional(),
  since: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

const update = z.object({
  id: z.string().uuid(),
  status: z.enum(["issued", "rejected", "paid", "void"]).optional(),
  external_number: z.string().trim().min(1).max(120).optional(),
  message: z.string().trim().max(500).optional(),
}).refine((d) => d.status || d.external_number, { message: "status or external_number required" });

const DENIED = { error: "Invalid or missing API key" };

export const Route = createFileRoute("/api/public/v1/invoices")({
  server: {
    handlers: {
      OPTIONS: async () => apiPreflight("GET, POST"),
      GET: async ({ request }) => {
        const ownerId = await authenticateApiKey(request);
        if (!ownerId) return apiJson(DENIED, 401);
        const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
        if (!parsed.success) return apiJson({ error: "Validation failed", details: parsed.error.flatten() }, 400);
        try {
          return apiJson({ invoices: await buildInvoices(ownerId, parsed.data) });
        } catch (e) {
          console.error("[api/invoices] read failed", e);
          return apiJson({ error: "Could not read invoices" }, 500);
        }
      },
      POST: async ({ request }) => {
        const ownerId = await authenticateApiKey(request);
        if (!ownerId) return apiJson(DENIED, 401);
        let body: unknown;
        try { body = await request.json(); } catch { return apiJson({ error: "Invalid JSON" }, 400); }
        const parsed = update.safeParse(body);
        if (!parsed.success) return apiJson({ error: "Validation failed", details: parsed.error.flatten() }, 400);
        try {
          const r = await applyAccountingUpdate(ownerId, parsed.data);
          return r ? apiJson(r) : apiJson({ error: "Invoice not found" }, 404);
        } catch (e) {
          console.error("[api/invoices] update failed", e);
          return apiJson({ error: "Could not update invoice" }, 500);
        }
      },
    },
  },
});
