-- 0308: notificações de novo pedido deixam de ficar pendentes quando o pedido
-- já não está disponível (cancelado, aceite, expirado) e só são criadas para
-- mestres sem serviço activo, tal como a lista de pedidos na app.
--
-- Caso real: o mestre nachingweya recebeu "Novo pedido de serviço" de um
-- pedido que o cliente cancelou 28 s depois; ao abrir a lista não havia nada.

create or replace function public.notify_new_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status <> 'open' then
    return new;
  end if;

  if new.target_provider_id is not null then
    perform notify_user(
      new.target_provider_id,
      'new_request',
      'Novo pedido de serviço',
      coalesce(nullif(new.title, ''), 'Tens um novo pedido na tua área.'),
      jsonb_build_object('requestId', new.id, 'jobId', new.id, 'url', '/')
    );
    return new;
  end if;

  insert into notifications (profile_id, type, title, body, data)
  select distinct
         pr.provider_id,
         'new_request',
         'Novo pedido de serviço',
         coalesce(nullif(new.title, ''), 'Tens um novo pedido na tua categoria.'),
         jsonb_build_object('requestId', new.id, 'jobId', new.id, 'url', '/')
    from provider_presence pr
    join provider_profiles pp on pp.profile_id = pr.provider_id
   where pr.is_online
     and pr.active_job_id is null
     and public.provider_pilot_can_work(pr.provider_id)
     and new.category_id = any(pr.categories);

  return new;
end $$;

-- Quando o pedido sai de 'open', apaga as notificações ainda não lidas dos
-- mestres (novo pedido / nova oferta) para não ficar um aviso sem pedido.
create or replace function public.clear_request_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'open' then
    return new;
  end if;

  delete from public.notifications
   where type in ('new_request', 'new_offer')
     and read_at is null
     and (
       data->>'requestId' = new.id::text
       or data->>'request_id' = new.id::text
       or data->>'jobId' = new.id::text
     );

  return new;
end $$;

drop trigger if exists trg_clear_request_notifications on public.service_requests;
create trigger trg_clear_request_notifications
  after update of status on public.service_requests
  for each row execute function public.clear_request_notifications();

-- Limpeza das notificações já existentes de pedidos que já não estão abertos.
delete from public.notifications n
 using public.service_requests r
 where n.type in ('new_request', 'new_offer')
   and n.read_at is null
   and r.status <> 'open'
   and (
     n.data->>'requestId' = r.id::text
     or n.data->>'request_id' = r.id::text
     or n.data->>'jobId' = r.id::text
   );

revoke all on function public.clear_request_notifications() from public, anon, authenticated;
