-- Correcção: o Supabase concede privilégios por defeito (ALL) a anon e
-- authenticated em tabelas recém-criadas. A 0275 revogou apenas INSERT/UPDATE/
-- DELETE, deixando TRUNCATE/TRIGGER/REFERENCES em anon. Aqui revogamos tudo e
-- mantemos só leitura, que é o necessário para o catálogo de avarias.
revoke all on public.service_faults from anon, authenticated;
grant select on public.service_faults to anon, authenticated;
