-- 0283: acesso piloto até 31/12/2026 para cadastros novos sem documentos completos
--  * todo novo perfil de mestre entra publicado e verificado até ao fim do ano;
--  * o acesso temporário é identificado para a app mostrar o lembrete de KYC;
--  * depois do prazo, a expiração diária repõe o estado normal.

create or replace function expire_temporary_provider_access()
returns int language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  update public.provider_profiles
     set verification = 'none',
         is_published = false,
         is_available = false,
         temporary_access_until = null,
         temporary_access_granted_by = null,
         temporary_access_reason = null,
         updated_at = now()
   where temporary_access_until is not null
     and temporary_access_until < now()
     and verification = 'approved';

  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function trg_provider_pilot_access()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if now() < timestamptz '2026-12-31 23:59:59+03:00'
     and coalesce(new.verification::text, 'none') in ('none', 'pending') then
    new.verification := 'approved';
    new.verified_at := coalesce(new.verified_at, now());
    new.temporary_access_until := timestamptz '2026-12-31 23:59:59+03:00';
    new.temporary_access_granted_by := null;
    new.temporary_access_reason := 'cadastro_piloto_ate_31_12_2026';
    new.is_published := true;
    new.is_available := true;
  end if;
  return new;
end $$;

drop trigger if exists provider_pilot_access on public.provider_profiles;
create trigger provider_pilot_access
  before insert on public.provider_profiles
  for each row execute function public.trg_provider_pilot_access();

revoke all on function trg_provider_pilot_access() from public, anon, authenticated;
