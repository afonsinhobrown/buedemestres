-- 0319: propostas comerciais automáticas (planos para mestres; serviços para clientes)
--
-- Tabela campaign_templates editável na admin (/superadmin/promocoes).
-- Cron horário (dispatch_campaign_templates) envia notificações/push para:
--   * mestres sem plano pago / com poucos serviços / inativos (adesão a planos);
--   * clientes inativos/ativos/recorrentes (ex.: sábado, canalização/beleza/pintura)
--     com {online} substituído pelo número de mestres livres online na categoria.
-- Respeita cooldown por destinatário/template e permite envio manual (forçar).

create or replace function public.category_matches(p_category integer, p_target integer)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_target is null
      or p_category is null
      or exists (
        select 1 from public.categories c
         where c.id = p_category
           and (
             c.id = p_target
             or c.parent_id = p_target
             or c.id = (select parent_id from public.categories where id = p_target)
           )
      )
$$;

-- Contagem de mestres disponíveis passa a entender a árvore de categorias
-- (ex.: categoria 35 Beleza inclui 36..40).
create or replace function public.available_providers_count(p_category integer default null)
returns integer
language sql
stable
security definer
set search_path TO 'public'
as $$
  select count(*)::int
  from public.provider_presence pr
  join public.provider_profiles pp on pp.profile_id = pr.provider_id
  where pr.is_online
    and pr.active_job_id is null
    and (
      p_category is null
      or exists (
        select 1 from unnest(pr.categories) pc
         where public.category_matches(pc, p_category)
      )
    )
    and public.provider_pilot_can_work(pr.provider_id)
    and public.provider_can_take_request(pr.provider_id, null)
    and not exists (
      select 1
        from public.jobs j
        join public.service_requests sr on sr.id = j.request_id
       where j.provider_id = pr.provider_id
         and j.status = any(public.provider_active_job_statuses())
         and coalesce(sr.status::text, '') not in ('cancelled','completed')
    );
$$;

create table if not exists public.campaign_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  audience text not null check (audience in (
    'clientes_ativos','clientes_inativos','clientes_recorrentes',
    'mestres_ativos','mestres_inativos','mestres_poucos_servicos','mestres_sem_plano'
  )),
  category_id integer references public.categories(id) on delete set null,
  title text not null,
  body text not null,
  route text,
  send_dow smallint check (send_dow is null or (send_dow between 1 and 7)),
  send_hour smallint not null default 9 check (send_hour between 0 and 23),
  cooldown_hours integer not null default 168 check (cooldown_hours >= 1),
  max_services integer not null default 3 check (max_services >= 0),
  min_inactive_days integer not null default 30 check (min_inactive_days >= 0),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.campaign_templates enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'campaign_templates'
       and policyname = 'campaign_templates_staff_select'
  ) then
    create policy campaign_templates_staff_select
      on public.campaign_templates for select to authenticated
      using (public.is_staff());
  end if;
end $$;

create or replace function public.campaign_recipients(
  p_template_id uuid,
  p_ignore_cooldown boolean default false
)
returns table(profile_id uuid)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_t public.campaign_templates;
begin
  select * into v_t from public.campaign_templates where id = p_template_id;
  if not found then return; end if;

  return query
  select p.id
  from public.profiles p
  left join public.provider_profiles pp on pp.profile_id = p.id
  where p.is_active
    and (
      (v_t.audience in ('clientes_ativos','clientes_inativos','clientes_recorrentes') and p.role = 'client')
      or (v_t.audience in ('mestres_ativos','mestres_inativos','mestres_poucos_servicos','mestres_sem_plano') and p.role = 'provider')
    )
    and (
      case v_t.audience
        when 'clientes_ativos' then exists (
          select 1 from public.service_requests r
           where r.client_id = p.id
             and r.created_at >= now() - make_interval(days => v_t.min_inactive_days)
             and public.category_matches(r.category_id, v_t.category_id)
        )
        when 'clientes_inativos' then
          not exists (
            select 1 from public.service_requests r
             where r.client_id = p.id
               and r.created_at >= now() - make_interval(days => v_t.min_inactive_days)
          )
          and (
            v_t.category_id is null
            or exists (
              select 1 from public.service_requests r
               where r.client_id = p.id
                 and public.category_matches(r.category_id, v_t.category_id)
            )
          )
        when 'clientes_recorrentes' then (
          select count(*) from public.service_requests r
           where r.client_id = p.id
             and public.category_matches(r.category_id, v_t.category_id)
        ) >= 2
        when 'mestres_ativos' then exists (
          select 1 from public.jobs j
           where j.provider_id = p.id
             and j.status = 'completed'
             and j.completed_at >= now() - make_interval(days => v_t.min_inactive_days)
        )
        when 'mestres_inativos' then not exists (
          select 1 from public.jobs j
           where j.provider_id = p.id
             and j.status = 'completed'
             and j.completed_at >= now() - make_interval(days => v_t.min_inactive_days)
        )
        when 'mestres_poucos_servicos' then (
          select count(*) from public.jobs j
           where j.provider_id = p.id and j.status = 'completed'
        ) < v_t.max_services
        when 'mestres_sem_plano' then not exists (
          select 1 from public.subscriptions s
            join public.plans pl on pl.id = s.plan_id
           where s.provider_id = p.id
             and s.status = 'active'
             and s.ends_at > now()
             and pl.is_active
             and pl.price > 0
        )
        else false
      end
    )
    and (
      v_t.category_id is null
      or p.role = 'client'
      or (
        pp.profile_id is not null
        and (
          public.category_matches(pp.primary_category_id, v_t.category_id)
          or exists (
            select 1 from public.provider_categories pc
             where pc.provider_id = p.id
               and public.category_matches(pc.category_id, v_t.category_id)
          )
        )
      )
    )
    and (
      p_ignore_cooldown
      or not exists (
        select 1 from public.notifications n
         where n.profile_id = p.id
           and n.type = 'campanha'
           and n.data->>'template_id' = v_t.id::text
           and n.created_at > now() - make_interval(hours => v_t.cooldown_hours)
      )
    );
