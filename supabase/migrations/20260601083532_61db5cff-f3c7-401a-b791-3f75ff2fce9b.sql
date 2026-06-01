-- Dedup contacts per workspace by phone (required for upsert in lead-capture endpoints)
CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_owner_phone_uniq
  ON public.contacts(owner_id, phone);