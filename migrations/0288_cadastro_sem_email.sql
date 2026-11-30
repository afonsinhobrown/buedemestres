-- 0288: cadastro sem e-mail
--  * o telemóvel moçambicano passa a ser identificador único;
--  * contas sem e-mail usam um endereço interno apenas no Supabase Auth;
--  * o login por telemóvel devolve esse endereço interno às apps.

create or replace function public.normalizar_telemovel(p_telemovel text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_digitos text;
begin
  v_digitos := regexp_replace(coalesce(p_telemovel, ''), '\D', '', 'g');

  if length(v_digitos) = 12 and left(v_digitos, 3) = '258' then
    v_digitos := substr(v_digitos, 4);
  elsif length(v_digitos) = 10 and left(v_digitos, 1) = '0' then
    v_digitos := substr(v_digitos, 2);
  end if;

  if v_digitos ~ '^8[0-9]{8}$' then
    return '+258' || v_digitos;
  end if;

  return null;
end $$;

revoke all on function public.normalizar_telemovel(text) from public, anon;
grant execute on function public.normalizar_telemovel(text) to authenticated;

create or replace function public.email_e_sem_email(p_email text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_email, '') like '%@sememail.buedemestres.com'
$$;

revoke all on function public.email_e_sem_email(text) from public, anon;
grant execute on function public.email_e_sem_email(text) to authenticated;

alter table public.profiles add column if not exists phone_login text;

create unique index if not exists profiles_phone_login_key
  on public.profiles(phone_login)
  where phone_login is not null;

create or replace function public.trg_profiles_phone_login()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.phone_login := public.normalizar_telemovel(new.phone);
  return new;
end $$;

drop trigger if exists trg_profiles_phone_login on public.profiles;
create trigger trg_profiles_phone_login
  before insert or update of phone on public.profiles
  for each row execute function public.trg_profiles_phone_login();

-- Contas sem e-mail não podem ficar por confirmar: não há caixa de correio
-- onde receber o link de confirmação.
create or replace function public.trg_auth_user_sem_email_confirmado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(coalesce(new.raw_user_meta_data->>'sem_email', '')) in ('true', '1', 'yes') then
    new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  end if;
  return new;
end $$;

drop trigger if exists trg_auth_user_sem_email_confirmado on auth.users;
create trigger trg_auth_user_sem_email_confirmado
  before insert on auth.users
  for each row execute function public.trg_auth_user_sem_email_confirmado();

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
  v_phone text;
  v_sem_email boolean;
begin
  v_role_text := coalesce(new.raw_user_meta_data->>'role', '');
  if v_role_text in ('client','provider','admin','superadmin','finance','support','moderator') then
    v_role := v_role_text::user_role;
  else
    v_role := 'client'::user_role;
  end if;

  v_sem_email := lower(coalesce(new.raw_user_meta_data->>'sem_email', '')) in ('true', '1', 'yes');
  v_phone := public.normalizar_telemovel(new.raw_user_meta_data->>'phone');

  v_name := coalesce(
    nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''),
    v_phone,
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Utilizador'
  );

  v_email := case
    when v_sem_email or public.email_e_sem_email(new.email) then null
    when new.email is null then null
    when exists (select 1 from public.profiles p where p.email = new.email) then null
    else new.email
  end;

  insert into public.profiles (id, full_name, email, phone, role)
  values (new.id, v_name, v_email, v_phone, v_role)
  on conflict (id) do nothing;

  return new;
end $$;

revoke all on function public.trg_auth_user_profile() from public, anon, authenticated;

drop trigger if exists trg_auth_user_profile on auth.users;
create trigger trg_auth_user_profile
  after insert on auth.users
  for each row execute function public.trg_auth_user_profile();

-- Login por telemóvel: devolve o e-mail real ou o e-mail sintético do Auth.
create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_identifier text := lower(btrim(coalesce(p_identifier, '')));
  v_phone text := public.normalizar_telemovel(p_identifier);
  v_email text;
begin
  if v_identifier = '' then
    return null;
  end if;

  select case
      when p.email is null or public.email_e_sem_email(p.email) then
        case
          when p.phone_login is not null
            then 'tel-' || replace(p.phone_login, '+', '') || '@sememail.buedemestres.com'
          else null
        end
      else p.email
    end
    into v_email
    from public.profiles p
   where lower(p.email) = v_identifier
      or (v_phone is not null and p.phone_login = v_phone)
      or lower(p.full_name) = v_identifier
      or lower(split_part(p.email, '@', 1)) = v_identifier
   order by case
      when lower(p.email) = v_identifier then 0
      when v_phone is not null and p.phone_login = v_phone then 1
      when lower(p.full_name) = v_identifier then 2
      else 3
    end
   limit 1;

  return v_email;
end $$;

revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;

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
  v_phone text;
  v_sem_email boolean;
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

  v_sem_email := lower(coalesce(v_user.raw_user_meta_data->>'sem_email', '')) in ('true', '1', 'yes');
  v_phone := public.normalizar_telemovel(v_user.raw_user_meta_data->>'phone');

  v_name := coalesce(
    nullif(btrim(coalesce(p_full_name, '')), ''),
    nullif(btrim(coalesce(v_user.raw_user_meta_data->>'full_name', '')), ''),
    v_phone,
    nullif(split_part(coalesce(v_user.email, ''), '@', 1), ''),
    'Mestre'
  );

  v_email := case
    when v_sem_email or public.email_e_sem_email(v_user.email) then null
    when v_user.email is null then null
    when exists (
      select 1 from public.profiles p
       where p.email = v_user.email and p.id <> auth.uid()
    ) then null
    else v_user.email
  end;

  insert into public.profiles (id, full_name, email, phone, role)
  values (auth.uid(), v_name, v_email, v_phone, 'provider'::user_role)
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
