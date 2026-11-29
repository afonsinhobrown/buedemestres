-- 0280: fechar grants deixados por 0278.
-- Funções SECURITY DEFINER criadas com execute implícito para public não podem
-- ser chamadas por anon. As duas funções de leitura continuam disponíveis para
-- utilizadores autenticados; as de trigger não precisam de execute.

revoke all on function provider_has_active_paid_plan(uuid) from public, anon, authenticated;
revoke all on function provider_can_take_request(uuid, uuid) from public, anon, authenticated;
revoke all on function trg_job_price_proposals_guard() from public, anon, authenticated;
revoke all on function trg_jobs_initial_turn() from public, anon, authenticated;
revoke all on function trg_jobs_price_guard() from public, anon, authenticated;
revoke all on function trg_jobs_touch_activity() from public, anon, authenticated;
revoke all on function trg_request_offers_single_winner() from public, anon, authenticated;
revoke all on function trg_service_requests_accept_guard() from public, anon, authenticated;

grant execute on function provider_has_active_paid_plan(uuid) to authenticated;
grant execute on function provider_can_take_request(uuid, uuid) to authenticated;