end $$;

create or replace function public.dispatch_campaign_template(
  p_template uuid,
  p_force boolean default false
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_t public.campaign_templates;
  v_local timestamp := timezone('Africa/Maputo', now());
  v_hour int := extract(hour from v_local)::int;
  v_dow int := extract(isodow from v_local)::int;
  v_online int;
  v_title text;
  v_body text;
  v_count int := 0;
begin
  select * into v_t from public.campaign_templates where id = p_template;
  if not found then return 0; end if;

  if not p_force then
    if not v_t.is_active then return 0; end if;
    if v_t.send_hour <> v_hour then return 0; end if;
    if v_t.send_dow is not null and v_t.send_dow <> v_dow then return 0; end if;
  end if;

  v_online := public.available_providers_count(v_t.category_id);
  v_title := replace(
    replace(v_t.title, '{online}', v_online::text),
    '{category}', coalesce((select name from public.categories where id = v_t.category_id), '')
  );
  v_body := replace(
    replace(v_t.body, '{online}', v_online::text),
    '{category}', coalesce((select name from public.categories where id = v_t.category_id), '')
  );

  if (v_t.title like '%{online}%' or v_t.body like '%{online}%') and v_online <= 0 then
    return 0;
  end if;

  insert into public.notifications(profile_id, type, title, body, data)
  select r.profile_id,
         'campanha',
         v_title,
         v_body,
         jsonb_build_object(
           'template_id', v_t.id,
           'audience', v_t.audience,
           'category_id', v_t.category_id,
           'route', coalesce(v_t.route, '/'),
           'url', coalesce(v_t.route, '/')
         )
  from public.campaign_recipients(v_t.id, p_force) r;

  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.dispatch_campaign_templates()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_r record;
  v_total int := 0;
begin
  for v_r in select id from public.campaign_templates where is_active loop
    v_total := v_total + public.dispatch_campaign_template(v_r.id, false);
  end loop;
  return v_total;
end $$;

revoke all on function public.campaign_recipients(uuid, boolean) from public, anon, authenticated;
revoke all on function public.dispatch_campaign_template(uuid, boolean) from public, anon, authenticated;
revoke all on function public.dispatch_campaign_templates() from public, anon, authenticated;

-- ===== Propostas iniciais (editáveis na admin) ==============================
insert into public.campaign_templates
  (name, audience, category_id, title, body, route, send_dow, send_hour, cooldown_hours, max_services, min_inactive_days, is_active)
select v.name, v.audience, v.category_id, v.title, v.body, v.route, v.send_dow, v.send_hour, v.cooldown_hours, v.max_services, v.min_inactive_days, true
from (values
  (
    'Plano: mais visibilidade (mestres sem plano)',
    'mestres_sem_plano',
    null::integer,
    'Mais visibilidade para os teus serviços',
    'Os mestres com plano ativo aparecem primeiro na busca e recebem mais pedidos. Conhece os planos e aumenta a tua visibilidade na plataforma.',
    '/planos',
    null::smallint,
    9::smallint,
    168,
    3,
    30
  ),
  (
    'Plano: mestres com poucos serviços',
    'mestres_poucos_servicos',
    null::integer,
    'Ainda tens poucos serviços? Aumenta a tua visibilidade',
    'Ativa um plano para apareceres à frente dos outros mestres e receberes mais propostas de serviço.',
    '/planos',
    null::smallint,
    10::smallint,
    168,
    3,
    30
  ),
  (
    'Clientes inativos: canalização (sábado)',
    'clientes_inativos',
    10,
    'Aquele problema da torneira ainda está por resolver?',
    'Há {online} mestre(s) de canalização online agora. Pede o serviço na app e recebe uma proposta em minutos.',
    '/pesquisar',
    6::smallint,
    10::smallint,
    168,
    3,
    30
  ),
  (
    'Clientes inativos: beleza e bem-estar (sábado)',
    'clientes_inativos',
    35,
    'Hora de cuidar de ti',
    'Há {online} profissional(is) de beleza online prontos a atender-te. Agenda o teu serviço na app.',
    '/pesquisar',
    6::smallint,
    11::smallint,
    168,
    3,
    30
  ),
  (
    'Clientes inativos: pintura / mudar visual de casa (sábado)',
    'clientes_inativos',
    7,
    'Chegou a hora de mudar o visual de casa',
    'Há {online} pintor(es) e profissional(is) online para renovar a tua casa. Pede agora e recebe propostas.',
    '/pesquisar',
    6::smallint,
    12::smallint,
    168,
    3,
    30
  )
) as v(name, audience, category_id, title, body, route, send_dow, send_hour, cooldown_hours, max_services, min_inactive_days)
where not exists (
  select 1 from public.campaign_templates t where t.name = v.name
);

-- ===== Cron horário =========================================================
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'campaign-templates') then
      perform cron.unschedule('campaign-templates');
    end if;
    perform cron.schedule('campaign-templates', '0 * * * *',
      $cron$select public.dispatch_campaign_templates()$cron$);
  end if;
end $$;
