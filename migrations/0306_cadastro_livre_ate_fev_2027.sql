-- 0306 — Período grátis dos mestres (até ao último dia de Fev 2027).
--
-- Decisão do Afonso: até 28 Fev 2027 os mestres aceitam pedidos sem o
-- cadastro completo e não lhes é descontado nada (nem comissão, nem multas).
-- Recebem um lembrete diário para completar o cadastro e enviar os documentos
-- em falta ("Completar agora" / "Completar depois"). A partir de 1 Mar 2027
-- (app_settings.master_fees_free_until) o cadastro volta a ser obrigatório
-- para aceitar, sem intervenção.

create or replace function public.provider_registration_required()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select not public.master_fees_waived() $$;

grant execute on function public.provider_registration_required() to authenticated;

create or replace function public.trg_jobs_registration_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_actor uuid := acting_user();
begin
  if v_actor is not null and v_actor = new.provider_id
     and provider_registration_required()
     and not provider_registration_complete(new.provider_id) then
    raise exception 'registration_incomplete';
  end if;
  return new;
end $function$;

create or replace function public.trg_service_requests_accept_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_actor uuid;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    v_actor := acting_user();
    if v_actor is not null and v_actor = new.target_provider_id then
      if provider_registration_required() and not provider_registration_complete(v_actor) then
        raise exception 'registration_incomplete';
      end if;
      if not provider_can_take_request(v_actor, new.id) then
        raise exception 'wallet_cannot_cover_commission';
      end if;
    end if;
  end if;
  return new;
end $function$;

create or replace function public.charge_master_fine(p_provider uuid, p_job uuid, p_kind text, p_amount numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_bal numeric; v_take numeric; v_debt numeric;
begin
  if p_amount is null or p_amount <= 0 then return 0; end if;
  -- Período grátis (até ao fim de Fev 2027): não se desconta nada ao mestre.
  if master_fees_waived() then return 0; end if;

  insert into wallets(profile_id) values (p_provider) on conflict (profile_id) do nothing;

  select balance into v_bal from wallets where profile_id = p_provider for update;
  v_take := least(greatest(coalesce(v_bal, 0), 0), p_amount);
  v_debt := p_amount - v_take;

  if v_take > 0 then
    update wallets set balance = balance - v_take, updated_at = now()
     where profile_id = p_provider;

    insert into wallet_transactions(
      profile_id, type, amount, balance_after, description, meta
    ) values (
      p_provider, 'fine', -v_take, v_bal - v_take,
      case p_kind
        when 'cancelamento_apos_deslocacao' then 'Multa por cancelamento após deslocação'
        when 'pedido_abandonado' then 'Multa por pedido pago abandonado'
        else 'Multa da plataforma'
      end,
      jsonb_build_object('job_id', p_job, 'kind', p_kind, 'amount', p_amount, 'bucket', 'operation')
    );

    insert into platform_revenue(kind, amount, job_id, profile_id)
    values ('fine', v_take, p_job, p_provider);
  end if;

  if v_debt > 0 then
    update wallets set platform_debt = platform_debt + v_debt, updated_at = now()
     where profile_id = p_provider;

    insert into wallet_transactions(
      profile_id, type, amount, balance_after, description, meta
    ) values (
      p_provider, 'fine', 0, v_bal - v_take,
      'Multa em dívida — carrega saldo para voltar a operar',
      jsonb_build_object('job_id', p_job, 'kind', p_kind, 'debt', v_debt, 'bucket', 'operation')
    );
  end if;

  return v_take;
end $function$;

create or replace function public.provider_registration_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor uuid := acting_user();
  v_pp provider_profiles;
  v_docs text;
begin
  if v_actor is null then raise exception 'authentication_required'; end if;
  select * into v_pp from provider_profiles where profile_id = v_actor;
  if not found then
    return jsonb_build_object('personal', false, 'services', false, 'documents', false,
                              'documents_status', 'none',
                              'complete', not provider_registration_required(),
                              'registration_complete', false,
                              'required', provider_registration_required(),
                              'required_from', app_setting_text('master_fees_free_until', ''));
  end if;

  select v.status::text into v_docs
    from verification_documents v
   where v.provider_id = v_actor
   order by (v.status in ('approved', 'pending')) desc, v.created_at desc
   limit 1;

  return jsonb_build_object(
    'personal', v_pp.personal_data_at is not null,
    'services', v_pp.services_confirmed_at is not null
                and exists (select 1 from provider_categories pc where pc.provider_id = v_actor),
    'documents', coalesce(v_docs, 'none') in ('pending', 'approved'),
    'documents_status', coalesce(v_docs, 'none'),
    'complete', provider_registration_complete(v_actor) or not provider_registration_required(),
    'registration_complete', provider_registration_complete(v_actor),
    'required', provider_registration_required(),
    'required_from', app_setting_text('master_fees_free_until', '')
  );
end $function$;


-- Lembrete diário do cadastro (vai também por push).
create or replace function public.notify_incomplete_registrations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_falta text[];
  v_n int := 0;
  v_ate text;
begin
  v_ate := case when provider_registration_required() then null
                else to_char((nullif(app_setting_text('master_fees_free_until',''),'')::timestamptz
                              - interval '1 day') at time zone 'Africa/Maputo', 'DD/MM/YYYY') end;
  for v_row in
    select pp.profile_id,
           pp.personal_data_at is not null as dados,
           pp.services_confirmed_at is not null
             and exists (select 1 from provider_categories pc where pc.provider_id = pp.profile_id) as servicos,
           exists (select 1 from verification_documents v
                    where v.provider_id = pp.profile_id and v.status in ('pending','approved')) as docs
      from provider_profiles pp
      join profiles p on p.id = pp.profile_id
     where p.is_active
       and p.role = 'provider'
       and not provider_registration_complete(pp.profile_id)
       and not exists (
         select 1 from notifications n
          where n.profile_id = pp.profile_id
            and n.type = 'registration_reminder'
            and n.created_at > now() - interval '20 hours'
       )
  loop
    v_falta := array_remove(array[
      case when not v_row.dados then 'dados pessoais' end,
      case when not v_row.servicos then 'serviços que prestas' end,
      case when not v_row.docs then 'documentos (BI e selfie)' end
    ], null);

    insert into notifications(profile_id, type, title, body, data)
    values (
      v_row.profile_id, 'registration_reminder', 'Completa o teu cadastro',
      'Falta: ' || array_to_string(v_falta, ', ') || '.'
        || case when v_ate is not null
             then ' Até ' || v_ate || ' podes aceitar pedidos sem o cadastro completo; depois disso passa a ser obrigatório.'
             else ' Sem o cadastro completo não podes aceitar pedidos.' end,
      jsonb_build_object('url', '/cadastro', 'route', '/cadastro', 'missing', to_jsonb(v_falta),
                         'actions', jsonb_build_array('Completar agora', 'Completar depois'))
    );
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke execute on function public.notify_incomplete_registrations() from public, anon, authenticated;

-- Todos os dias às 9h de Maputo (07:00 UTC).
select cron.unschedule('registration-reminder')
 where exists (select 1 from cron.job where jobname = 'registration-reminder');
select cron.schedule('registration-reminder', '0 7 * * *', 'select notify_incomplete_registrations()');
