-- 0304 — Encontrado na simulação ponta a ponta (12 Dez 2026).
--
-- 1) Um serviço em disputa (denúncia do cliente, desistência do mestre,
--    serviço parado) podia ser movido pelo mestre para "à espera de
--    confirmação" — e o cliente podia depois libertar o pagamento. Agora só a
--    equipa (servidor, sem JWT de utilizador) muda o estado de um job em
--    disputa.
-- 2) Quando o cliente recusa a proposta (app: job cancelado com
--    cancel_reason='rejeitado_cliente'), o pedido ficava preso em
--    "price_proposed". Agora o pedido é cancelado também.

create or replace function public.trg_jobs_disputed_lock()
returns trigger
language plpgsql
set search_path = public
as $$
declare v_actor uuid := acting_user();
begin
  if old.status = 'disputed'
     and new.status is distinct from old.status
     and v_actor is not null
     and v_actor in (old.client_id, old.provider_id) then
    raise exception 'job_disputed: o serviço está em análise pela equipa de apoio';
  end if;
  return new;
end $$;

drop trigger if exists jobs_disputed_lock on public.jobs;
create trigger jobs_disputed_lock
  before update of status on public.jobs
  for each row execute function public.trg_jobs_disputed_lock();

create or replace function public.trg_jobs_refusal_closes_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'cancelled'
     and old.status is distinct from 'cancelled'
     and new.cancel_reason = 'rejeitado_cliente'
     and new.request_id is not null then
    update service_requests
       set status = 'cancelled', target_provider_id = null, updated_at = now()
     where id = new.request_id
       and status in ('accepted','price_proposed','puxado','in_negotiation');
    update provider_presence set active_job_id = null where active_job_id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists jobs_refusal_closes_request on public.jobs;
create trigger jobs_refusal_closes_request
  after update of status on public.jobs
  for each row execute function public.trg_jobs_refusal_closes_request();

revoke execute on function public.trg_jobs_disputed_lock() from public, anon, authenticated;
revoke execute on function public.trg_jobs_refusal_closes_request() from public, anon, authenticated;
