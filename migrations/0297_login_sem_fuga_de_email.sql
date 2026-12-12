-- 0297: o login das apps deixa de revelar e-mails a quem não sabe a senha
--
-- Antes: resolve_login_email(p_identifier) estava aberta a anon e devolvia o
-- e-mail de qualquer conta a partir do nome completo, da parte local do e-mail
-- ou do telemóvel. Qualquer pessoa podia recolher e-mails de clientes/mestres.
--
-- Agora:
--  * resolve_login_email(p_identifier, p_password) só devolve o e-mail de login
--    (auth.users.email) quando a senha bate certo com a conta. Falhas ficam em
--    login_attempts; 5 falhas/15 min por identificador ou 30/15 min por IP
--    bloqueiam a resolução (a RPC não pode servir para adivinhar senhas).
--  * resolve_login_email(p_identifier), usada pelos builds já nas lojas, deixa
--    de consultar contas: só converte um telemóvel no e-mail sintético
--    tel-258...@sememail.buedemestres.com, que é calculável a partir do próprio
--    número. Login por e-mail e por telemóvel (contas sem e-mail) continuam a
--    funcionar nesses builds; login por nome curto passa a precisar do build novo.
--  * Funções de trigger SECURITY DEFINER deixam de ser executáveis por
--    anon/authenticated (não fazem sentido como RPC).

create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_phone text := public.normalizar_telemovel(p_identifier);
begin
  if v_phone is null then
    return null;
  end if;
  return 'tel-' || replace(v_phone, '+', '') || '@sememail.buedemestres.com';
end $$;

revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;

create or replace function public.resolve_login_email(p_identifier text, p_password text)
returns text
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_identifier text := lower(btrim(coalesce(p_identifier, '')));
  v_phone text := public.normalizar_telemovel(p_identifier);
  v_key text;
  v_ip text;
  v_headers json;
  v_email text;
  r record;
begin
  if v_identifier = '' or coalesce(p_password, '') = '' then
    return null;
  end if;

  v_key := 'rpc:' || coalesce(v_phone, v_identifier);

  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;
  v_ip := nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '');

  if (select count(*) from public.login_attempts a
       where lower(a.email) = v_key and not a.success
         and a.created_at > now() - interval '15 minutes') >= 5
     or (v_ip is not null and (select count(*) from public.login_attempts a
       where a.ip = v_ip and a.email like 'rpc:%' and not a.success
         and a.created_at > now() - interval '15 minutes') >= 30) then
    return null;
  end if;

  for r in
    select u.email as auth_email, u.encrypted_password
      from public.profiles p
      join auth.users u on u.id = p.id
     where lower(p.email) = v_identifier
        or lower(u.email) = v_identifier
        or (v_phone is not null and p.phone_login = v_phone)
        or lower(p.full_name) = v_identifier
        or lower(split_part(p.email, '@', 1)) = v_identifier
     order by case
         when lower(u.email) = v_identifier or lower(p.email) = v_identifier then 0
         when v_phone is not null and p.phone_login = v_phone then 1
         when lower(p.full_name) = v_identifier then 2
         else 3
       end
     limit 5
  loop
    if r.encrypted_password is not null
       and r.encrypted_password <> ''
       and extensions.crypt(p_password, r.encrypted_password) = r.encrypted_password then
      v_email := lower(r.auth_email);
      exit;
    end if;
  end loop;

  if v_email is null then
    insert into public.login_attempts(email, ip, success) values (v_key, v_ip, false);
  end if;

  return v_email;
end $$;

revoke all on function public.resolve_login_email(text, text) from public;
grant execute on function public.resolve_login_email(text, text) to anon, authenticated;

-- Funções de trigger: nunca devem ser chamadas como RPC.
revoke execute on function public.trg_profiles_phone_login() from public, anon, authenticated;
revoke execute on function public.trg_auth_user_sem_email_confirmado() from public, anon, authenticated;
revoke execute on function public.trg_provider_presence_default_online() from public, anon, authenticated;
