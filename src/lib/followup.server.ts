// Follow-up automation engine.
// Cron-callable. For each contact whose `next_followup_at` has passed and
// whose conversation is still in AI mode with no inbound since the last
// touch, generate a polite AI follow-up, send via the user's WhatsApp
// provider, log activity, and advance to the next stage.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { generateAIResponse, type ChatMsg } from "@/lib/ai.server";
import { sendOwnerMessageRouted } from "@/lib/comms-router.server";

// Stage → next stage + delay until the *next* follow-up
const STAGE_FLOW: Record<string, { next: string; delayMs: number | null }> = {
  "1h":  { next: "24h", delayMs: 23 * 60 * 60 * 1000 },
  "24h": { next: "72h", delayMs: 48 * 60 * 60 * 1000 },
  "72h": { next: "7d",  delayMs: 4 * 24 * 60 * 60 * 1000 },
  "7d":  { next: "stopped", delayMs: null },
};

const STAGE_HUMAN: Record<string, string> = {
  "1h": "1 hour", "24h": "1 day", "72h": "3 days", "7d": "1 week",
};

export function scheduleFirstFollowupPatch() {
  return {
    followup_stage: "1h",
    next_followup_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    last_followup_at: null,
  };
}

export function resetFollowupPatch() {
  return {
    followup_stage: "none",
    next_followup_at: null,
  };
}

