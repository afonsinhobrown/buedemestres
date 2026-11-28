-- 0262: fechar a base de dados para lançamento
--
-- Objectivo:
--   * retirar todos os privilégios de `anon` (a chave pública das apps);
--   * activar RLS em todas as tabelas da aplicação;
--   * criar políticas explícitas para leitura pública e para cada utilizador
--     autenticado aceder apenas aos seus dados / aos jobs em que participa;
--   * impedir que funções SECURITY DEFINER de dinheiro fiquem expostas;
--   * impedir escrita directa em tabelas financeiras pelas apps móveis.
--
-- Excepção: `spatial_ref_sys` é propriedade de `supabase_admin`; não é possível
-- activar RLS nela com o role `postgres`. Fica com SELECT público e sem DML.

-- ============================================================================
-- 0. Helpers (SECURITY DEFINER para evitar recursão de RLS nas policies)
-- ============================================================================

create or replace function public.is_company_member(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
           select 1 from companies
            where id = p_company and owner_id = auth.uid()
         )
      or exists (
           select 1 from company_masters
            where company_id = p_company and provider_id = auth.uid()
         );
$$;

create or replace function public.is_job_participant(p_job uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from jobs
     where id = p_job
       and (client_id = auth.uid() or provider_id = auth.uid())
  );
$$;

create or replace function public.is_request_participant(p_request uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from service_requests
     where id = p_request
       and (client_id = auth.uid() or target_provider_id = auth.uid())
  );
$$;

-- ============================================================================
-- 1. Revogar privilégios públicos
-- ============================================================================

do $$
declare
  r record;
begin
  for r in
    select c.oid::regclass as rel
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'v', 'm', 'p')
  loop
    execute format('revoke all on %s from anon', r.rel);
    execute format('revoke all on %s from authenticated', r.rel);
    execute format('revoke all on %s from public', r.rel);
  end loop;

  for r in
    select c.oid::regclass as seq
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind = 'S'
  loop
    execute format('revoke all on sequence %s from anon', r.seq);
    execute format('revoke all on sequence %s from authenticated', r.seq);
    execute format('revoke all on sequence %s from public', r.seq);
  end loop;

  -- Só funções da aplicação (as PostGIS pertencem a supabase_admin).
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and pg_get_userbyid(p.proowner) = current_user
  loop
    execute format('revoke all on function %s from anon', r.sig);
    execute format('revoke all on function %s from authenticated', r.sig);
    execute format('revoke all on function %s from public', r.sig);
  end loop;
end $$;

grant usage on schema public to anon, authenticated, service_role;

-- ============================================================================
-- 2. Grants mínimos
-- ============================================================================

-- Leitura pública (catálogo, perfis publicados, avaliações, configuração pública).
grant select on
  public.categories,
  public.provinces,
  public.districts,
  public.plans,
  public.service_catalog,
  public.symptoms,
  public.support_bot_topics,
  public.banners,
  public.boost_prices,
  public.pricing_rules,
  public.price_benchmarks,
  public.terms_versions,
  public.provider_profiles,
  public.provider_services,
  public.provider_media,
  public.provider_categories,
  public.reviews,
  public.spatial_ref_sys
to anon;

grant select on public.geography_columns, public.geometry_columns to anon;

-- Autenticados: SELECT em tudo (RLS filtra); escrita só nas tabelas de utilizador.
grant select on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

grant insert, update, delete on
  public.profiles,
  public.provider_profiles,
  public.provider_categories,
  public.provider_presence,
  public.provider_services,
  public.provider_media,
  public.favorites,
  public.notifications,
  public.conversations,
  public.messages,
  public.job_price_proposals,
  public.request_offers,
  public.service_requests,
  public.jobs,
  public.terms_acceptances,
  public.push_subscriptions,
  public.tickets,
  public.ticket_messages,
  public.ticket_attachments,
  public.support_tickets,
  public.request_media,
  public.companies,
  public.company_masters,
  public.company_documents,
  public.provider_payout_accounts,
  public.verification_documents
to authenticated;

-- Reviews: o prestador só pode actualizar a resposta, não a nota/comentário.
grant select, insert on public.reviews to authenticated;
grant update (provider_reply) on public.reviews to authenticated;

-- Service role mantém acesso total (workers, admin server-side, cron).
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- ============================================================================
-- 3. RLS em todas as tabelas da aplicação
-- ============================================================================

do $$
declare
  r record;
