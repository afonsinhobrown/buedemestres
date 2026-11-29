-- 0273: remover a localização antiga deixada por uma conta de teste.
-- O pedido abaixo foi criado por um perfil já removido e estava a ser
-- reaproveitado como se fosse a posição actual de um cliente real.
update public.service_requests
   set location = null,
       location_note = case
         when coalesce(location_note, '') = 'Localização indicada pelo cliente'
           then 'Localização removida (dados de teste)'
         else location_note
       end,
       updated_at = now()
 where id = '4122a035-0aa8-46a4-ba86-2f92f3a5af98'
   and client_id in (
     select p.id
       from public.profiles p
      where p.email like 'removed+%@invalid.local'
   );
