-- CRM Jordan: server-only data. All application queries use the server database connection.
create table if not exists public.contacts (
  id text primary key,
  owner_id text not null,
  email text not null,
  first_name text not null default '',
  last_name text not null default '',
  company text not null default '',
  status text not null default 'new',
  created_at text not null,
  constraint contacts_status_check check (status in ('new','positive','negative','opted_out')),
  unique (owner_id,email)
);
create table if not exists public.campaigns (
  id text primary key,
  owner_id text not null,
  name text not null,
  subject text not null,
  body text not null,
  status text not null default 'draft',
  daily_cap integer not null default 20,
  min_minutes integer not null default 15,
  max_minutes integer not null default 35,
  start_hour integer not null default 9,
  end_hour integer not null default 18,
  timezone text not null default 'Asia/Jerusalem',
  next_send_at text,
  created_at text not null,
  constraint campaigns_status_check check (status in ('draft','active','paused','completed'))
);
create table if not exists public.campaign_recipients (
  id text primary key,
  campaign_id text not null references public.campaigns(id) on delete cascade,
  contact_id text not null references public.contacts(id) on delete cascade,
  status text not null default 'pending',
  sent_at text,
  error text,
  constraint recipients_status_check check (status in ('pending','sending','sent','failed')),
  unique (campaign_id,contact_id)
);
create table if not exists public.messages (
  id text primary key,
  owner_id text not null,
  contact_id text not null references public.contacts(id) on delete cascade,
  campaign_id text references public.campaigns(id) on delete set null,
  gmail_id text,
  thread_id text,
  direction text not null,
  subject text not null default '',
  body text not null default '',
  status text not null,
  sent_at text not null,
  unique (owner_id,gmail_id)
);
create table if not exists public.gmail_accounts (
  owner_id text primary key,
  email text not null,
  refresh_token text not null,
  connected_at text not null,
  last_sync_at text
);
create index if not exists campaigns_owner_status_due on public.campaigns(owner_id,status,next_send_at);
create index if not exists messages_owner_sent on public.messages(owner_id,sent_at desc);
create index if not exists recipients_campaign_status on public.campaign_recipients(campaign_id,status);
alter table public.contacts enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_recipients enable row level security;
alter table public.messages enable row level security;
alter table public.gmail_accounts enable row level security;
revoke all on public.contacts, public.campaigns, public.campaign_recipients, public.messages, public.gmail_accounts from anon, authenticated;