export async function runDueFollowups(limit = 20) {
  const nowIso = new Date().toISOString();
  const { data: due } = await supabaseAdmin
    .from("contacts")
    .select("id, owner_id, phone, email, name, followup_stage, last_followup_at, lead_source, service_interest, lead_data, collected_data, followups_enabled")
    .lte("next_followup_at", nowIso)
    .in("followup_stage", ["1h", "24h", "72h", "7d"])
    .eq("followups_enabled", true)
    .order("next_followup_at", { ascending: true })
    .limit(limit);

  const results: any[] = [];
  for (const c of due ?? []) {
    try {
      // Stop nurture if already booked an appointment.
      const { data: apptEarly } = await supabaseAdmin.from("appointments")
        .select("id").eq("contact_id", c.id)
        .in("status", ["requested", "scheduled", "confirmed", "completed"])
        .limit(1).maybeSingle();
      if (apptEarly) {
        await supabaseAdmin.from("contacts").update(resetFollowupPatch()).eq("id", c.id);
        continue;
      }

      // Find the conversation (may not exist for web-form / manual leads).
      const { data: convo } = await supabaseAdmin.from("conversations").select("*")
        .eq("owner_id", c.owner_id).eq("contact_id", c.id).maybeSingle();
      const hasActiveConvo = !!(convo && convo.mode === "ai" && convo.status === "open");

      // No active WhatsApp convo → send a templated nurture via the
      // multi-channel router (email + SMS + WhatsApp if configured).
      if (!hasActiveConvo) {
        const stage = c.followup_stage ?? "1h";
        const stageLabel = STAGE_HUMAN[stage] ?? "a while";
        const firstName = (c.name || "there").split(" ")[0];
        const svc = c.service_interest ? ` about ${c.service_interest}` : "";
        const body = `Hi ${firstName}, just following up on your inquiry${svc}. Would you like to book a quick appointment? Reply here and we'll set it up — takes less than a minute.`;
        const { sendOwnerMessageRouted: routerSend } = await import("@/lib/comms-router.server");
        const r = await routerSend({
          ownerId: c.owner_id, contactId: c.id,
          to: { phone: c.phone, email: (c as any).email },
          subject: `Following up on your inquiry`,
          body,
        });
        await supabaseAdmin.from("lead_activities").insert({
          owner_id: c.owner_id, contact_id: c.id, activity_type: "followup_sent",
          description: `Nurture follow-up (${stage}, ${stageLabel}) — channel=${r.channel ?? "none"} ok=${r.ok}`,
          metadata: { stage, ok: r.ok, channel: r.channel, attempts: r.attempts },
        });
        await supabaseAdmin.from("provider_logs").insert({
          owner_id: c.owner_id, level: r.ok ? "info" : "warning", source: "followup",
          message: `FOLLOWUP_SENT (no-convo) stage=${stage} channel=${r.channel ?? "none"} ok=${r.ok}`,
          metadata: { contact_id: c.id, stage, attempts: r.attempts },
        });
        const flow = STAGE_FLOW[stage];
        const nextStage = flow?.next ?? "stopped";
        const nextAt = flow?.delayMs ? new Date(Date.now() + flow.delayMs).toISOString() : null;
        await supabaseAdmin.from("contacts").update({
          followup_stage: nextStage,
          next_followup_at: nextAt,
          last_followup_at: new Date().toISOString(),
        }).eq("id", c.id);
        results.push({ contact_id: c.id, stage, ok: r.ok, mode: "no-convo" });
        continue;
      }


      // If the user replied since the last follow-up was scheduled, skip + reset
      const { data: lastInbound } = await supabaseAdmin.from("messages")
        .select("created_at, type").eq("conversation_id", convo.id).eq("direction", "inbound")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      // Reply format is decided per incoming message only. A follow-up answers no new
      // message, so an earlier voice note must not turn it into voice — text by default.
      const lastInboundWasAudio = false;
      const lastTouch = c.last_followup_at ?? convo.last_message_at;
      if (lastInbound && lastTouch && new Date(lastInbound.created_at) > new Date(lastTouch)) {
        await supabaseAdmin.from("contacts").update(resetFollowupPatch()).eq("id", c.id);
        continue;
      }

      // Stop the nurture sequence if an appointment has been booked/scheduled.
      const { data: appt } = await supabaseAdmin.from("appointments")
        .select("id, status")
        .eq("contact_id", c.id)
        .in("status", ["requested", "scheduled", "confirmed", "completed"])
        .limit(1).maybeSingle();
      if (appt) {
        await supabaseAdmin.from("contacts").update(resetFollowupPatch()).eq("id", c.id);
        continue;
      }


      // Build a short, polite follow-up using last 20 messages for context
      const [{ data: settings }, { data: hist }, { data: biz }, { data: contactRow }] = await Promise.all([
        supabaseAdmin.from("whatsapp_settings").select("*").eq("owner_id", c.owner_id).maybeSingle(),
        supabaseAdmin.from("messages").select("direction, content, transcription")
          .eq("conversation_id", convo.id).order("created_at", { ascending: true }).limit(20),
        supabaseAdmin.from("business_profiles").select("business_name, ai_tone").eq("owner_id", c.owner_id).maybeSingle(),
        supabaseAdmin.from("contacts").select("conversation_language, conversation_language_script, conversation_language_confidence, preferred_language, last_detected_language").eq("id", c.id).maybeSingle(),
      ]);
      if (!settings) continue;

      const stage = c.followup_stage ?? "1h";
      const stageLabel = STAGE_HUMAN[stage] ?? "a while";
      const { languageInstruction, detectLanguage } = await import("@/lib/language-detector.server");

      // Pick language: stored on conversation > stored on contact > detect from
      // last 5 inbound messages. NEVER fall back to a global default.
      // Priority: contact.preferred_language > conversation.language > contact.conversation_language > re-detect from latest inbound.
      let langCode: string | null = (contactRow as any)?.preferred_language || (convo as any).language || (contactRow as any)?.conversation_language || null;
      let langScript: string | null = (convo as any).language_script || (contactRow as any)?.conversation_language_script || null;
      let langConfidence: number = Number((convo as any).language_confidence || (contactRow as any)?.conversation_language_confidence || 0);
      // Always re-detect from the latest inbound message(s) so follow-ups
      // track the customer's MOST RECENT language, not a stale stored value.
      const inboundMsgs = (hist ?? []).filter((m) => m.direction === "inbound");
      const latestInbound = inboundMsgs.slice(-1)[0];
      const latestText = latestInbound ? (latestInbound.transcription || latestInbound.content || "").toString() : "";
      const lastInbound5 = inboundMsgs.slice(-5)
        .map((m) => (m.transcription || m.content || "").toString()).filter(Boolean).join(" | ");
      const latestDetect = latestText ? detectLanguage(latestText) : null;
      if (latestDetect && latestDetect.code !== "und" && latestDetect.confidence >= 0.5) {
        langCode = latestDetect.code; langScript = latestDetect.script; langConfidence = latestDetect.confidence;
      } else if ((!langCode || langCode === "und") && lastInbound5) {
        const r = detectLanguage(lastInbound5);
        if (r.code !== "und") {
          langCode = r.code; langScript = r.script; langConfidence = r.confidence;
        }
      }
      // Persist the refreshed language back to the contact so reminders/workflows agree.
      if (langCode && langCode !== "und") {
        await supabaseAdmin.from("contacts").update({
          conversation_language: langCode,
          conversation_language_script: langScript,
          conversation_language_confidence: langConfidence,
          preferred_language: langCode,
          last_detected_language: langCode,
        } as any).eq("id", c.id);
      }
      await supabaseAdmin.from("provider_logs").insert({
        owner_id: c.owner_id, level: "info", source: "followup",
        message: `Language detected: ${langCode} | Language used for follow-up: ${langCode} (stage=${stage}, conf=${langConfidence.toFixed(2)})`,
        metadata: { contact_id: c.id, stage, language: langCode, preferred_language: langCode, script: langScript, confidence: langConfidence },
      });
      if (!langCode || langCode === "und") {
        // No language signal at all — skip rather than guessing.
        await supabaseAdmin.from("provider_logs").insert({
          owner_id: c.owner_id, level: "warning", source: "followup",
          message: `⏭️ Skipping follow-up: no language signal for contact`,
          metadata: { contact_id: c.id, stage },
        });
        continue;
      }

      const languageDirective = languageInstruction(langCode, langScript);

      // Build a "known facts" snapshot so the AI never re-asks for info the
      // lead has already provided (email, phone, budget, address, etc.).
      const ld = ((c as any).lead_data ?? {}) as Record<string, any>;
      const cd = ((c as any).collected_data ?? {}) as Record<string, any>;
      const known = { ...ld, ...cd };
      const knownLines = [
        c.name && `Name: ${c.name}`,
        c.phone && `Phone: ${c.phone}`,
        (c as any).email && `Email: ${(c as any).email}`,
        known.address && `Address: ${known.address}`,
        known.budget && `Budget: ${known.budget}`,
        (c.service_interest || known.project_type) && `Interest: ${c.service_interest || known.project_type}`,
        known.preferred_start_date && `Preferred start: ${known.preferred_start_date}`,
      ].filter(Boolean).join("\n");

      const convoMsgs: ChatMsg[] = (hist ?? []).map((m) => ({
        role: (m.direction === "inbound" ? "user" : "assistant") as "user" | "assistant",
        content: m.transcription ? `[voice] ${m.transcription}` : (m.content ?? ""),
      }));

      // Trained agent prompt + knowledge base — follow-up questions must follow them.
      let agentPrompt = "";
      let kbBlock = "";
      try {
        const { data: prompts } = await supabaseAdmin.from("ai_prompts")
          .select("system_prompt, category, is_active").eq("owner_id", c.owner_id);
        const p = (prompts ?? []).find((x: any) => x.is_active && (x.category === "general" || !x.category))
          ?? (prompts ?? []).find((x: any) => x.is_active);
        agentPrompt = (p?.system_prompt ?? "").slice(0, 6000);
        const recent = convoMsgs.slice(-6).map((m) => m.content).join("\n").slice(0, 1500);
        if (recent.trim()) {
          const { searchKb } = await import("@/lib/kb.functions");
          const hits = await searchKb(c.owner_id, recent, 5);
          kbBlock = hits.map((h: any, i: number) => `[${i + 1}] ${h.content}`).join("\n\n").slice(0, 5000);
        }
      } catch (e) {
        console.warn("[followup] prompt/kb load failed", (e as Error).message);
      }

      const sys = `You are writing a SHORT polite WhatsApp follow-up on behalf of ${biz?.business_name ?? "the business"} because the lead has not replied in about ${stageLabel}. Tone: ${biz?.ai_tone ?? "friendly"}.\n\n${languageDirective}\nReply ONLY in the customer's latest language (Urdu or English) — if their last message was a voice note, use the language of that voice transcript.\n\n${agentPrompt ? `# AGENT PROMPT (trained instructions — follow its qualification questions and flow)\n${agentPrompt}\n\n` : ""}${kbBlock ? `# KNOWLEDGE BASE (authoritative — use for services/details; never invent)\n${kbBlock}\n\n` : ""}Already known about this lead — NEVER ask for any of these again:\n${knownLines || "(nothing yet)"}\n\nRead the full conversation above. Reference what was actually discussed. Ask the NEXT unanswered qualification question from the agent prompt, or move forward with ONE concrete next step. Keep it 1-3 lines max, no greetings repetition. Do NOT mention this is a follow-up reminder. Never reveal you are an AI. Preserve the customer's writing style (script + register).`;
      const reply = await generateAIResponse(
        [{ role: "system", content: sys }, ...convoMsgs, { role: "user", content: "[SYSTEM: silence — write the follow-up now]" }],
        { ai_provider: settings.ai_provider, ai_api_key: settings.ai_api_key, ai_model: settings.ai_model },
      );
      if (!reply.trim()) continue;

      // Modality: voice-in → voice-out always. Text-in → voice only if
      // workspace toggle `voice_reply_for_text` is ON.
      let voiceReply: { url: string; mime: string } | null = null;
      {
        try {
          const { data: vs } = await supabaseAdmin.from("workspace_voice_settings" as any)
            .select("voice_enabled, tts_enabled, tts_model, voice_name, voice_reply_for_text").eq("owner_id", c.owner_id).maybeSingle();
          const v: any = vs;
          const wantVoice = lastInboundWasAudio || v?.voice_reply_for_text === true;
          if (wantVoice && v?.voice_enabled !== false && v?.tts_enabled !== false) {
            const { synthesizeSpeech, uploadVoiceNote } = await import("@/lib/voice-ai.server");
            const tts = await synthesizeSpeech({ text: reply, voice: v?.voice_name || "alloy", model: v?.tts_model, format: "opus" });
            const up = await uploadVoiceNote({ ownerId: c.owner_id, conversationId: convo.id, base64: tts.base64, mime: "audio/ogg" });
            voiceReply = { url: up.url, mime: up.mime };
            await supabaseAdmin.from("provider_logs").insert({
              owner_id: c.owner_id, level: "info", source: "followup",
              message: `FOLLOWUP_TTS_OK — voice-in→voice-out (${up.mime})`,
              metadata: { contact_id: c.id, stage, mime: up.mime },
            });
          }
        } catch (e) {
          await supabaseAdmin.from("provider_logs").insert({
            owner_id: c.owner_id, level: "warning", source: "followup",
            message: `FOLLOWUP_TTS_FAILED — falling back to text: ${(e as Error).message}`,
            metadata: { contact_id: c.id, stage },
          });
        }
      }

      // Persist + send
      await supabaseAdmin.from("messages").insert({
        conversation_id: convo.id, owner_id: c.owner_id, direction: "outbound", sender: "ai",
        type: voiceReply ? "audio" : "text",
        content: reply,
        transcription: voiceReply ? reply : null,
        media_url: voiceReply?.url ?? null,
        status: "sent",
        metadata: { followup_stage: c.followup_stage, language: langCode, script: langScript, modality: voiceReply ? "voice" : "text" },
      } as any);
      await supabaseAdmin.from("conversations").update({
        last_message_at: new Date().toISOString(),
        last_message_preview: (voiceReply ? "🎤 " : "") + reply.slice(0, 120),
      }).eq("id", convo.id);

      if (voiceReply) {
        // Send audio directly via Meta or Twilio (text router can't carry media).
        const { data: settings2 } = await supabaseAdmin.from("whatsapp_settings").select("*").eq("owner_id", c.owner_id).maybeSingle();
        const s2: any = settings2 || {};
        let audioSent = false;
        try {
          if (s2.meta_access_token && s2.meta_phone_number_id && s2.meta_wa_enabled !== false) {
            const { sendMetaWhatsAppAudio } = await import("@/lib/ai.server");
            const r = await sendMetaWhatsAppAudio({
              accessToken: s2.meta_access_token, phoneNumberId: s2.meta_phone_number_id,
              to: c.phone, audioUrl: voiceReply.url,
            });
            audioSent = !!r.ok;
            if (!r.ok) throw new Error(r.error || "meta audio failed");
          } else if (s2.twilio_wa_account_sid && s2.twilio_wa_auth_token && s2.twilio_wa_phone_number && s2.twilio_wa_enabled !== false) {
            const { sendTwilioWhatsAppMedia } = await import("@/lib/ai.server");
            const fromRaw = s2.twilio_wa_phone_number;
            const fromNumber = fromRaw.startsWith("whatsapp:") ? fromRaw : `whatsapp:${fromRaw}`;
            const r = await sendTwilioWhatsAppMedia({
              accountSid: s2.twilio_wa_account_sid, authToken: s2.twilio_wa_auth_token,
              fromNumber, to: c.phone, mediaUrl: voiceReply.url,
            });
            audioSent = !!r.ok;
            if (!r.ok) throw new Error(r.error || "twilio audio failed");
          }
        } catch (e) {
          await supabaseAdmin.from("provider_logs").insert({
            owner_id: c.owner_id, level: "warning", source: "followup",
            message: `FOLLOWUP_AUDIO_SEND_FAILED — falling back to text: ${(e as Error).message}`,
            metadata: { contact_id: c.id, stage },
          });
        }
        if (!audioSent) {
          await sendOwnerMessageRouted({
            ownerId: c.owner_id, contactId: c.id,
            to: { phone: c.phone }, subject: `Following up`, body: reply,
          });
        }
      } else {
        await sendOwnerMessageRouted({
          ownerId: c.owner_id, contactId: c.id,
          to: { phone: c.phone }, subject: `Following up`, body: reply,
        });
      }

      await supabaseAdmin.from("lead_activities").insert({
        owner_id: c.owner_id, contact_id: c.id, activity_type: "followup_sent",
        description: `Auto follow-up (${stage}) sent in ${langCode} as ${voiceReply ? "voice" : "text"}`,
        metadata: { stage, language: langCode, script: langScript, modality: voiceReply ? "voice" : "text", preview: reply.slice(0, 200) },
      });
      await supabaseAdmin.from("provider_logs").insert({
        owner_id: c.owner_id, level: "info", source: "followup",
        message: `FOLLOWUP_SENT — 🔁 stage=${stage} lang=${langCode}/${langScript} modality=${voiceReply ? "voice" : "text"} → ${c.phone}`,
        metadata: { contact_id: c.id, stage, language: langCode, script: langScript, modality: voiceReply ? "voice" : "text", preview: reply.slice(0, 160) },
      });

      // 🚨 Language drift alert — flag mismatch vs contact's stored language/script.
      const storedLang = (contactRow as any)?.conversation_language ?? null;
      const storedScript = (contactRow as any)?.conversation_language_script ?? null;
      const langMismatch = storedLang && storedLang !== langCode;
      const scriptMismatch = storedScript && langScript && storedScript !== langScript;
      if (langMismatch || scriptMismatch) {
        const last5 = (hist ?? [])
          .filter((m) => m.direction === "inbound")
          .slice(-5)
          .map((m) => (m.transcription || m.content || "").toString().slice(0, 240));
        const driftMeta = {
          contact_id: c.id, stage,
          sent_language: langCode, sent_script: langScript,
          stored_language: storedLang, stored_script: storedScript,
          confidence: langConfidence,
          last_5_user_messages: last5,
          preview: reply.slice(0, 200),
        };
        await supabaseAdmin.from("provider_logs").insert({
          owner_id: c.owner_id, level: "warning", source: "followup",
          message: `⚠️ FOLLOWUP_LANGUAGE_DRIFT — sent ${langCode}/${langScript} but contact is ${storedLang}/${storedScript}`,
          metadata: driftMeta,
        });
        await supabaseAdmin.from("notifications").insert({
          owner_id: c.owner_id,
          type: "language_drift",
          title: `Follow-up language mismatch: ${c.name || c.phone}`,
          body: `Sent in ${langCode}/${langScript || "?"} but contact's saved language is ${storedLang}/${storedScript || "?"}.`,
          link: `/contacts?focus=${c.id}`,
          metadata: driftMeta as any,
        });
      }


      // Advance stage
      const flow = STAGE_FLOW[stage];
      const nextStage = flow?.next ?? "stopped";
      const nextAt = flow?.delayMs ? new Date(Date.now() + flow.delayMs).toISOString() : null;
      await supabaseAdmin.from("contacts").update({
        followup_stage: nextStage,
        next_followup_at: nextAt,
        last_followup_at: new Date().toISOString(),
      }).eq("id", c.id);

      results.push({ contact_id: c.id, stage, ok: true });
    } catch (e) {
      results.push({ contact_id: c.id, ok: false, error: (e as Error).message });
    }
  }
  return { picked: due?.length ?? 0, results };
}

