-- 0305 — Pedidos "a procurar mestre" sem resposta ficavam abertos para sempre.
--
-- A distribuição de ofertas só procura mestres nas primeiras 2 h do pedido
-- (dispatch_open_request_offers). Depois disso o pedido ficava 'open' sem
-- fim, a contar para o limite de pedidos activos do cliente. Agora fecha às
-- 2 h sem mestre e o cliente é avisado para tentar de novo.

create or replace function public.expire_unmatched_requests()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req record;
  v_n int := 0;
begin
  for v_req in
    select r.id, r.client_id
      from service_requests r
     where r.status = 'open'
       and r.created_at < now() - interval '2 hours'
       and not exists (
         select 1 from jobs j
          where j.request_id = r.id and j.status not in ('cancelled','completed')
       )
     for update of r skip locked
  loop
    update service_requests
       set status = 'cancelled', target_provider_id = null, updated_at = now()
     where id = v_req.id;

    update request_offers
       set status = 'expired', responded_at = coalesce(responded_at, now())
     where request_id = v_req.id and status in ('sent','viewed');

    insert into notifications(profile_id, type, title, body, data)
    values (
      v_req.client_id, 'request_expired', 'Nenhum mestre disponível',
      'Não encontrámos um mestre disponível para o teu pedido nas últimas 2 horas. Podes fazer um novo pedido.',
      jsonb_build_object('request_id', v_req.id)
    );
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke execute on function public.expire_unmatched_requests() from public, anon, authenticated;

select cron.unschedule('expire-unmatched-requests')
 where exists (select 1 from cron.job where jobname = 'expire-unmatched-requests');
select cron.schedule('expire-unmatched-requests', '*/5 * * * *', 'select expire_unmatched_requests()');