begin
  for r in
    select c.oid::regclass as rel
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind = 'r'
       and pg_get_userbyid(c.relowner) = current_user
  loop
    execute format('alter table %s enable row level security', r.rel);
  end loop;
end $$;

-- As views antigas passam a respeitar o RLS das tabelas de origem.
alter view public.service_jobs set (security_invoker = true);
alter view public.v_job_addenda_extra set (security_invoker = true);
alter view public.v_job_payments_service set (security_invoker = true);

revoke all on public.service_jobs, public.v_job_addenda_extra, public.v_job_payments_service from anon;
revoke all on public.service_jobs, public.v_job_addenda_extra, public.v_job_payments_service from authenticated;
grant select on public.service_jobs, public.v_job_addenda_extra, public.v_job_payments_service to authenticated;

-- ============================================================================
-- 4. Policies: leitura pública
-- ============================================================================

drop policy if exists secure_public_categories on public.categories;
create policy secure_public_categories on public.categories
  for select to anon, authenticated using (is_active);

drop policy if exists secure_public_provinces on public.provinces;
create policy secure_public_provinces on public.provinces
  for select to anon, authenticated using (true);

drop policy if exists secure_public_districts on public.districts;
create policy secure_public_districts on public.districts
  for select to anon, authenticated using (true);

drop policy if exists secure_public_plans on public.plans;
create policy secure_public_plans on public.plans
  for select to anon, authenticated using (is_active);

drop policy if exists secure_public_catalog on public.service_catalog;
create policy secure_public_catalog on public.service_catalog
  for select to anon, authenticated using (active);

drop policy if exists secure_public_symptoms on public.symptoms;
create policy secure_public_symptoms on public.symptoms
  for select to anon, authenticated using (active);

drop policy if exists secure_public_support_topics on public.support_bot_topics;
create policy secure_public_support_topics on public.support_bot_topics
  for select to anon, authenticated using (is_active);

drop policy if exists secure_public_banners on public.banners;
create policy secure_public_banners on public.banners
  for select to anon, authenticated
  using (
    is_active
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now())
  );

drop policy if exists secure_public_boost_prices on public.boost_prices;
create policy secure_public_boost_prices on public.boost_prices
  for select to anon, authenticated using (true);

drop policy if exists secure_public_pricing_rules on public.pricing_rules;
create policy secure_public_pricing_rules on public.pricing_rules
  for select to anon, authenticated using (active);

drop policy if exists secure_public_price_benchmarks on public.price_benchmarks;
create policy secure_public_price_benchmarks on public.price_benchmarks
  for select to anon, authenticated using (true);

drop policy if exists secure_public_provider_profiles on public.provider_profiles;
create policy secure_public_provider_profiles on public.provider_profiles
  for select to anon, authenticated using (is_published);

drop policy if exists secure_public_provider_services on public.provider_services;
create policy secure_public_provider_services on public.provider_services
  for select to anon, authenticated using (is_active);

drop policy if exists secure_public_provider_media on public.provider_media;
create policy secure_public_provider_media on public.provider_media
  for select to anon, authenticated using (true);

drop policy if exists secure_public_provider_categories on public.provider_categories;
create policy secure_public_provider_categories on public.provider_categories
  for select to anon, authenticated using (true);

drop policy if exists secure_public_reviews on public.reviews;
create policy secure_public_reviews on public.reviews
  for select to anon, authenticated using (not is_hidden);

-- ============================================================================
-- 5. Policies: perfis e presença
-- ============================================================================

drop policy if exists profiles_select_authenticated on public.profiles;
drop policy if exists secure_profiles_self_staff on public.profiles;
create policy secure_profiles_self_staff on public.profiles
  for select to authenticated using (id = auth.uid() or is_staff());

drop policy if exists secure_profiles_published_provider on public.profiles;
create policy secure_profiles_published_provider on public.profiles
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.provider_profiles pp
       where pp.profile_id = profiles.id and pp.is_published
    )
  );

drop policy if exists secure_profiles_job_counterpart on public.profiles;
create policy secure_profiles_job_counterpart on public.profiles
  for select to authenticated
  using (
    exists (
      select 1 from public.jobs j
       where (j.client_id = auth.uid() and j.provider_id = profiles.id)
          or (j.provider_id = auth.uid() and j.client_id = profiles.id)
    )
  );

