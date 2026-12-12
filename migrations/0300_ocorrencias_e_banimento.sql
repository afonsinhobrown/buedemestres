-- 0300: ocorrências, banimento por pagamento fora da plataforma e desistência do mestre
--
--  * job_incidents: denúncias do cliente ou do mestre sobre um serviço
--    (pagamento por fora, mestre desistiu depois do diagnóstico, não apareceu,
--    cliente ausente, comportamento, ...) e suspeitas detectadas pelo sistema.
--  * account_bans + ban_profile/unban_profile: banimento completo (login
--    bloqueado nas apps e na web, sessões revogadas, mestre despublicado).
--  * resolve_job_incident: a equipa confirma e bane ambos / só o denunciado,
--    ou arquiva.
--  * provider_withdraw_job: o mestre informa que não vai fazer o serviço.
--    Antes de chegar: reembolso total ao cliente + multa. Depois de chegar
--    (diagnóstico feito): pagamento fica retido em disputa e a equipa decide.
--  * Mestre não pode avançar o serviço (a caminho / chegou / iniciar /
--    terminar) sem pagamento retido na plataforma.
--  * Suspeita automática: o mesmo cliente e mestre com 2+ serviços
--    cancelados sem pagamento em 30 dias.

-- ── Tabelas ──────────────────────────────────────────────────────────────
create table if not exists public.job_incidents (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id) on delete set null,
  request_id uuid references public.service_requests(id) on delete set null,
  reporter_id uuid references public.profiles(id) on delete set null,
  reporter_role text not null check (reporter_role in ('client', 'provider', 'system')),
  target_id uuid references public.profiles(id) on delete set null,
  other_party_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in (
    'off_platform_payment',     -- pediu/aceitou pagamento por fora
    'suspected_off_platform',   -- detectado pelo sistema
    'provider_withdrew',        -- mestre desistiu (pelo próprio mestre)
    'provider_abandoned',       -- cliente: mestre não fez o serviço depois do diagnóstico
    'provider_no_show',         -- cliente: mestre não apareceu
    'identity_mismatch',        -- cliente: mestre diferente do atribuído
    'client_no_show',           -- mestre: cliente ausente / não deixou trabalhar
    'client_refused_payment',   -- mestre: cliente recusou pagar pela app
    'abuse',
    'other'
  )),
  description text,
  status text not null default 'open' check (status in ('open', 'confirmed', 'dismissed', 'resolved')),
  resolution text,
  ticket_number bigint,
  resolved_by uuid references public.profiles(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists job_incidents_status_idx on public.job_incidents(status, created_at desc);
create index if not exists job_incidents_job_idx on public.job_incidents(job_id);
create index if not exists job_incidents_target_idx on public.job_incidents(target_id);

alter table public.job_incidents enable row level security;
revoke all on public.job_incidents from anon, authenticated, public;
grant select on public.job_incidents to authenticated;
grant all on public.job_incidents to service_role;

drop policy if exists job_incidents_select_reporter on public.job_incidents;
create policy job_incidents_select_reporter on public.job_incidents
  for select to authenticated using (reporter_id = auth.uid());

create table if not exists public.account_bans (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null,
  incident_id uuid references public.job_incidents(id) on delete set null,
  banned_by uuid references public.profiles(id),
  banned_at timestamptz not null default now(),
  lifted_by uuid references public.profiles(id),
  lifted_at timestamptz
);

create index if not exists account_bans_profile_idx on public.account_bans(profile_id, banned_at desc);

alter table public.account_bans enable row level security;
revoke all on public.account_bans from anon, authenticated, public;
grant all on public.account_bans to service_role;

-- ── Banimento ────────────────────────────────────────────────────────────
create or replace function public.ban_profile(
  p_profile uuid, p_reason text, p_incident uuid default null, p_by uuid default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  select role::text into v_role from profiles where id = p_profile;
  if v_role is null then raise exception 'profile_not_found'; end if;
  if v_role not in ('client', 'provider') then raise exception 'cannot_ban_staff'; end if;

  insert into account_bans(profile_id, reason, incident_id, banned_by)
  values (p_profile, p_reason, p_incident, p_by);

  update profiles set is_active = false, updated_at = now() where id = p_profile;
  update auth.users set banned_until = 'infinity' where id = p_profile;
  delete from auth.sessions where user_id = p_profile;
  update auth.refresh_tokens set revoked = true, updated_at = now() where user_id = p_profile::text;

  update provider_profiles set is_published = false, is_available = false where profile_id = p_profile;
  update provider_presence set is_online = false where provider_id = p_profile;
end $$;

create or replace function public.unban_profile(p_profile uuid, p_by uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update account_bans set lifted_at = now(), lifted_by = p_by
   where profile_id = p_profile and lifted_at is null;
  update profiles set is_active = true, updated_at = now() where id = p_profile;
  update auth.users set banned_until = null where id = p_profile;
end $$;

revoke all on function public.ban_profile(uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.unban_profile(uuid, uuid) from public, anon, authenticated;

-- ── Ticket de apoio para uma ocorrência ─────────────────────────────────
create or replace function public.open_incident_ticket(
  p_requester uuid, p_category text, p_subject text, p_description text,
  p_priority text, p_job uuid, p_provider uuid, p_request uuid
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare v_number bigint;
begin
  insert into tickets(
    requester_id, category_id, subject, description, status, priority, channel,
    related_job_id, related_provider_id, related_request_id,
    first_response_due, resolution_due
  )
  select p_requester, tc.id, p_subject, p_description, 'open'::ticket_status, p_priority::ticket_priority, 'app'::ticket_channel,
         p_job, p_provider, p_request,
         now() + make_interval(mins => tc.first_response_minutes),
         now() + make_interval(mins => tc.resolution_minutes)
    from ticket_categories tc
   where tc.slug = p_category
  returning number into v_number;
  return v_number;
end $$;

revoke all on function public.open_incident_ticket(uuid, text, text, text, text, uuid, uuid, uuid) from public, anon, authenticated;

-- ── Denúncia feita pelo cliente ou pelo mestre ──────────────────────────
create or replace function public.create_job_incident(
  p_reporter uuid, p_job uuid, p_kind text, p_description text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job jobs;
  v_role text;
  v_target uuid;
  v_existing job_incidents;
  v_incident uuid;
  v_ticket bigint;
  v_subject text;
  v_freeze boolean := false;
  v_company uuid;
begin
  select * into v_job from jobs where id = p_job or request_id = p_job
   order by case when id = p_job then 0 else 1 end limit 1;
  if not found then return jsonb_build_object('ok', false, 'error', 'job_not_found'); end if;

  if p_reporter = v_job.client_id then
    v_role := 'client'; v_target := v_job.provider_id;
    if p_kind not in ('off_platform_payment', 'provider_abandoned', 'provider_no_show',
                      'identity_mismatch', 'abuse', 'other') then
      return jsonb_build_object('ok', false, 'error', 'invalid_kind');
    end if;
  elsif p_reporter = v_job.provider_id then
    v_role := 'provider'; v_target := v_job.client_id;
    if p_kind not in ('off_platform_payment', 'client_no_show', 'client_refused_payment', 'abuse', 'other') then
      return jsonb_build_object('ok', false, 'error', 'invalid_kind');
    end if;
  else
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  if length(btrim(coalesce(p_description, ''))) < 10 then
    return jsonb_build_object('ok', false, 'error', 'description_too_short');
  end if;

  select * into v_existing from job_incidents
   where job_id = v_job.id and reporter_id = p_reporter and kind = p_kind and status = 'open'
   limit 1;
  if found then
    return jsonb_build_object('ok', true, 'incident_id', v_existing.id, 'ticket', v_existing.ticket_number, 'duplicate', true);
  end if;

  v_subject := case p_kind
    when 'off_platform_payment' then 'Pagamento fora da plataforma'
    when 'provider_abandoned' then 'Mestre não fez o serviço depois do diagnóstico'
    when 'provider_no_show' then 'Mestre não apareceu'
    when 'identity_mismatch' then 'Mestre diferente do atribuído'
    when 'client_no_show' then 'Cliente ausente / não deixou fazer o serviço'
    when 'client_refused_payment' then 'Cliente recusou pagar pela app'
    when 'abuse' then 'Comportamento abusivo'
    else 'Ocorrência no serviço'
  end;

  -- Problemas que afectam o serviço pago: o dinheiro fica retido até decisão.
  v_freeze := v_role = 'client'
    and p_kind in ('provider_abandoned', 'provider_no_show', 'identity_mismatch')
    and exists (select 1 from job_payments where job_id = v_job.id and status = 'held');

  v_ticket := open_incident_ticket(
    p_reporter,
    case when v_freeze or p_kind in ('provider_abandoned', 'provider_no_show') then 'disputa' else 'denuncia' end,
    v_subject, p_description,
    case when p_kind in ('off_platform_payment', 'provider_abandoned', 'provider_no_show', 'identity_mismatch')
         then 'urgent' else 'high' end,
    v_job.id, v_job.provider_id, v_job.request_id
  );

  insert into job_incidents(job_id, request_id, reporter_id, reporter_role, target_id, other_party_id,
                            kind, description, ticket_number)
  values (v_job.id, v_job.request_id, p_reporter, v_role, v_target, p_reporter,
          p_kind, btrim(p_description), v_ticket)
  returning id into v_incident;

  if v_freeze then
    update job_payments set status = 'disputed' where job_id = v_job.id and status = 'held';
    update job_addenda set status = 'disputed' where job_id = v_job.id and status = 'held';
    update jobs set status = 'disputed', updated_at = now() where id = v_job.id;
  end if;

  if p_kind = 'identity_mismatch' then
    select company_id into v_company from company_masters where provider_id = v_job.provider_id limit 1;
    insert into provider_penalties(provider_id, company_id, job_id, kind, reason)
    values (v_job.provider_id, v_company, v_job.id, 'identity_mismatch', btrim(p_description));
  end if;

  perform notify_user(
    v_target, 'incident_reported', 'Ocorrência registada',
    case when p_kind = 'off_platform_payment'
         then 'Foi reportado um pedido de pagamento fora da plataforma neste serviço. Pagamentos por fora levam ao banimento das contas. A equipa vai analisar.'
         else 'Foi registada uma ocorrência sobre este serviço. A equipa de apoio vai analisar e pode contactar-te.' end,
    jsonb_build_object('job_id', v_job.id, 'incident_id', v_incident, 'ticket', v_ticket)
  );
  perform notify_user(
    p_reporter, 'incident_received', 'Recebemos a tua denúncia',
    case when v_freeze
         then 'O pagamento ficou retido até a equipa decidir. Vais ser notificado da decisão.'
         else 'A equipa de apoio vai analisar e informar-te da decisão.' end,
    jsonb_build_object('job_id', v_job.id, 'incident_id', v_incident, 'ticket', v_ticket)
  );

  return jsonb_build_object('ok', true, 'incident_id', v_incident, 'ticket', v_ticket, 'payment_frozen', v_freeze);
end $$;

revoke all on function public.create_job_incident(uuid, uuid, text, text) from public, anon, authenticated;

-- ── Mestre informa que não vai fazer o serviço ──────────────────────────
create or replace function public.provider_withdraw_job(
  p_actor uuid, p_job uuid, p_reason text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job jobs;
  v_pay job_payments;
  v_result jsonb;
  v_ticket bigint;
  v_incident uuid;
  v_fee numeric;
begin
  select * into v_job from jobs where id = p_job or request_id = p_job
   order by case when id = p_job then 0 else 1 end limit 1
   for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'job_not_found'); end if;
  if v_job.provider_id <> p_actor then return jsonb_build_object('ok', false, 'error', 'forbidden'); end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 then
    return jsonb_build_object('ok', false, 'error', 'description_too_short');
  end if;
  if v_job.status not in ('price_agreed', 'en_route', 'arrived', 'in_service', 'in_progress') then
    return jsonb_build_object('ok', false, 'error', 'cannot_withdraw', 'status', v_job.status);
  end if;

  select * into v_pay from job_payments where job_id = v_job.id;
  if not found or v_pay.status <> 'held' then
    return jsonb_build_object('ok', false, 'error', 'payment_not_held');
  end if;

  if v_job.status in ('price_agreed', 'en_route') then
    -- Ainda não chegou: o cliente recebe tudo de volta e o mestre leva multa.
    v_result := finalize_job_cancellation(v_job.id, 'desistencia_mestre', 'paysuite', true, 'desistencia_mestre');

    insert into job_incidents(job_id, request_id, reporter_id, reporter_role, target_id, other_party_id,
                              kind, description, status, resolution, resolved_at)
    values (v_job.id, v_job.request_id, p_actor, 'provider', p_actor, v_job.client_id,
            'provider_withdrew', btrim(p_reason), 'resolved',
            'Automático: reembolso total ao cliente e multa ao mestre (desistiu antes de chegar).', now())
    returning id into v_incident;

    return jsonb_build_object('ok', true, 'outcome', 'refunded', 'incident_id', v_incident, 'result', v_result);
  end if;

  -- Já esteve no local (diagnóstico feito): a equipa decide a divisão.
  v_fee := coalesce(diagnostic_fee_for_request(v_job.request_id), 0);

  update job_payments set status = 'disputed' where id = v_pay.id;
  update job_addenda set status = 'disputed' where job_id = v_job.id and status = 'held';
  update jobs set status = 'disputed', cancel_reason = 'desistencia_mestre_apos_diagnostico', updated_at = now()
   where id = v_job.id;
  update provider_presence set active_job_id = null where active_job_id = v_job.id;

  begin
    perform register_abandon(p_actor, 'provider');
  exception when others then null;
  end;

  v_ticket := open_incident_ticket(
    p_actor, 'disputa', 'Mestre desistiu depois do diagnóstico',
    btrim(p_reason) || E'\n\nValor retido: MT ' || v_pay.amount || '. Deslocação/diagnóstico configurado: MT ' || v_fee || '.',
    'urgent', v_job.id, v_job.provider_id, v_job.request_id
  );

  insert into job_incidents(job_id, request_id, reporter_id, reporter_role, target_id, other_party_id,
                            kind, description, ticket_number)
  values (v_job.id, v_job.request_id, p_actor, 'provider', p_actor, v_job.client_id,
          'provider_withdrew', btrim(p_reason), v_ticket)
  returning id into v_incident;

  perform notify_user(
    v_job.client_id, 'provider_withdrew', 'O mestre não vai fazer o serviço',
    'O mestre informou que não vai continuar: "' || left(btrim(p_reason), 140) || '". O teu pagamento ficou retido e a equipa decide o reembolso (normalmente só a deslocação/diagnóstico fica para o mestre).',
    jsonb_build_object('job_id', v_job.id, 'incident_id', v_incident, 'ticket', v_ticket)
  );

  return jsonb_build_object('ok', true, 'outcome', 'disputed', 'incident_id', v_incident, 'ticket', v_ticket);
end $$;

revoke all on function public.provider_withdraw_job(uuid, uuid, text) from public, anon, authenticated;

-- ── Decisão da equipa ───────────────────────────────────────────────────
create or replace function public.resolve_job_incident(
  p_incident uuid, p_action text, p_by uuid, p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inc job_incidents;
  v_reason text;
  v_banned uuid[] := '{}';
begin
  select * into v_inc from job_incidents where id = p_incident for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'incident_not_found'); end if;
  if v_inc.status not in ('open') then return jsonb_build_object('ok', false, 'error', 'already_resolved'); end if;
  if p_action not in ('ban_both', 'ban_target', 'dismiss', 'resolve') then
    return jsonb_build_object('ok', false, 'error', 'invalid_action');
  end if;

  v_reason := case v_inc.kind
    when 'off_platform_payment' then 'Pagamento fora da plataforma'
    when 'suspected_off_platform' then 'Pagamento fora da plataforma'
    else 'Violação dos termos' end
    || coalesce(' — ' || nullif(btrim(p_note), ''), '');

  if p_action in ('ban_both', 'ban_target') and v_inc.target_id is not null then
    perform ban_profile(v_inc.target_id, v_reason, v_inc.id, p_by);
    v_banned := v_banned || v_inc.target_id;
  end if;
  if p_action = 'ban_both' and v_inc.other_party_id is not null
     and v_inc.other_party_id is distinct from v_inc.target_id then
    perform ban_profile(v_inc.other_party_id, v_reason, v_inc.id, p_by);
    v_banned := v_banned || v_inc.other_party_id;
  end if;

  update job_incidents
     set status = case p_action when 'dismiss' then 'dismissed'
                                when 'resolve' then 'resolved'
                                else 'confirmed' end,
         resolution = coalesce(nullif(btrim(p_note), ''), p_action),
         resolved_by = p_by,
         resolved_at = now()
   where id = p_incident;

  return jsonb_build_object('ok', true, 'banned', to_jsonb(v_banned));
end $$;

revoke all on function public.resolve_job_incident(uuid, text, uuid, text) from public, anon, authenticated;

-- ── Sem pagamento retido, o mestre não avança o serviço ────────────────
create or replace function public.trg_jobs_payment_required()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_actor uuid := acting_user();
begin
  if v_actor is null or v_actor <> new.provider_id then
    return new;
  end if;
  if new.status is not distinct from old.status then
    return new;
  end if;
  if new.status in ('en_route', 'arrived', 'in_service', 'in_progress', 'awaiting_confirmation', 'completed')
     and not exists (
       select 1 from job_payments
        where job_id = new.id and status in ('held', 'released', 'disputed')
     ) then
    raise exception 'payment_required: o serviço só avança depois de o cliente pagar pela app';
  end if;
  return new;
end $$;

drop trigger if exists jobs_payment_required on public.jobs;
create trigger jobs_payment_required
  before update of status on public.jobs
  for each row execute function public.trg_jobs_payment_required();

-- ── Suspeita automática de pagamento por fora ──────────────────────────
create or replace function public.trg_jobs_off_platform_suspicion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_count int;
begin
  if new.status not in ('cancelled', 'expired') or old.status in ('cancelled', 'expired') then
    return new;
  end if;
  if new.provider_id is null or new.client_id is null then return new; end if;
  -- Só serviços que nunca foram pagos pela app.
  if exists (select 1 from job_payments where job_id = new.id
              and status in ('held', 'released', 'refunded', 'partially_refunded', 'disputed')) then
    return new;
  end if;

  select count(*) into v_count
    from jobs j
   where j.client_id = new.client_id
     and j.provider_id = new.provider_id
     and j.status in ('cancelled', 'expired')
     and j.updated_at > now() - interval '30 days'
     and not exists (select 1 from job_payments p where p.job_id = j.id
                      and p.status in ('held', 'released', 'refunded', 'partially_refunded', 'disputed'));
  -- O registo actual já conta como cancelado nesta transacção.
  if v_count < 2 then return new; end if;

  if exists (select 1 from job_incidents
              where kind = 'suspected_off_platform' and status = 'open'
                and target_id = new.provider_id and other_party_id = new.client_id) then
    return new;
  end if;

  insert into job_incidents(job_id, request_id, reporter_id, reporter_role, target_id, other_party_id,
                            kind, description)
  values (new.id, new.request_id, null, 'system', new.provider_id, new.client_id,
          'suspected_off_platform',
          'O mesmo cliente e mestre cancelaram ' || v_count || ' serviços sem pagamento em 30 dias. Possível pagamento por fora.');
  return new;
end $$;

drop trigger if exists jobs_off_platform_suspicion on public.jobs;
create trigger jobs_off_platform_suspicion
  after update of status on public.jobs
  for each row execute function public.trg_jobs_off_platform_suspicion();
