-- 0320: género no perfil para segmentação de campanhas
--  * profiles.gender: masculino | feminino | outro (null = ainda não confirmado).
--    As apps pedem confirmação aos cadastros antigos com gender null.
--  * campaign_templates.target_gender: filtro opcional de género nas propostas.
--  * Campanha de beleza passa a visar clientes do género feminino.

alter table public.profiles add column if not exists gender text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_gender_check'
  ) then
    alter table public.profiles
      add constraint profiles_gender_check
      check (gender is null or gender in ('masculino','feminino','outro'));
  end if;
end $$;

alter table public.campaign_templates add column if not exists target_gender text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'campaign_templates_target_gender_check'
  ) then
    alter table public.campaign_templates
      add constraint campaign_templates_target_gender_check
      check (target_gender is null or target_gender in ('masculino','feminino','outro'));
  end if;
end $$;

update public.campaign_templates
   set target_gender = 'feminino'
 where name like 'Clientes inativos: beleza%'
   and target_gender is null;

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

revoke all on function public.campaign_recipients(uuid, boolean) from public, anon, authenticated;
