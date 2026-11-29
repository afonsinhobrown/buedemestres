-- 0284: corrige o cadastro inicial bloqueado pela política de bloqueio
--  * um utilizador recém-criado ainda não tem linha em profiles, por isso
--    current_profile_is_active() devolvia false e impedia o próprio perfil;
--  * sem perfil, o envio de documentos e qualquer outra escrita falhava;
--  * a excepção é apenas para criar a PRÓPRIA linha de profiles, uma única vez,
--    e continua a excluir contas banidas e contas já bloqueadas.

create or replace function public.auth_user_is_banned()
returns boolean language sql stable security definer set search_path = public as $$
  with actor as (
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid as id
  )
  select coalesce(
    (select u.banned_until is not null and u.banned_until > now()
       from auth.users u
      where u.id = a.id),
    false
  )
  from actor a
  where a.id is not null
$$;

revoke all on function public.auth_user_is_banned() from public, anon;
grant execute on function public.auth_user_is_banned() to authenticated;

-- Consultar profiles dentro da política de profiles causa recursão RLS.
-- Esta função lê como definer (o dono da tabela), sem aplicar as políticas.
create or replace function public.profile_row_exists(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = p_id)
$$;

revoke all on function public.profile_row_exists(uuid) from public, anon;
grant execute on function public.profile_row_exists(uuid) to authenticated;

-- A permissiva profiles_insert_self continua a exigir id = auth.uid();
-- aqui só abrimos a excepção da RESTRICTIVE para o primeiro cadastro.
drop policy if exists bloqueio_profiles_insert on public.profiles;
create policy bloqueio_profiles_insert on public.profiles
  as restrictive for insert to authenticated
  with check (
    public.current_profile_is_active()
    or (
      id = auth.uid()
      and not public.profile_row_exists(auth.uid())
      and not public.auth_user_is_banned()
    )
  );

-- ===== 2. Triggers de pesquisa do mestre ----------------------------------
-- Depois do reforço de permissões, os gatilhos que actualizam o documento de
-- pesquisa falhavam com "permission denied for function refresh_provider_search"
-- quando o mestre era criado pelo próprio utilizador. Como são gatilhos,
-- passam a correr como definer; a função continua sem EXECUTE público.
create or replace function public.trg_refresh_search_provider()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;
  perform public.refresh_provider_search(new.profile_id);
  return new;
end $$;

create or replace function public.trg_refresh_search_service()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return new; end if;
  perform public.refresh_provider_search(coalesce(new.provider_id, old.provider_id));
  return new;
end $$;

revoke all on function public.trg_refresh_search_provider() from public, anon, authenticated;
revoke all on function public.trg_refresh_search_service() from public, anon, authenticated;