drop policy if exists secure_profiles_conversation_counterpart on public.profiles;
create policy secure_profiles_conversation_counterpart on public.profiles
  for select to authenticated
  using (
    exists (
      select 1 from public.conversations c
       where (c.client_id = auth.uid() and c.provider_id = profiles.id)
          or (c.provider_id = auth.uid() and c.client_id = profiles.id)
    )
  );

drop policy if exists provider_profiles_select_authenticated on public.provider_profiles;
drop policy if exists secure_provider_profiles_self_staff on public.provider_profiles;
create policy secure_provider_profiles_self_staff on public.provider_profiles
  for select to authenticated using (profile_id = auth.uid() or is_staff());

drop policy if exists provider_presence_select_authenticated on public.provider_presence;
drop policy if exists secure_presence_visible on public.provider_presence;
create policy secure_presence_visible on public.provider_presence
  for select to authenticated
  using (is_online or provider_id = auth.uid() or is_staff());

-- ============================================================================
-- 6. Policies: reviews e notificações
-- ============================================================================

drop policy if exists reviews_select_authenticated on public.reviews;
drop policy if exists secure_reviews_owner_staff on public.reviews;
create policy secure_reviews_owner_staff on public.reviews
  for select to authenticated
  using (client_id = auth.uid() or provider_id = auth.uid() or is_staff());

drop policy if exists reviews_insert_client on public.reviews;
drop policy if exists secure_reviews_insert_client on public.reviews;
create policy secure_reviews_insert_client on public.reviews
  for insert to authenticated
  with check (
    client_id = auth.uid()
    and exists (
      select 1 from public.jobs j
       where j.id = reviews.job_id
         and j.client_id = auth.uid()
         and j.provider_id = reviews.provider_id
         and j.status = 'completed'
    )
  );

drop policy if exists secure_reviews_provider_reply on public.reviews;
create policy secure_reviews_provider_reply on public.reviews
  for update to authenticated
  using (provider_id = auth.uid())
  with check (provider_id = auth.uid());

drop policy if exists notifications_insert_authenticated on public.notifications;
drop policy if exists secure_notifications_insert_related on public.notifications;
create policy secure_notifications_insert_related on public.notifications
  for insert to authenticated
  with check (
    profile_id = auth.uid()
    or is_staff()
    or exists (
      select 1 from public.jobs j
       where (j.client_id = auth.uid() and j.provider_id = notifications.profile_id)
          or (j.provider_id = auth.uid() and j.client_id = notifications.profile_id)
    )
  );

-- ============================================================================
-- 7. Policies: pedidos, jobs e pagamentos associados
-- ============================================================================

drop policy if exists service_requests_update on public.service_requests;
drop policy if exists secure_service_requests_update on public.service_requests;
create policy secure_service_requests_update on public.service_requests
  for update to authenticated
  using (
    client_id = auth.uid()
    or target_provider_id = auth.uid()
    or exists (
      select 1 from public.jobs j
       where j.request_id = service_requests.id and j.provider_id = auth.uid()
    )
    or (
      status = 'open'
      and exists (select 1 from public.provider_profiles pp where pp.profile_id = auth.uid())
    )
    or is_staff()
  )
  with check (
    client_id = auth.uid()
    or target_provider_id = auth.uid()
    or exists (
      select 1 from public.jobs j
       where j.request_id = service_requests.id and j.provider_id = auth.uid()
    )
    or (status = 'accepted' and target_provider_id = auth.uid())
    or (
      status = 'open'
      and target_provider_id is null
      and exists (
        select 1 from public.jobs j
         where j.request_id = service_requests.id and j.provider_id = auth.uid()
      )
    )
    or is_staff()
  );

drop policy if exists secure_job_charges_select on public.job_charges;
create policy secure_job_charges_select on public.job_charges
  for select to authenticated using (is_job_participant(job_id) or is_staff());

drop policy if exists secure_job_location_log_select on public.job_location_log;
create policy secure_job_location_log_select on public.job_location_log
  for select to authenticated using (is_job_participant(job_id) or is_staff());

drop policy if exists secure_job_qr_tokens_select on public.job_qr_tokens;
create policy secure_job_qr_tokens_select on public.job_qr_tokens
  for select to authenticated using (is_job_participant(job_id) or is_staff());

drop policy if exists secure_job_refunds_provider on public.job_refunds;
create policy secure_job_refunds_provider on public.job_refunds
  for select to authenticated using (is_job_participant(job_id) or client_id = auth.uid() or is_staff());

