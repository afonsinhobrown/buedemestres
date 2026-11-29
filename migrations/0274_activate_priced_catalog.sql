-- 0274: activar os serviços que já têm preço de referência na tabela.
-- Mantém activos os 9 itens de diagnóstico/orçamento e passa a mostrar
-- também os serviços com valor por hora ou faixa de preço, para o cliente
-- escolher um serviço concreto em vez de descrever tudo em texto livre.

update public.service_catalog
   set active = true
 where active = false
   and coalesce(fixed_labor_amount, min_labor) is not null;
