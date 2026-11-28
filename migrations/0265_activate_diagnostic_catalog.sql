-- 0265: activar apenas a entrada "Diagnóstico / orçamento"
--
-- Não activa preços fixos/horários sem validação comercial. São itens
-- `pricing_mode = 'quote'` sem valor fixo e os sintomas "Não sei o que preciso"
-- que apontam para esses itens.

update public.service_catalog
   set active = true
 where active = false
   and pricing_mode = 'quote'
   and fixed_labor_amount is null
   and slug like 'orcamento-%';

update public.symptoms
   set active = true
 where active = false
   and pricing_mode = 'diagnostic'
   and diagnostic_catalog_id is not null;
