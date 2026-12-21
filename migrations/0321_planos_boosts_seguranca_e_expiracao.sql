-- 0321: boosts seguros + expiração automática de planos/boosts

create or replace function public.purchase_boost(
  p_provider uuid,
  p_type boost_type,
  p_days integer,
  p_category integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_price numeric;
  v_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is not null and v_actor <> p_provider then
    raise exception 'forbidden';
  end if;
  if not exists (select 1 from provider_profiles where profile_id = p_provider) then
    raise exception 'not_allowed';
  end if;

  select price into v_price
    from boost_prices
   where type = p_type and days = p_days;
  if v_price is null then raise exception 'boost_price_not_found'; end if;

  perform wallet_apply(
    p_provider, 'boost_purchase', -v_price,
    'Destaque ' || p_type || ' ' || p_days || 'd'
  );

  insert into boosts(provider_id, type, category_id, ends_at, price_paid)
  values (p_provider, p_type, p_category, now() + make_interval(days => p_days), v_price)
  returning id into v_id;

  return v_id;
end $$;

revoke execute on function public.purchase_boost(uuid, boost_type, integer, integer) from public, anon;
grant execute on function public.purchase_boost(uuid, boost_type, integer, integer) to authenticated;

create or replace function public.expire_plans_and_boosts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_subs int := 0;
  v_boosts int := 0;
begin
  update public.subscriptions
     set status = 'expired'
   where status = 'active'
     and ends_at <= now();
  get diagnostics v_subs = row_count;

  delete from public.boosts where ends_at <= now();
  get diagnostics v_boosts = row_count;

  return v_subs + v_boosts;
end $$;

revoke all on function public.expire_plans_and_boosts() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'expire-plans-boosts') then
      perform cron.unschedule('expire-plans-boosts');
    end if;
    perform cron.schedule('expire-plans-boosts', '10 0 * * *',
      $cron$select public.expire_plans_and_boosts()$cron$);
  end if;
end $$;