drop policy if exists secure_quotes_select on public.quotes;
create policy secure_quotes_select on public.quotes
  for select to authenticated
  using (provider_id = auth.uid() or is_request_participant(request_id) or is_staff());

-- ============================================================================
-- 8. Policies: dinheiro (SELECT próprio; escrita só por RPC/worker)
-- ============================================================================

drop policy if exists secure_payments_select_own on public.payments;
create policy secure_payments_select_own on public.payments
  for select to authenticated using (profile_id = auth.uid() or is_staff());

drop policy if exists secure_wallet_tx_select_own on public.wallet_transactions;
create policy secure_wallet_tx_select_own on public.wallet_transactions
  for select to authenticated using (profile_id = auth.uid() or is_staff());

drop policy if exists secure_wallets_staff on public.wallets;
create policy secure_wallets_staff on public.wallets
  for select to authenticated using (is_staff());

drop policy if exists secure_payouts_staff on public.payouts;
create policy secure_payouts_staff on public.payouts
  for select to authenticated using (is_staff());

drop policy if exists secure_payout_batches_select_own on public.payout_batches;
create policy secure_payout_batches_select_own on public.payout_batches
  for select to authenticated using (provider_id = auth.uid() or is_staff());

drop policy if exists secure_subscriptions_select_own on public.subscriptions;
create policy secure_subscriptions_select_own on public.subscriptions
  for select to authenticated using (provider_id = auth.uid() or is_staff());

drop policy if exists secure_service_credits_select_own on public.service_credits;
create policy secure_service_credits_select_own on public.service_credits
  for select to authenticated using (provider_id = auth.uid() or is_staff());

drop policy if exists secure_credit_tx_select_own on public.credit_transactions;
create policy secure_credit_tx_select_own on public.credit_transactions
  for select to authenticated using (provider_id = auth.uid() or is_staff());

drop policy if exists secure_boosts_select_own on public.boosts;
create policy secure_boosts_select_own on public.boosts
  for select to authenticated using (provider_id = auth.uid() or is_staff());

drop policy if exists secure_affiliate_commissions_select_own on public.affiliate_commissions;
create policy secure_affiliate_commissions_select_own on public.affiliate_commissions
  for select to authenticated
  using (referrer_id = auth.uid() or referred_id = auth.uid() or is_staff());

drop policy if exists secure_referrals_select_own on public.referrals;
create policy secure_referrals_select_own on public.referrals
  for select to authenticated
  using (referrer_id = auth.uid() or referred_id = auth.uid() or is_staff());

drop policy if exists secure_provider_penalties_staff on public.provider_penalties;
create policy secure_provider_penalties_staff on public.provider_penalties
  for select to authenticated using (is_staff());

drop policy if exists secure_reliability_staff on public.reliability_stats;
create policy secure_reliability_staff on public.reliability_stats
  for select to authenticated using (is_staff());

-- ============================================================================
-- 9. Policies: empresa
-- ============================================================================

drop policy if exists companies_select_authenticated on public.companies;
drop policy if exists secure_companies_member_staff on public.companies;
create policy secure_companies_member_staff on public.companies
  for select to authenticated
  using (owner_id = auth.uid() or is_company_member(id) or is_staff());

drop policy if exists company_masters_select_authenticated on public.company_masters;
drop policy if exists secure_company_masters_member_staff on public.company_masters;
create policy secure_company_masters_member_staff on public.company_masters
  for select to authenticated
  using (provider_id = auth.uid() or is_company_member(company_id) or is_staff());

drop policy if exists secure_company_docs_staff on public.company_documents;
create policy secure_company_docs_staff on public.company_documents
  for select to authenticated using (is_staff());

drop policy if exists secure_company_docs_delete on public.company_documents;
create policy secure_company_docs_delete on public.company_documents
  for delete to authenticated using (is_company_member(company_id) or is_staff());

-- ============================================================================
-- 10. Policies: configuração, catálogo privado e suporte
-- ============================================================================

drop policy if exists secure_app_settings_authenticated on public.app_settings;
create policy secure_app_settings_authenticated on public.app_settings
  for select to authenticated using (true);

drop policy if exists secure_feature_flags_authenticated on public.feature_flags;
create policy secure_feature_flags_authenticated on public.feature_flags
  for select to authenticated using (true);

drop policy if exists secure_negotiation_settings_authenticated on public.negotiation_settings;
create policy secure_negotiation_settings_authenticated on public.negotiation_settings
  for select to authenticated using (true);

