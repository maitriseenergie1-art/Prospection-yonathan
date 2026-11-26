-- Test A/B : variantes d'une campagne (JSON) et variante reçue par chaque destinataire.
alter table public.campaigns add column if not exists variants text;
alter table public.campaign_recipients add column if not exists variant integer;
