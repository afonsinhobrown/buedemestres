-- 0298: a versão de 1 argumento de resolve_login_email (builds antigos nas lojas)
-- corre como anon e não tem permissão para normalizar_telemovel. Normaliza o
-- número aqui dentro; continua sem consultar contas.

create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_digitos text := regexp_replace(coalesce(p_identifier, ''), '\D', '', 'g');
begin
  if length(v_digitos) = 12 and left(v_digitos, 3) = '258' then
    v_digitos := substr(v_digitos, 4);
  elsif length(v_digitos) = 10 and left(v_digitos, 1) = '0' then
    v_digitos := substr(v_digitos, 2);
  end if;

  if v_digitos !~ '^8[0-9]{8}$' then
    return null;
  end if;

  return 'tel-258' || v_digitos || '@sememail.buedemestres.com';
end $$;

revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;
