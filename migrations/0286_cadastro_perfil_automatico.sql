-- 0286: cadastro inicial deixou de depender de código do cliente
--  * todo utilizador criado em auth.users passa a ter perfil automaticamente;
--  * backfill das contas antigas que ficaram sem perfil;
--  * função segura para a app Pro garantir perfil de mestre e acesso piloto,
--    com verificação de erro no cliente (não mais insert silencioso).

-- ===== 1. Perfil criado no momento do signup --------------------------------
create or replace function public.trg_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role_text text;
  v_role user_role;
  v_name text;
  v_email text;
begin
  v_role_text := coalesce(new.raw_user_meta_data->>'role', '');
  if v_role_text in ('client','provider','admin','superadmin','finance','support','moderator') then
    v_role := v_role_text::user_role;
  else
    v_role := 'client'::user_role;
  end if;

  v_name := coalesce(
    nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Utilizador'
  );

  v_email := case
    when new.email is null then null
    when exists (select 1 from public.profiles p where p.email = new.email) then null
    else new.email
  end;

  insert into public.profiles (id, full_name, email, role)
  values (new.id, v_name, v_email, v_role)
  on conflict (id) do nothing;

  return new;
end $$;

revoke all on function public.trg_auth_user_profile() from public, anon, authenticated;

drop trigger if exists trg_auth_user_profile on auth.users;
create trigger trg_auth_user_profile
  after insert on auth.users
  for each row execute function public.trg_auth_user_profile();

-- ===== 2. Backfill de contas criadas antes desta correcção -------------------
insert into public.profiles (id, full_name, email, role)
select
  u.id,
  coalesce(
    nullif(btrim(coalesce(u.raw_user_meta_data->>'full_name', '')), ''),
    nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
    'Utilizador'
  ),
  case
    when u.email is null then null
    when exists (select 1 from public.profiles p where p.email = u.email) then null
    else u.email
  end,
  case
    when coalesce(u.raw_user_meta_data->>'role', '') in
      ('client','provider','admin','superadmin','finance','support','moderator')
      then (u.raw_user_meta_data->>'role')::user_role
    else 'client'::user_role
  end
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);

-- ===== 3. Garantia de perfil de mestre para a app Pro -----------------------
create or replace function public.ensure_provider_account(
  p_full_name text default null,
  p_category_id integer default 2
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user auth.users;
  v_role_text text;
  v_name text;
  v_email text;
  v_category integer;
begin
  if auth.uid() is null then
    return false;
  end if;

  select * into v_user from auth.users where id = auth.uid();
  if not found
     or (v_user.banned_until is not null and v_user.banned_until > now()) then
    return false;
  end if;

  v_category := coalesce(p_category_id, 2);
  if not exists (select 1 from public.categories c where c.id = v_category and c.is_active) then
    v_category := 2;
  end if;

  v_name := coalesce(
    nullif(btrim(coalesce(p_full_name, '')), ''),
    nullif(btrim(coalesce(v_user.raw_user_meta_data->>'full_name', '')), ''),
    nullif(split_part(coalesce(v_user.email, ''), '@', 1), ''),
    'Mestre'
  );

  v_email := case
    when v_user.email is null then null
    when exists (
      select 1 from public.profiles p
       where p.email = v_user.email and p.id <> auth.uid()
    ) then null
    else v_user.email
  end;

  insert into public.profiles (id, full_name, email, role)
  values (auth.uid(), v_name, v_email, 'provider'::user_role)
  on conflict (id) do update
    set role = case
                 when public.profiles.role = 'client'::user_role then 'provider'::user_role
                 else public.profiles.role
               end,
        full_name = case
                      when nullif(btrim(public.profiles.full_name), '') is null
                        then v_name
                      else public.profiles.full_name
                    end,
        email = coalesce(public.profiles.email, v_email)
  where public.profiles.role in ('client'::user_role, 'provider'::user_role);

  if not exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.role = 'provider'::user_role
  ) then
    return false;
  end if;

  insert into public.provider_profiles (
    profile_id, slug, business_name, primary_category_id,
    is_published, is_available, verification,
    trial_started_at, trial_ends_at
  )
  values (
    auth.uid(),
    'mestre-' || left(auth.uid()::text, 8),
    v_name,
    v_category,
    true,
    true,
    'pending'::verification_status,
    now(),
    now() + interval '15 days'
  )
  on conflict (profile_id) do nothing;

  insert into public.provider_categories (provider_id, category_id)
  values (auth.uid(), v_category)
  on conflict do nothing;

  return true;
end $$;

revoke all on function public.ensure_provider_account(text, integer) from public, anon;
grant execute on function public.ensure_provider_account(text, integer) to authenticated;