// G5 — Inactive lead detection. Flags contacts with no inbound activity for 14d
// (and not in a sequence stage). Creates an in-app notification once per contact,
// tracked via contacts.inactive_flagged_at.
export async function runInactiveLeadScan(limit = 100) {
  const cutoff = new Date(Date.now() - 14 * 86400_000).toISOString();
  const { data: stale } = await supabaseAdmin
    .from("contacts")
    .select("id, owner_id, name, phone, last_contacted_at, lead_stage")
    .lt("last_contacted_at", cutoff)
    .is("inactive_flagged_at", null)
    .not("lead_stage", "in", "(won,lost)")
    .in("followup_stage", ["none", "stopped"])
    .limit(limit);
  let flagged = 0;
  for (const c of stale ?? []) {
    await supabaseAdmin.from("contacts")
      .update({ inactive_flagged_at: new Date().toISOString() })
      .eq("id", c.id);
    await supabaseAdmin.from("notifications").insert({
      owner_id: c.owner_id,
      type: "inactive_lead",
      title: `Inactive lead: ${c.name || c.phone}`,
      body: `No contact in 14+ days. Consider re-engaging or marking lost.`,
      link: `/contacts?focus=${c.id}`,
      metadata: { contact_id: c.id } as any,
    });
    flagged++;
  }
  return { flagged };
}

