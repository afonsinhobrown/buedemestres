-- 0264: rate limiting do login web
--
-- A tabela é interna (o servidor web liga como postgres). Não é exposta a
-- anon/authenticated; o Supabase Auth das apps tem os seus próprios limites
-- configuráveis no dashboard.

create table if not exists public.login_attempts (
  id bigint generated always as identity primary key,
  email text not null,
  ip text,
  success boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists login_attempts_email_ip_created_idx
  on public.login_attempts (lower(email), ip, created_at desc);

create index if not exists login_attempts_ip_created_idx
  on public.login_attempts (ip, created_at desc);

alter table public.login_attempts enable row level security;

revoke all on public.login_attempts from anon, authenticated, public;
grant all on public.login_attempts to service_role;
