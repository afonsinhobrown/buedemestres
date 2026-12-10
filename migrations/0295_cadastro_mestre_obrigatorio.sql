-- 0295: cadastro do mestre obrigatório para aceitar pedidos
--  * O mestre entra e usa a app, mas só pode aceitar pedidos depois de:
--      1. confirmar os dados pessoais (nome completo, distrito);
--      2. escolher os serviços que presta (categorias);
--      3. submeter os documentos (BI + selfie), pendentes ou aprovados.
--  * O bloqueio é feito na base de dados (accept_offer e aceitação manual).

-- ===== 1. Colunas de progresso --------------------------------------------
alter table public.provider_profiles
  add column if not exists personal_data_at timestamptz,
  add column if not exists services_confirmed_at timestamptz;

-- ===== 2. Estado do cadastro -----------------------------------------------
create or replace function public.provider_registration_complete(p_provider uuid)
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.provider_profiles pp
     where pp.profile_id = p_provider
       and pp.personal_data_at is not null
       and pp.services_confirmed_at is not null
       and exists (select 1 from public.provider_categories pc where pc.provider_id = pp.profile_id)
       and exists (
         select 1 from public.verification_documents v
          where v.provider_id = pp.profile_id
            and v.status in ('pending', 'approved')
       )
  );
$$;

revoke all on function public.provider_registration_complete(uuid) from public, anon, authenticated;

create or replace function public.provider_registration_status()
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
declare
  v_actor uuid := acting_user();
  v_pp provider_profiles;
  v_docs text;
begin
  if v_actor is null then raise exception 'authentication_required'; end if;
  select * into v_pp from provider_profiles where profile_id = v_actor;
  if not found then
    return jsonb_build_object('personal', false, 'services', false, 'documents', false,
                              'documents_status', 'none', 'complete', false);
  end if;

  select v.status::text into v_docs
    from verification_documents v
   where v.provider_id = v_actor
   order by (v.status in ('approved', 'pending')) desc, v.created_at desc
   limit 1;

  return jsonb_build_object(
    'personal', v_pp.personal_data_at is not null,
    'services', v_pp.services_confirmed_at is not null
                and exists (select 1 from provider_categories pc where pc.provider_id = v_actor),
    'documents', coalesce(v_docs, 'none') in ('pending', 'approved'),
    'documents_status', coalesce(v_docs, 'none'),
    'complete', provider_registration_complete(v_actor)
  );
end $$;

revoke all on function public.provider_registration_status() from public, anon;
grant execute on function public.provider_registration_status() to authenticated;

-- ===== 3. Gravar dados pessoais --------------------------------------------
create or replace function public.provider_save_personal_data(
  p_full_name text,
  p_district_id int,
  p_phone text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_actor uuid := acting_user(); v_name text := btrim(coalesce(p_full_name, ''));
begin
  if v_actor is null then raise exception 'authentication_required'; end if;
  if length(v_name) < 5 or position(' ' in v_name) = 0 then
    raise exception 'full_name_required';
  end if;
  if not exists (select 1 from districts where id = p_district_id) then
    raise exception 'district_required';
  end if;

  update profiles
     set full_name = v_name,
         district_id = p_district_id,
         -- O telemóvel também serve para entrar: só se preenche se ainda não existir.
         phone = coalesce(phone, nullif(btrim(coalesce(p_phone, '')), '')),
         updated_at = now()
   where id = v_actor;

  update provider_profiles
     set district_id = p_district_id,
         business_name = case
           when business_name is null or business_name = '' or business_name ~ '^[+0-9 ]+$'
             or business_name like '%@%' or business_name in ('Mestre')
           then v_name else business_name end,
         personal_data_at = now(),
         updated_at = now()
   where profile_id = v_actor;
  if not found then raise exception 'provider_profile_missing'; end if;
end $$;

revoke all on function public.provider_save_personal_data(text, int, text) from public, anon;
grant execute on function public.provider_save_personal_data(text, int, text) to authenticated;

-- ===== 4. Gravar serviços (categorias) -------------------------------------
create or replace function public.provider_save_services(
  p_categories int[],
  p_primary int default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := acting_user();
  v_ids int[];
  v_primary int;
begin
  if v_actor is null then raise exception 'authentication_required'; end if;
  if not exists (select 1 from provider_profiles where profile_id = v_actor) then
    raise exception 'provider_profile_missing';
  end if;

  select array_agg(distinct c.id) into v_ids
    from categories c
   where c.id = any(coalesce(p_categories, '{}'))
     and c.is_active;
  if v_ids is null or array_length(v_ids, 1) = 0 then
    raise exception 'services_required';
  end if;
  if array_length(v_ids, 1) > 10 then
    raise exception 'too_many_services';
  end if;

  v_primary := case when p_primary = any(v_ids) then p_primary else v_ids[1] end;

  delete from provider_categories
   where provider_id = v_actor and category_id <> all(v_ids);
  insert into provider_categories(provider_id, category_id)
  select v_actor, unnest(v_ids)
  on conflict do nothing;

  update provider_profiles
     set primary_category_id = v_primary,
         services_confirmed_at = now(),
         updated_at = now()
   where profile_id = v_actor;

  update provider_presence
     set categories = v_ids
   where provider_id = v_actor;
end $$;

revoke all on function public.provider_save_services(int[], int) from public, anon;
grant execute on function public.provider_save_services(int[], int) to authenticated;

-- ===== 5. Bloqueio na aceitação --------------------------------------------
-- accept_offer e o fluxo manual passam ambos por esta actualização de service_requests.
create or replace function public.trg_service_requests_accept_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_actor uuid;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    v_actor := acting_user();
    if v_actor is not null and v_actor = new.target_provider_id then
      if not provider_registration_complete(v_actor) then
        raise exception 'registration_incomplete';
      end if;
      if not provider_can_take_request(v_actor, new.id) then
        raise exception 'wallet_cannot_cover_commission';
      end if;
    end if;
  end if;
  return new;
end $$;

-- Segurança extra: o próprio mestre não cria trabalhos sem cadastro completo.
create or replace function public.trg_jobs_registration_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_actor uuid := acting_user();
begin
  if v_actor is not null and v_actor = new.provider_id
     and not provider_registration_complete(new.provider_id) then
    raise exception 'registration_incomplete';
  end if;
  return new;
end $$;

revoke all on function public.trg_jobs_registration_guard() from public, anon, authenticated;

drop trigger if exists jobs_registration_guard on public.jobs;
create trigger jobs_registration_guard
  before insert on public.jobs
  for each row execute function public.trg_jobs_registration_guard();
