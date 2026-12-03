-- 0290: confirmar automaticamente novos registos.
-- O envio de e-mail do Supabase Auth não está a ser concluído pelos
-- utilizadores e deixava contas criadas sem sessão. O piloto passa a
-- confirmar o e-mail no momento do registo.

create or replace function public.trg_auth_user_sem_email_confirmado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end $$;

drop trigger if exists trg_auth_user_sem_email_confirmado on auth.users;
create trigger trg_auth_user_sem_email_confirmado
  before insert on auth.users
  for each row execute function public.trg_auth_user_sem_email_confirmado();

update auth.users
   set email_confirmed_at = now()
 where email_confirmed_at is null
   and (banned_until is null or banned_until <= now());
