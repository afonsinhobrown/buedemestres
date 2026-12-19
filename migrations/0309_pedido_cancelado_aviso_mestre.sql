-- 0309: o mestre passa a ver quando um pedido é cancelado antes de o aceitar.
--
-- Quando um pedido ainda aberto é cancelado, os mestres que tinham recebido o
-- aviso de novo pedido (ou uma oferta) recebem "Pedido cancelado" em vez de o
-- aviso simplesmente desaparecer. A app também consegue distinguir "cancelado"
-- de "já atribuído a outro mestre" ao tentar aceitar (get_request_status).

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

  if old.status = 'open' and new.status = 'cancelled' then
    insert into public.notifications (profile_id, type, title, body, data)
    select distinct
           destinatarios.provider_id,
           'request_cancelled',
           'Pedido cancelado',
           'O pedido foi cancelado antes de o aceitares.',
           jsonb_build_object('requestId', new.id, 'jobId', new.id, 'url', '/')
      from (
        select n.profile_id as provider_id
          from public.notifications n
         where n.type in ('new_request', 'new_offer')
           and n.data->>'requestId' = new.id::text
        union
        select o.provider_id
          from public.request_offers o
         where o.request_id = new.id
           and o.status in ('sent', 'viewed')
      ) destinatarios
     where not exists (
       select 1 from public.jobs j
        where j.request_id = new.id
          and j.provider_id = destinatarios.provider_id
     )
       and not exists (
       select 1 from public.notifications existente
        where existente.profile_id = destinatarios.provider_id
          and existente.type = 'request_cancelled'
          and existente.data->>'requestId' = new.id::text
     );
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

create or replace function public.get_request_status(p_request uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select r.status::text from public.service_requests r where r.id = p_request
$$;

revoke all on function public.get_request_status(uuid) from public, anon;
grant execute on function public.get_request_status(uuid) to authenticated;
