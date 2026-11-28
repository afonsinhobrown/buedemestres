-- 0266: corrigir inserção de notificações e upsert de push subscriptions
--
-- A policy anterior referenciava `notifications.profile_id` dentro de um
-- subquery em WITH CHECK; na prática o Postgres não a avaliava como esperado.
-- Passa a usar uma função SECURITY DEFINER com o profile_id como argumento.
--
-- O upsert de push_subscriptions usa ON CONFLICT (profile_id, platform), mas
-- não existia esse índice único.

create or replace function public.can_notify_profile(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_profile = auth.uid()
      or public.is_staff()
      or exists (
        select 1
          from jobs j
         where (j.client_id = auth.uid() and j.provider_id = p_profile)
            or (j.provider_id = auth.uid() and j.client_id = p_profile)
      );
$$;

revoke all on function public.can_notify_profile(uuid) from anon, authenticated, public;
grant execute on function public.can_notify_profile(uuid) to authenticated, service_role;

drop policy if exists secure_notifications_insert_related on public.notifications;
create policy secure_notifications_insert_related on public.notifications
  for insert to authenticated
  with check (public.can_notify_profile(profile_id));

-- Deduplicar antes de criar o índice único (mantém uma subscrição por plataforma).
delete from public.push_subscriptions a
 using public.push_subscriptions b
 where a.ctid < b.ctid
   and a.profile_id = b.profile_id
   and a.platform = b.platform;

create unique index if not exists push_subscriptions_profile_platform_key
  on public.push_subscriptions (profile_id, platform);
