-- 0294: eliminação de conta pelo próprio utilizador (requisito Google Play / App Store)
--
-- Chamada apenas pelo servidor (/api/account/delete) depois de validar a sessão.
-- Remove os dados pessoais e o acesso, mas mantém o histórico financeiro
-- (jobs, pagamentos, comissões) anonimizado, por obrigação legal/fiscal.
-- Recusa a eliminação se existir um trabalho em curso.

create or replace function public.delete_user_account(p_profile uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.profiles where id = p_profile and is_active) then
    return 'not_found';
  end if;

  if exists (
    select 1 from public.jobs
     where (client_id = p_profile or provider_id = p_profile)
       and status::text not in ('completed', 'cancelled', 'expired', 'disputed')
  ) then
    return 'active_job';
  end if;

  -- Acesso: login móvel (Supabase Auth) e login web
  update auth.users
     set banned_until = now() + interval '100 years',
         email = 'deleted+' || id::text || '@invalid.local',
         phone = null,
         raw_user_meta_data = '{}'::jsonb
   where id = p_profile;
  delete from auth.refresh_tokens where user_id::text = p_profile::text;
  delete from auth.sessions where user_id = p_profile;
  delete from public.user_passwords where profile_id = p_profile;

  -- Perfil profissional deixa de aparecer e de receber pedidos
  update public.provider_profiles
     set is_published = false,
         is_available = false,
         whatsapp = null,
         address = null,
         lat = null,
         lng = null,
         bio = null,
         updated_at = now()
   where profile_id = p_profile;

  update public.provider_presence
     set is_online = false,
         active_job_id = null,
         location = null,
         updated_at = now()
   where provider_id = p_profile;

  delete from public.push_subscriptions where profile_id = p_profile;
  delete from public.notifications where profile_id = p_profile;
  delete from public.favorites where client_id = p_profile or provider_id = p_profile;
  delete from public.request_offers where provider_id = p_profile;

  -- Dados pessoais do perfil
  update public.profiles
     set is_active = false,
         email = 'deleted+' || id::text || '@invalid.local',
         full_name = 'Conta eliminada',
         phone = null,
         avatar_url = null,
         updated_at = now()
   where id = p_profile;

  insert into public.audit_logs(actor_id, action, entity, entity_id, meta)
  values (p_profile, 'account_deleted', 'profiles', p_profile::text, '{}'::jsonb);

  return 'deleted';
end;
$$;

revoke all on function public.delete_user_account(uuid) from public, anon, authenticated;
