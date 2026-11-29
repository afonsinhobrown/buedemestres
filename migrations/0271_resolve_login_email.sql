-- 0271: resolver identificador de login (e-mail ou nome de utilizador) para e-mail canónico
--
-- As apps Expo chamam supabase.auth.signInWithPassword, que só aceita e-mail.
-- O login web aceita também o nome curto (full_name / parte local do e-mail).
-- Esta RPC expõe a mesma regra às apps, sem permitir leitura livre de profiles.

create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_identifier text := lower(btrim(coalesce(p_identifier, '')));
  v_email text;
begin
  if v_identifier = '' then
    return null;
  end if;

  select p.email
    into v_email
    from public.profiles p
   where lower(p.email) = v_identifier
      or lower(p.full_name) = v_identifier
      or lower(split_part(p.email, '@', 1)) = v_identifier
   order by case
       when lower(p.email) = v_identifier then 0
       when lower(p.full_name) = v_identifier then 1
       else 2
     end
   limit 1;

  return v_email;
end;
$$;

revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;
