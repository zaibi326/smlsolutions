UPDATE public.contacts SET lead_stage = 'proposal' WHERE lead_stage = 'follow_up';
UPDATE public.contacts SET lead_stage = 'won' WHERE lead_stage IN ('booked', 'closed');