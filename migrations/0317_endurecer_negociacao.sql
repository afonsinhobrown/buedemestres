-- 0317: endurecer a máquina de estados da negociação
--
-- 1. Trigger de propostas passa a bloquear a linha do job (for update) para
--    serializar propostas concorrentes e sincroniza jobs.price_estimate_min
--    com a última contra-proposta do cliente (ou limpa quando o mestre propõe).
-- 2. set_negotiation_turn deixa de permitir passar o turno ao cliente sem uma
--    proposta do mestre ser a mais recente (e vice-versa) — evita que uma
--    "aceitação" falhada deixe o cliente a pagar um preço antigo.
-- 3. close_negotiation já não marca como 'acordado' um job cancelado.

create or replace function public.trg_job_price_proposals_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_job jobs;
  v_actor uuid;
  v_next text;
  v_rounds smallint;
  v_max smallint;
begin
  select j.* into v_job
    from jobs j where j.id = new.job_id or j.request_id = new.job_id
   order by case when j.id = new.job_id then 0 else 1 end
   limit 1
   for update;

  if not found then return new; end if;
  v_actor := acting_user();
  if v_actor is null then return new; end if;

  -- Só a criação de uma proposta mexe no turno; mudanças de estado não.
  if tg_op = 'UPDATE' then return new; end if;

  if v_actor = v_job.provider_id then
    if coalesce(v_job.turn_owner, '') <> 'provider' then
      raise exception 'not_your_turn';
    end if;
    perform assert_plan_for_price(v_job.provider_id, v_job.request_id, new.amount);
    v_next := 'client';
  elsif v_actor = v_job.client_id then
    if coalesce(v_job.turn_owner, '') <> 'client' then
      raise exception 'not_your_turn';
    end if;
    select negotiation_rounds, negotiation_max_rounds(v_job.id)
      into v_rounds, v_max
      from jobs where id = v_job.id;
    if coalesce(v_rounds, 0) >= coalesce(v_max, 3) then
      raise exception 'max_rounds_reached';
    end if;
    v_next := 'provider';
  else
    raise exception 'not_a_participant';
  end if;

  update jobs
     set turn_owner = v_next,
         negotiation_state = case v_next when 'client' then 'aguardando_cliente' else 'aguardando_mestre' end,
         turn_expires_at = now() + interval '5 minutes',
         negotiation_rounds = coalesce(negotiation_rounds, 0) + case when v_next = 'provider' then 1 else 0 end,
         last_activity_at = now(),
         status = (case v_next when 'client' then 'price_proposed' else 'puxado' end)::job_status,
         price_proposed = case when v_next = 'client' then new.amount else price_proposed end,
         price_estimate_min = case when v_next = 'provider' then new.amount else null end,
         updated_at = now()
   where id = v_job.id;

  if v_job.request_id is not null then
    update service_requests
       set status = (case v_next when 'client' then 'price_proposed' else 'puxado' end)::request_status,
           updated_at = now()
     where id = v_job.request_id;
  end if;

  return new;
end $$;

create or replace function public.set_negotiation_turn(p_job uuid, p_owner text, p_is_counter boolean DEFAULT false)
returns void
language plpgsql
security definer
set search_path TO 'public'
as $$
declare
  v_job jobs;
  v_actor uuid;
  v_rounds smallint;
  v_max smallint;
  v_latest_by uuid;
begin
  if p_owner not in ('client','provider') then raise exception 'invalid_owner'; end if;

  select * into v_job from jobs where id = p_job for update;
  if not found then return; end if;
  v_actor := acting_user();

  -- Chamadas de servidor (webhooks/cron) podem encerrar/libertar turnos.
  if v_actor is not null
     and v_job.negotiation_state not in ('acordado','expirado_mestre','expirado_cliente','pagamento_em_curso') then
    if coalesce(v_job.turn_owner, '') = '' then
      raise exception 'no_active_turn';
    end if;
    if (v_job.turn_owner = 'provider' and v_actor <> v_job.provider_id)
       or (v_job.turn_owner = 'client' and v_actor <> v_job.client_id) then
      if p_owner <> v_job.turn_owner then
        raise exception 'not_your_turn';
      end if;
    end if;

    -- Não se passa o turno sem uma proposta da parte que está a passar.
    select pp.proposed_by into v_latest_by
      from job_price_proposals pp
     where pp.job_id = v_job.id or pp.job_id = v_job.request_id
     order by pp.created_at desc
     limit 1;

    if p_owner = 'client' and v_actor = v_job.provider_id
       and v_latest_by is distinct from v_job.provider_id then
      raise exception 'proposal_required';
    end if;
    if p_owner = 'provider' and v_actor = v_job.client_id
       and v_latest_by is distinct from v_job.client_id then
      raise exception 'proposal_required';
    end if;
  end if;

  -- A app antiga volta a chamar depois da transição feita pelo trigger:
  -- nesse caso é um no-op seguro.
  if v_job.turn_owner = p_owner then
    return;
  end if;

  if p_is_counter then
    select negotiation_rounds, negotiation_max_rounds(p_job) into v_rounds, v_max
      from jobs where id = p_job;
    if coalesce(v_rounds, 0) >= coalesce(v_max, 3) then
      raise exception 'max_rounds_reached';
    end if;
  end if;

  update jobs
     set turn_owner = p_owner,
         turn_expires_at = now() + interval '5 minutes',
         negotiation_state = case p_owner when 'client' then 'aguardando_cliente' else 'aguardando_mestre' end,
         negotiation_rounds = coalesce(negotiation_rounds, 0) + case when p_is_counter then 1 else 0 end,
         last_activity_at = now(),
         updated_at = now()
   where id = p_job;
end $$;

create or replace function public.close_negotiation(p_job uuid)
returns void
language plpgsql
security definer
set search_path TO 'public'
as $$
begin
  update jobs
     set negotiation_state = case
           when status in ('cancelled','expired') then coalesce(negotiation_state, 'rejeitado_cliente')
           else 'acordado'
         end,
         turn_owner = null,
         turn_expires_at = null,
         last_activity_at = now(),
         updated_at = now()
   where id = p_job;
end $$;
