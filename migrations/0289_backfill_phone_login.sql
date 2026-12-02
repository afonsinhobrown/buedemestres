-- 0289: preencher phone_login para perfis antigos com telemóvel.
-- O trigger criado em 0288 só actua em inserts/updates de phone; estes registos
-- ficariam sem identificador de login por telemóvel.

update public.profiles
   set phone_login = public.normalizar_telemovel(phone)
 where phone_login is null
   and phone is not null
   and public.normalizar_telemovel(phone) is not null;
