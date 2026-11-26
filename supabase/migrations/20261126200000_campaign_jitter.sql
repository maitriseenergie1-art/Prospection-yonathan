-- Aléa (en %) appliqué à l'intervalle entre deux envois. Les campagnes existantes restent à 0.
alter table public.campaigns add column if not exists jitter_percent integer not null default 0;
alter table public.campaigns alter column jitter_percent set default 30;
