-- 0277: a plataforma nunca fica a zero por configuração acidental.
-- A 0247 tinha colocado trial_commission_rate = 0; isso fez com que o
-- primeiro serviço real não gerasse qualquer receita para a plataforma.
-- Restauramos a regra documentada: 20% normal e 10% durante o trial.

update app_settings
   set value = to_jsonb(0.20::numeric), updated_at = now()
 where key = 'commission_rate'
   and coalesce(nullif(value #>> '{}', '')::numeric, 0) <= 0;

update app_settings
   set value = to_jsonb(0.10::numeric), updated_at = now()
 where key = 'trial_commission_rate'
   and coalesce(nullif(value #>> '{}', '')::numeric, 0) <= 0;

insert into app_settings(key, value, updated_at)
values
  ('commission_rate', to_jsonb(0.20::numeric), now()),
  ('trial_commission_rate', to_jsonb(0.10::numeric), now())
on conflict (key) do nothing;