drop policy if exists secure_support_bot_topics_anon on public.support_bot_topics;
create policy secure_support_bot_topics_anon on public.support_bot_topics
  for select to anon using (is_active);

drop policy if exists secure_favorites_own on public.favorites;
create policy secure_favorites_own on public.favorites
  for all to authenticated
  using (client_id = auth.uid())
  with check (client_id = auth.uid());

drop policy if exists secure_provider_categories_write_own on public.provider_categories;
create policy secure_provider_categories_write_own on public.provider_categories
  for all to authenticated
  using (provider_id = auth.uid())
  with check (provider_id = auth.uid());

drop policy if exists secure_provider_services_write_own on public.provider_services;
create policy secure_provider_services_write_own on public.provider_services
  for all to authenticated
  using (provider_id = auth.uid())
  with check (provider_id = auth.uid());

drop policy if exists secure_provider_media_write_own on public.provider_media;
create policy secure_provider_media_write_own on public.provider_media
  for all to authenticated
  using (provider_id = auth.uid())
  with check (provider_id = auth.uid());

drop policy if exists secure_provider_payout_accounts_delete on public.provider_payout_accounts;
create policy secure_provider_payout_accounts_delete on public.provider_payout_accounts
  for delete to authenticated using (profile_id = auth.uid());

drop policy if exists secure_request_media_select on public.request_media;
create policy secure_request_media_select on public.request_media
  for select to authenticated
  using (
    exists (
      select 1 from public.service_requests r
       where r.id = request_media.request_id
         and (
           r.client_id = auth.uid()
           or r.target_provider_id = auth.uid()
           or exists (
             select 1 from public.jobs j
              where j.request_id = r.id and j.provider_id = auth.uid()
           )
         )
    )
    or is_staff()
  );

drop policy if exists secure_request_media_insert on public.request_media;
create policy secure_request_media_insert on public.request_media
  for insert to authenticated
  with check (
    exists (
      select 1 from public.service_requests r
       where r.id = request_media.request_id and r.client_id = auth.uid()
    )
  );

drop policy if exists secure_request_media_delete on public.request_media;
create policy secure_request_media_delete on public.request_media
  for delete to authenticated
  using (
    exists (
      select 1 from public.service_requests r
       where r.id = request_media.request_id and r.client_id = auth.uid()
    )
    or is_staff()
  );

drop policy if exists secure_reports_insert_own on public.reports;
create policy secure_reports_insert_own on public.reports
  for insert to authenticated with check (reporter_id = auth.uid());

drop policy if exists secure_reports_select_own on public.reports;
create policy secure_reports_select_own on public.reports
  for select to authenticated
  using (reporter_id = auth.uid() or has_permission('reports.moderate'));

drop policy if exists secure_support_tickets_select_own on public.support_tickets;
create policy secure_support_tickets_select_own on public.support_tickets
  for select to authenticated using (client_id = auth.uid() or is_staff());

drop policy if exists secure_support_tickets_insert_own on public.support_tickets;
create policy secure_support_tickets_insert_own on public.support_tickets
  for insert to authenticated with check (client_id = auth.uid());

drop policy if exists secure_support_tickets_update_own on public.support_tickets;
create policy secure_support_tickets_update_own on public.support_tickets
  for update to authenticated using (client_id = auth.uid()) with check (client_id = auth.uid());

drop policy if exists secure_ticket_attachments_select on public.ticket_attachments;
create policy secure_ticket_attachments_select on public.ticket_attachments
  for select to authenticated
  using (
    exists (
      select 1 from public.tickets t
       where t.id = ticket_attachments.ticket_id
         and (t.requester_id = auth.uid() or has_permission('tickets.read'))
    )
    or is_staff()
  );

drop policy if exists secure_ticket_attachments_insert on public.ticket_attachments;
create policy secure_ticket_attachments_insert on public.ticket_attachments
  for insert to authenticated
  with check (
    uploaded_by = auth.uid()
    and exists (
      select 1 from public.tickets t
       where t.id = ticket_attachments.ticket_id
         and (t.requester_id = auth.uid() or has_permission('tickets.reply'))
    )
  );

drop policy if exists secure_ticket_events_select on public.ticket_events;
create policy secure_ticket_events_select on public.ticket_events
  for select to authenticated
  using (
    exists (
      select 1 from public.tickets t
       where t.id = ticket_events.ticket_id
         and (t.requester_id = auth.uid() or has_permission('tickets.read'))
    )
    or is_staff()
  );

