
CREATE TABLE IF NOT EXISTS public.workspace_voice_settings (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  voice_enabled boolean NOT NULL DEFAULT false,
  stt_enabled boolean NOT NULL DEFAULT true,
  tts_enabled boolean NOT NULL DEFAULT true,
  voice_language text NOT NULL DEFAULT 'auto',
  voice_provider text NOT NULL DEFAULT 'lovable',
  voice_name text NOT NULL DEFAULT 'alloy',
  stt_model text NOT NULL DEFAULT 'openai/gpt-4o-mini-transcribe',
  tts_model text NOT NULL DEFAULT 'openai/gpt-4o-mini-tts',
  auto_play_responses boolean NOT NULL DEFAULT false,
  whatsapp_voice_reply boolean NOT NULL DEFAULT false,
  plan_tier text NOT NULL DEFAULT 'starter',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_voice_settings TO authenticated;
GRANT ALL ON public.workspace_voice_settings TO service_role;

ALTER TABLE public.workspace_voice_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Workspace members manage voice settings"
ON public.workspace_voice_settings
FOR ALL
TO authenticated
USING (public.is_workspace_member(owner_id, auth.uid()))
WITH CHECK (public.is_workspace_member(owner_id, auth.uid()));

CREATE TRIGGER trg_voice_settings_updated_at
BEFORE UPDATE ON public.workspace_voice_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Ensure messages has transcription/duration columns (transcription already exists per voice.server.ts usage)
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS transcription text,
  ADD COLUMN IF NOT EXISTS audio_duration_sec integer;
