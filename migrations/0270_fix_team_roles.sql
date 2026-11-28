-- 0270: corrigir contas internas da equipa
--
-- afonso.pene é conta de CLIENTE (não deve ter perfil de mestre).
-- nachingweya é o MESTRE e mantém o provider_profile.

-- Remover perfil de provider do cliente afonso.pene (sem dependências).
delete from public.provider_presence
 where provider_id = '064acdf5-d0d5-4dcf-b737-043509b62352';

delete from public.provider_categories
 where provider_id = '064acdf5-d0d5-4dcf-b737-043509b62352';

delete from public.provider_profiles
 where profile_id = '064acdf5-d0d5-4dcf-b737-043509b62352';

update public.profiles
   set role = 'client',
       updated_at = now()
 where id = '064acdf5-d0d5-4dcf-b737-043509b62352';

-- Garantir que o mestre continua como provider.
update public.profiles
   set role = 'provider',
       updated_at = now()
 where id = '7bd56597-ab48-451e-8c79-f08dbd84eb78';