drop policy if exists secure_ticket_macros_select on public.ticket_macros;
create policy secure_ticket_macros_select on public.ticket_macros
  for select to authenticated
  using (has_permission('tickets.macros.manage') or has_permission('tickets.read'));

-- ============================================================================
-- 11. Policies: verificação KYC
-- ============================================================================

drop policy if exists secure_verification_checks_select on public.verification_checks;
create policy secure_verification_checks_select on public.verification_checks
  for select to authenticated
  using (
    exists (
      select 1 from public.verification_documents vd
       where vd.id = verification_checks.verification_id
         and vd.provider_id = auth.uid()
    )
    or has_permission('verifications.review')
    or is_staff()
  );

drop policy if exists secure_verification_events_select on public.verification_events;
create policy secure_verification_events_select on public.verification_events
  for select to authenticated
  using (
    exists (
      select 1 from public.verification_documents vd
       where vd.id = verification_events.verification_id
         and vd.provider_id = auth.uid()
    )
    or has_permission('verifications.review')
    or is_staff()
  );

-- ============================================================================
-- 12. Triggers: impedir alterações financeiras/de identidade pelas apps
-- ============================================================================

create or replace function public.guard_jobs_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Service role / ligação directa (postgres) pode tudo.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  -- Só participantes (RLS já garante, mas mantém defesa em profundidade).
  if auth.uid() is null or auth.uid() not in (old.client_id, old.provider_id) then
    return new;
  end if;

  if new.client_id is distinct from old.client_id
     or new.provider_id is distinct from old.provider_id
     or new.request_id is distinct from old.request_id
     or new.company_id is distinct from old.company_id
     or new.agreed_amount is distinct from old.agreed_amount
     or new.provider_payout_final is distinct from old.provider_payout_final
     or new.pricing_snapshot is distinct from old.pricing_snapshot
     or new.settled_at is distinct from old.settled_at
  then
    raise exception 'job_fields_immutable';
  end if;

  return new;
end $$;

drop trigger if exists guard_jobs_update on public.jobs;
create trigger guard_jobs_update
  before update on public.jobs
  for each row execute function public.guard_jobs_update();

create or replace function public.guard_service_requests_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  -- O cliente pode editar o próprio pedido.
  if auth.uid() = old.client_id then
    return new;
  end if;

  -- Prestador: só pode aceitar/avançar/liberar o pedido, não reescrever o conteúdo.
  if new.client_id is distinct from old.client_id
     or new.category_id is distinct from old.category_id
     or new.title is distinct from old.title
     or new.description is distinct from old.description
     or new.district_id is distinct from old.district_id
     or new.address is distinct from old.address
     or new.location is distinct from old.location
     or new.budget_min is distinct from old.budget_min
     or new.budget_max is distinct from old.budget_max
     or new.mode is distinct from old.mode
     or new.urgency is distinct from old.urgency
     or new.symptom_id is distinct from old.symptom_id
     or new.search_radius_m is distinct from old.search_radius_m
     or new.safety_ack is distinct from old.safety_ack
  then
    raise exception 'service_request_fields_immutable';
  end if;

  if new.target_provider_id is not null and new.target_provider_id <> auth.uid() then
    raise exception 'invalid_target_provider';
  end if;

  return new;
end $$;

drop trigger if exists guard_service_requests_update on public.service_requests;
create trigger guard_service_requests_update
  before update on public.service_requests
  for each row execute function public.guard_service_requests_update();

-- ============================================================================
-- 13. Funções expostas às apps autenticadas
-- ============================================================================

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = any (array[
         'is_staff',
         'has_permission',
         'is_company_member',
         'is_job_participant',
         'is_request_participant',
         'purchase_plan',
         'request_job_payout',
         'accept_offer',
         'agree_price',
         'cancel_job_by_client',
         'create_ticket',
         'add_ticket_message',
         'update_ticket',
         'rate_ticket',
         'provider_claim_device',
         'provider_release_device',
         'provider_has_active_job',
         'provider_can_accept',
         'client_can_open_request',
         'profile_on_cooldown',
         'expire_stale_negotiations',
         'set_negotiation_turn',
         'close_negotiation',
         'provider_referral_count',
         'provider_referral_discount_pct',
         'request_wallet_adjustment',
         'decide_approval'
       ])
  loop
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;

-- As funções de dinheiro ficam apenas para service_role/postgres.
-- (Não são concedidas a authenticated de propósito.)
