-- 0272: a expiração de acesso temporário só é chamada pelo cron com service role.
-- O create or replace original deixou execute implícito para PUBLIC/anon.

revoke all on function public.expire_temporary_provider_access() from anon;
revoke all on function public.expire_temporary_provider_access() from authenticated;
revoke all on function public.expire_temporary_provider_access() from public;
