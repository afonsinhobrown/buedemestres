-- 0322: campanha "atualizar app" para todos os utilizadores
--  * novo público-alvo todos_utilizadores (clientes e mestres ativos)
--  * template de atualização com rota especial app_update: cada pessoa recebe
--    o link da Play Store da sua app (cliente ou Pro)
--  * template criado inativo; admin usa "Enviar agora" após cada novo build
--    (o envio forçado ignora o estado inativo e o cooldown).

alter table public.campaign_templates drop constraint if exists campaign_templates_audience_check;
alter table public.campaign_templates
  add constraint campaign_templates_audience_check
  check (audience in (
    'todos_utilizadores',
    'clientes_ativos','clientes_inativos','clientes_recorrentes',
    'mestres_ativos','mestres_inativos','mestres_poucos_servicos','mestres_sem_plano'
  ));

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
    and (v_t.target_gender is null or p.gender = v_t.target_gender)
    and (
      (v_t.audience in ('clientes_ativos','clientes_inativos','clientes_recorrentes') and p.role = 'client')
      or (v_t.audience in ('mestres_ativos','mestres_inativos','mestres_poucos_servicos','mestres_sem_plano') and p.role = 'provider')
      or (v_t.audience = 'todos_utilizadores' and p.role in ('client','provider'))
    )
    and (
      case v_t.audience
        when 'todos_utilizadores' then true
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
           'route', case when v_t.route = 'app_update' then '/' else coalesce(v_t.route, '/') end,
           'url', case
             when v_t.route = 'app_update' then
               case when p.role = 'provider'
                 then 'https://play.google.com/store/apps/details?id=mz.buedemestres.pro.v2'
                 else 'https://play.google.com/store/apps/details?id=mz.buedemestres.cliente.v2'
               end
             else coalesce(v_t.route, '/')
           end
         )
  from public.campaign_recipients(v_t.id, p_force) r
  join public.profiles p on p.id = r.profile_id;

  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.campaign_recipients(uuid, boolean) from public, anon, authenticated;
revoke all on function public.dispatch_campaign_template(uuid, boolean) from public, anon, authenticated;

insert into public.campaign_templates
  (name, audience, category_id, title, body, route, send_dow, send_hour, cooldown_hours, max_services, min_inactive_days, is_active)
select
  'Atualização da app (novo build)',
  'todos_utilizadores',
  null,
  'Nova versão da app disponível',
  'Atualiza a app Bué de Mestres na Play Store para teres as últimas novidades e correções.',
  'app_update',
  null,
  10,
  24,
  3,
  30,
  false
where not exists (
  select 1 from public.campaign_templates where name = 'Atualização da app (novo build)'
);