// Missed follow-up scan. For each contact whose next_followup_at is >30 min
// overdue and still in an active sequence stage, create a lead_reminders row
// (idempotent per contact+day) and emit a `followup_missed` notification, then
// recompute the lead score. Cron-callable.
export async function runMissedFollowupScan(limit = 100) {
  const threshold = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const { data: overdue } = await supabaseAdmin
    .from("contacts")
    .select("id, owner_id, name, phone, next_followup_at, followup_stage, assigned_agent")
    .lte("next_followup_at", threshold)
    .in("followup_stage", ["1h", "24h", "72h", "7d"])
    .not("lead_stage", "in", "(won,lost)")
    .order("next_followup_at", { ascending: true })
    .limit(limit);

  const { emitNotification } = await import("@/lib/notifications.server");
  const { recomputeLeadScore } = await import("@/lib/lead-scoring.server");
  let created = 0;

  for (const c of overdue ?? []) {
    try {
      // One reminder per missed follow-up, open or done. This used to add a new one
      // every day, which piled up hundreds of duplicates for the same few leads.
      const { data: existing } = await supabaseAdmin
        .from("lead_reminders")
        .select("id")
        .eq("contact_id", c.id)
        .eq("reminder_type", "missed_followup")
        .gte("created_at", c.next_followup_at as string)
        .limit(1)
        .maybeSingle();

      if (!existing) {
        await supabaseAdmin.from("lead_reminders").insert({
          owner_id: c.owner_id,
          contact_id: c.id,
          assigned_agent: c.assigned_agent ?? c.owner_id,
          reminder_type: "missed_followup",
          title: `Missed follow-up: ${c.name || c.phone || "lead"}`,
          note: `Follow-up was due at ${new Date(c.next_followup_at as string).toLocaleString()} (stage ${c.followup_stage}). Please re-engage.`,
          due_at: new Date().toISOString(),
          status: "pending",
        });
        await emitNotification({
          ownerId: c.owner_id,
          type: "followup_missed",
          title: `Missed follow-up`,
          body: `${c.name || c.phone || "Lead"} — stage ${c.followup_stage} overdue.`,
          link: `/leads/${c.id}`,
          metadata: { contact_id: c.id, stage: c.followup_stage },
        });
        await supabaseAdmin.from("lead_activities").insert({
          owner_id: c.owner_id, contact_id: c.id, activity_type: "followup_missed",
          description: `Missed follow-up (${c.followup_stage}) flagged for manual re-engagement`,
          metadata: { stage: c.followup_stage, due_at: c.next_followup_at },
        });
        created++;
      }
      await recomputeLeadScore(c.id);
    } catch (err) {
      console.error("[missed-followup] scan error:", (err as Error).message);
    }
  }
  return { missed_flagged: created, scanned: overdue?.length ?? 0 };
}

