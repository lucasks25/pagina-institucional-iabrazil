-- IA BRAZIL — aplicar no SQL Editor do Supabase. Pode ser executada novamente.
-- Se o banco restringir CREATE EXTENSION, habilite Cron em Integrations > Cron no Supabase antes.
-- O registro do IP exige consentimento específico no site e uma tarefa de expiração ativa.
begin;

create extension if not exists pg_cron with schema pg_catalog;

alter table public.pageviews add column if not exists event_id uuid;
create unique index if not exists pageviews_event_id_idx on public.pageviews (event_id);
create index if not exists pageviews_at_id_idx on public.pageviews (at desc, id desc);
create index if not exists leads_created_at_id_idx on public.leads (created_at desc, id desc);

create table if not exists public.visit_network_details (
  event_id uuid primary key references public.pageviews (event_id) on delete cascade,
  at timestamptz not null default now(),
  ip inet not null,
  path text not null,
  cidade text,
  regiao text,
  pais text
);

create index if not exists visit_network_details_at_idx on public.visit_network_details (at desc, event_id desc);

alter table public.visit_network_details enable row level security;
revoke all on table public.visit_network_details from public, anon, authenticated;
grant select, insert on table public.visit_network_details to service_role;

-- Remove os IPs antes de completarem 7 dias, com margem para o intervalo do job.
select cron.schedule(
  'iabrazil-expirar-ips-analytics',
  '*/15 * * * *',
  $$delete from public.visit_network_details where at < now() - interval '6 days 23 hours 30 minutes'$$
);

notify pgrst, 'reload schema';
commit;
