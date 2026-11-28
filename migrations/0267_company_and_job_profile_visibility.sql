-- 0267: visibilidade de perfis para empresas e para contrapartes de jobs
--
-- Corrige dois fluxos das apps que a RLS apertada deixaria sem dados:
--   1. Empresa procura um mestre por email (profiles) para o adicionar.
--   2. Cliente vê o perfil/empresa do mestre atribuído, mesmo que o perfil
--      ainda não esteja publicado.

create or replace function public.is_company_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from companies where owner_id = auth.uid()
  );
$$;

create or replace function public.is_provider_profile(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from provider_profiles where profile_id = p_profile
  );
$$;

revoke all on function public.is_company_owner() from anon, authenticated, public;
revoke all on function public.is_provider_profile(uuid) from anon, authenticated, public;
grant execute on function public.is_company_owner() to authenticated, service_role;
grant execute on function public.is_provider_profile(uuid) to authenticated, service_role;

-- Empresa (owner) pode encontrar o profile de qualquer mestre por email.
drop policy if exists secure_profiles_company_owner_lookup on public.profiles;
create policy secure_profiles_company_owner_lookup on public.profiles
  for select to authenticated
  using (public.is_company_owner() and public.is_provider_profile(profiles.id));

-- Cliente vê o provider_profile do mestre atribuído, mesmo não publicado.
drop policy if exists secure_provider_profiles_job_counterpart on public.provider_profiles;
create policy secure_provider_profiles_job_counterpart on public.provider_profiles
  for select to authenticated
  using (
    exists (
      select 1 from jobs j
       where j.provider_id = provider_profiles.profile_id
         and j.client_id = auth.uid()
    )
    or exists (
      select 1 from conversations c
       where c.provider_id = provider_profiles.profile_id
         and c.client_id = auth.uid()
    )
  );

-- Cliente vê a empresa do mestre atribuído.
drop policy if exists secure_company_masters_job_counterpart on public.company_masters;
create policy secure_company_masters_job_counterpart on public.company_masters
  for select to authenticated
  using (
    exists (
      select 1 from jobs j
       where j.provider_id = company_masters.provider_id
         and j.client_id = auth.uid()
    )
  );

drop policy if exists secure_companies_job_counterpart on public.companies;
create policy secure_companies_job_counterpart on public.companies
  for select to authenticated
  using (
    exists (
      select 1
        from company_masters cm
        join jobs j on j.provider_id = cm.provider_id
       where cm.company_id = companies.id
         and j.client_id = auth.uid()
    )
  );
