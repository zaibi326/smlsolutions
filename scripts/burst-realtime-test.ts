/**
 * Burst-load test for Inbox / Contacts realtime throttling.
 *
 * Usage:
 *   1. Log into the preview as a real user; note your user id (Settings → profile, or auth.uid()).
 *   2. Make sure that user owns at least one conversation + contact.
 *   3. Run:
 *        OWNER_ID=<uuid> CONV_ID=<uuid> CONTACT_ID=<uuid> \
 *        BURST=200 CONCURRENCY=20 \
 *        bun run scripts/burst-realtime-test.ts
 *   4. In the preview, open /inbox or /contacts, open DevTools → Performance,
 *      record while the script runs. With the throttled invalidator you should
 *      see ~1 refetch per 800ms instead of one per insert.
 *
 * Measures:
 *   - server-side insert throughput (msgs/sec)
 *   - elapsed wall time
 * Browser-side render counts must be observed in DevTools Performance / React Profiler.
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL!;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const ownerId = process.env.OWNER_ID!;
const convId = process.env.CONV_ID!;
const contactId = process.env.CONTACT_ID!;
const BURST = Number(process.env.BURST ?? 200);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 20);

if (!url || !key || !ownerId || !convId || !contactId) {
  console.error("Missing env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OWNER_ID, CONV_ID, CONTACT_ID");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

async function insertOne(i: number) {
  const content = `burst-test #${i} @ ${Date.now()}`;
  const { error } = await supabase.from("messages").insert({
    conversation_id: convId,
    owner_id: ownerId,
    direction: "inbound",
    sender: "contact",
    type: "text",
    content,
    status: "delivered",
  });
  if (error) throw error;
  await supabase.from("conversations").update({
    last_message_at: new Date().toISOString(),
    last_message_preview: content.slice(0, 120),
  }).eq("id", convId);
}

async function run() {
  console.log(`Bursting ${BURST} inserts at concurrency ${CONCURRENCY}...`);
  const start = Date.now();
  let done = 0, failed = 0;
  const queue = Array.from({ length: BURST }, (_, i) => i);

  async function worker() {
    while (queue.length) {
      const i = queue.shift()!;
      try { await insertOne(i); done++; }
      catch (e) { failed++; console.error("insert failed", e); }
      if (done % 20 === 0) console.log(`  ${done}/${BURST}`);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const elapsed = (Date.now() - start) / 1000;
  console.log(`\nDone in ${elapsed.toFixed(2)}s — ${(done / elapsed).toFixed(1)} inserts/sec, failures=${failed}`);
  console.log(`\nNow check the preview tab:`);
  console.log(`  - Network: expect <= ~1 listConversations refetch per 800ms (throttled)`);
  console.log(`  - React Profiler: conversation list should re-render in batches, not per-event`);
}

run().catch((e) => { console.error(e); process.exit(1); });
