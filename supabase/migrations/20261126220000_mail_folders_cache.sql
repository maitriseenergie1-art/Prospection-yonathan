-- Messagerie : dossiers personnels et copie des mails consultés. Accès serveur uniquement.
create table if not exists public.mail_folders (
  id text primary key,
  owner_id text not null,
  name text not null,
  created_at text not null,
  unique (owner_id, name)
);
create table if not exists public.mail_cache (
  owner_id text not null,
  gmail_email text not null,
  gmail_id text not null,
  from_addr text not null default '',
  to_addr text not null default '',
  subject text not null default '',
  snippet text not null default '',
  date text not null,
  unread boolean not null default false,
  read_here boolean not null default false,
  in_inbox boolean not null default false,
  in_sent boolean not null default false,
  folder_id text references public.mail_folders(id) on delete set null,
  content text,
  primary key (owner_id, gmail_email, gmail_id)
);
create index if not exists mail_cache_date on public.mail_cache (owner_id, gmail_email, date desc);
create index if not exists mail_cache_folder on public.mail_cache (folder_id);
alter table public.mail_folders enable row level security;
alter table public.mail_cache enable row level security;
revoke all on public.mail_folders, public.mail_cache from anon, authenticated;
insert into public.mail_folders (id, owner_id, name, created_at) values
  ('folder-positive', 'yonathan', 'Réponse positive', '2026-11-26T00:00:01Z'),
  ('folder-negative', 'yonathan', 'Réponse négative', '2026-11-26T00:00:02Z'),
  ('folder-followup', 'yonathan', 'À relancer', '2026-11-26T00:00:03Z')
on conflict do nothing;
