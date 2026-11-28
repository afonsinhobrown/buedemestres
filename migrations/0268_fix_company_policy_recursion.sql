-- 0268: corrigir recursão entre companies e company_masters
--
-- A policy `secure_companies_job_counterpart` consultava company_masters, cuja
-- policy de escrita consulta companies — ciclo infinito. Passa a usar uma
-- função SECURITY DEFINER.

create or replace function public.can_view_company_as_client(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from company_masters cm
      join jobs j on j.provider_id = cm.provider_id
     where cm.company_id = p_company
       and j.client_id = auth.uid()
  );
$$;

revoke all on function public.can_view_company_as_client(uuid) from anon, authenticated, public;
grant execute on function public.can_view_company_as_client(uuid) to authenticated, service_role;

drop policy if exists secure_companies_job_counterpart on public.companies;
create policy secure_companies_job_counterpart on public.companies
  for select to authenticated
  using (public.can_view_company_as_client(id));
