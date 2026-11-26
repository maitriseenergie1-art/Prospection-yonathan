-- Permit several Gmail connections for Yonathan and keep the sender used by each campaign/message.
alter table public.gmail_accounts drop constraint if exists gmail_accounts_pkey;
alter table public.gmail_accounts add primary key (owner_id, email);
alter table public.campaigns add column if not exists gmail_email text;
alter table public.messages add column if not exists gmail_email text;
alter table public.messages drop constraint if exists messages_owner_id_gmail_id_key;
alter table public.messages add constraint messages_owner_gmail_message_unique unique (owner_id, gmail_email, gmail_id);
create index if not exists messages_owner_mailbox_sent on public.messages (owner_id, gmail_email, sent_at desc);
