-- 0307 — provider_registration_required (0306) só para utilizadores autenticados.
revoke execute on function public.provider_registration_required() from public, anon;
grant execute on function public.provider_registration_required() to authenticated;
