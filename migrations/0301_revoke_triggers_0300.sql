-- 0301: as funções de trigger da 0300 não devem ser executáveis como RPC.
revoke execute on function public.trg_jobs_payment_required() from public, anon, authenticated;
revoke execute on function public.trg_jobs_off_platform_suspicion() from public, anon, authenticated;
revoke execute on function public.trg_service_requests_pricing() from public, anon;
revoke execute on function public.trg_job_price_proposals_immutable() from public, anon;
