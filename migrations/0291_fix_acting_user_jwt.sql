-- 0291: acting_user() compatível com o JWT atual do Supabase/PostgREST.
-- A função anterior só lia request.jwt.claim.sub, que já não é preenchido em
-- todos os pedidos. Isso fazia current_profile_is_active() devolver false e as
-- políticas restritivas bloquearem inserts legítimos.

create or replace function public.acting_user()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  with actor as (
    select coalesce(
      auth.uid(),
      nullif(current_setting('request.jwt.claim.sub', true), '')::uuid,
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid
    ) as id
  )
  select a.id
    from actor a
   where a.id is not null
     and exists (select 1 from public.profiles p where p.id = a.id and p.is_active)
$$;
