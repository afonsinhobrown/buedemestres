-- 0285: importação dos catálogos das profissões do piloto
--  * alfaiate, canalizador, mecânico, eletricista, explicador, jardineiro e
--    cabeleireiro/barbeiro entram no catálogo que o painel /precos já gera;
--  * valores são colunas de tabela (fixo, mínimo, máximo), nunca texto livre;
--  * deslocação continua a ser calculada por calculate_travel_fee; aqui só se
--    adicionam regras por categoria com as taxas de visita/SOS do brief;
--  * urgência 30%/50% passa a ser multiplicador configurável em pricing_rules
--    e é aplicado dentro do próprio compute_service_total.

-- ===== 1. Urgência configurável --------------------------------------------
alter table public.pricing_rules add column if not exists urgency_level urgency_level;

alter table public.pricing_rules drop constraint if exists pricing_rules_urgency_check;
alter table public.pricing_rules
  add constraint pricing_rules_urgency_check
  check (kind <> 'urgency' or urgency_level is not null);

create unique index if not exists pricing_rules_urgency_global_key
  on public.pricing_rules (urgency_level)
  where kind = 'urgency' and scope = 'global' and urgency_level is not null;

create unique index if not exists pricing_rules_travel_category_key
  on public.pricing_rules (category_id)
  where kind = 'travel' and scope = 'category' and category_id is not null;

create or replace function public.urgency_multiplier_for(p_urgency urgency_level)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(
    (
      select r.multiplier
        from public.pricing_rules r
       where r.active
         and r.kind = 'urgency'
         and r.scope = 'global'
         and r.urgency_level = p_urgency
         and r.effective_from <= now()
         and (r.effective_to is null or r.effective_to >= now())
       order by r.priority desc
       limit 1
    ),
    1
  )
$$;

revoke all on function public.urgency_multiplier_for(urgency_level) from public, anon;
grant execute on function public.urgency_multiplier_for(urgency_level) to authenticated;

create or replace function public.compute_service_total(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req service_requests;
  v_rule pricing_rules;
  v_service numeric;
  v_admin_service numeric;
  v_agreed numeric;
  v_travel numeric;
  v_urgency numeric;
  v_label text;
begin
  select * into v_req from service_requests where id = p_request;
  if not found then
    return jsonb_build_object(
      'service_amount', 0, 'travel_amount', 0, 'total_amount', 0,
      'fault_label', 'Pedido não encontrado', 'request_id', p_request
    );
  end if;

  v_service := coalesce(v_req.service_amount, 0);
  v_rule := public.service_price_rule_for(v_req.category_id, v_req.district_id, null);

  if v_rule.id is not null and v_rule.fixed_amount is not null then
    v_service := round(v_rule.fixed_amount, 2);
  else
    v_admin_service := public.service_amount_for(
      v_req.category_id, v_req.district_id, null, v_req.fault_id, null
    );

    select coalesce(agreed_amount, 0) into v_agreed
      from jobs
     where request_id = v_req.id
     order by created_at desc
     limit 1;

    if coalesce(v_admin_service, 0) > 0 and coalesce(v_agreed, 0) <= 0 then
      v_service := v_admin_service;
    end if;
  end if;

  -- A urgência incide sobre o serviço; a deslocação continua a vir da mesma
  -- regra de sempre. O total continua a ser serviço + deslocação.
  v_urgency := public.urgency_multiplier_for(v_req.urgency);
  v_service := round(v_service * v_urgency, 2);

  v_travel := coalesce(public.calculate_travel_fee(p_request), 0);

  select f.label into v_label
    from service_faults f
   where f.id = v_req.fault_id;

  if v_label is null then
    v_label := case when v_service > 0 then 'Serviço predefinido' else 'Serviço por definir' end;
  end if;

  return jsonb_build_object(
    'service_amount', v_service,
    'travel_amount', v_travel,
    'total_amount', v_service + v_travel,
    'urgency_multiplier', v_urgency,
    'fault_label', v_label,
    'request_id', p_request
  );
end $$;

insert into public.pricing_rules (scope, kind, urgency_level, multiplier, priority, active)
values
  ('global', 'urgency', 'sos', 1.5, 50, true),
  ('global', 'urgency', 'today', 1.3, 30, true)
on conflict (urgency_level) where kind = 'urgency' and scope = 'global' and urgency_level is not null
do update set multiplier = excluded.multiplier, priority = excluded.priority, active = excluded.active;

-- ===== 2. Taxas de visita / deslocação por profissão -----------------------
insert into public.pricing_rules (
  scope, category_id, kind, base_fee, per_km, included_km, min_fee, max_fee,
  road_factor, multiplier, priority, active
)
values
  -- SOS mecânico: 500–800 MT, raio de 10 km incluído.
  ('category', 1, 'travel', 650, 25, 10, 500, 1200, 1.25, 1, 10, true),
  -- Canalizador e electricista: visita obrigatória de 350–500 MT.
  ('category', 7, 'travel', 400, 25, 2, 350, 800, 1.25, 1, 10, true),
  -- Explicador ao domicílio: 150–350 MT.
  ('category', 17, 'travel', 150, 15, 2, 150, 350, 1.25, 1, 10, true),
  -- Jardinagem: deslocação e ferramentas básicas já incluídas no serviço.
  ('category', 30, 'travel', 0, 0, 0, 0, 0, 1.25, 1, 10, true),
  -- Cabeleireiro/barbeiro ao domicílio: 200–400 MT.
  ('category', 35, 'travel', 200, 20, 2, 200, 400, 1.25, 1, 10, true),
  -- Alfaiate não se desloca; a entrega é uma taxa de estafeta à parte.
  ('category', 51, 'travel', 0, 0, 0, 0, 0, 1.25, 1, 10, true)
on conflict (category_id) where kind = 'travel' and scope = 'category' and category_id is not null
do update set
  base_fee = excluded.base_fee, per_km = excluded.per_km,
  included_km = excluded.included_km, min_fee = excluded.min_fee,
  max_fee = excluded.max_fee, road_factor = excluded.road_factor,
  priority = excluded.priority, active = excluded.active;

-- ===== 3. Catálogo: serviços, preços, duração e modo de entrega ------------
insert into public.service_catalog (
  category_id, slug, name, description, pricing_mode, fixed_labor_amount,
  min_labor, max_labor, duration_min, parts_included, fulfillment_mode, active, sort_order
)
values
  -- Alfaiate (51) — ateliê, estafeta e visitas para medidas.
  (51, 'alf-bainha-simples', 'Bainha simples (calça social ou ganga)', '200–350 MT consoante o tecido. Cliente leva e busca no ateliê. Mão de obra; tecido à parte.', 'fixed', 200, 200, 350, 30, false, 'pickup', true, 10),
  (51, 'alf-cintura', 'Apertar ou alargar cintura (calça/saia)', '250–450 MT. Ateliê, sem deslocação.', 'fixed', 250, 250, 450, 45, false, 'pickup', true, 20),
  (51, 'alf-largura-camisa', 'Ajustar largura de camisa ou vestido', '300–500 MT. Ateliê, sem deslocação.', 'fixed', 300, 300, 500, 45, false, 'pickup', true, 30),
  (51, 'alf-fecho-calca', 'Troca de fecho de calça ou saia', '250–400 MT. Zíper à parte.', 'fixed', 250, 250, 400, 45, false, 'pickup', true, 40),
  (51, 'alf-fecho-casaco', 'Troca de fecho de casaco ou mala', '450–700 MT. Fecho à parte.', 'fixed', 450, 450, 700, 60, false, 'pickup', true, 50),
  (51, 'alf-botoes-remendos', 'Pregar botões / pequenos remendos', '100–200 MT. Botões à parte.', 'fixed', 100, 100, 200, 30, false, 'pickup', true, 60),
  (51, 'alf-camisa-saia-sob-medida', 'Confecção de camisa ou saia (só mão de obra)', 'A partir de 1.200 MT até 2.500 MT. Tecido à parte.', 'hybrid', 1200, 1200, 2500, 120, false, 'pickup', true, 70),
  (51, 'alf-fato-completo', 'Fato completo / traje de cerimónia', 'Sob consulta, a partir de 6.000 MT. Medidas e provas orçamentadas à parte.', 'quote', null, null, null, 240, false, 'pickup', true, 80),
  (51, 'alf-visita-medidas', 'Visita para tirar medidas e provas', '300–600 MT; incluída no orçamento de fatos sob medida.', 'hybrid', 400, 300, 600, 60, false, 'on_site', true, 90),
  (51, 'alf-entrega-estafeta', 'Recolha e entrega por estafeta', '150–300 MT por trajeto. Vai para o estafeta; a plataforma cobra comissão sobre a corrida.', 'fixed', 200, 150, 300, 60, false, 'delivery', true, 100),
  (51, 'costura-pickup', 'Costura / arranjo geral', 'Arranjos simples no ateliê. Peças e materiais à parte.', 'fixed', 200, 100, 1500, 60, false, 'pickup', true, 110),

  -- Canalizador (7) — visita obrigatória, mão de obra tabelada, material à parte.
  (7, 'can-visita-diagnostico', 'Visita técnica e diagnóstico de avaria', '350–500 MT. Descontada do conserto se o cliente aprovar; fica com o mestre se recusar.', 'fixed', 400, 350, 500, 45, false, 'on_site', true, 10),
  (7, 'can-desentupimento-simples', 'Desentupimento de pia, lavatório ou ralo', '600–1.000 MT, só mão de obra.', 'fixed', 600, 600, 1000, 60, false, 'on_site', true, 20),
  (7, 'can-desentupimento-sanita', 'Desentupimento de sanita', '800–1.500 MT, só mão de obra.', 'fixed', 800, 800, 1500, 60, false, 'on_site', true, 30),
  (7, 'can-troca-torneira', 'Troca ou reparação de torneira / misturadora', '400–750 MT. Torneira à parte.', 'fixed', 400, 400, 750, 60, false, 'on_site', true, 40),
  (7, 'can-autoclismo', 'Reparação de autoclismo', '500–900 MT. Peças à parte.', 'fixed', 500, 500, 900, 60, false, 'on_site', true, 50),
  (7, 'can-fuga-visivel', 'Eliminação de fuga visível (sifão/flexível)', '450–800 MT. Material à parte.', 'fixed', 450, 450, 800, 60, false, 'on_site', true, 60),
  (7, 'can-termoacumulador', 'Instalação de termoacumulador', 'A partir de 1.500 MT até 2.500 MT. Equipamento à parte.', 'hybrid', 1500, 1500, 2500, 120, false, 'on_site', true, 70),
  (7, 'can-instalacao-sanita', 'Instalação de sanita, lavatório ou tanque', 'A partir de 1.200 MT até 2.000 MT. Louça à parte.', 'hybrid', 1200, 1200, 2000, 120, false, 'on_site', true, 80),
  (7, 'can-fuga-oculta', 'Fuga oculta / bomba de água', 'Sob consulta: orçamento no local. Urgência +30–50%.', 'quote', null, null, null, 90, false, 'on_site', true, 90),

  -- Mecânico (1) — SOS no local, oficina e reboque.
  (1, 'mec-socorro-local', 'Socorro no local + diagnóstico (raio 10 km)', '500–800 MT. Filtrar por ligeiro/4x4/carrinha e gasolina/gasóleo. Peças à parte.', 'fixed', 650, 500, 800, 45, false, 'on_site', true, 10),
  (1, 'mec-chupeta-bateria', 'Chupeta de bateria / troca de bateria', '400–600 MT. Bateria à parte.', 'fixed', 400, 400, 600, 30, false, 'on_site', true, 20),
  (1, 'mec-troca-pneu', 'Troca de pneu furado (suplente)', '350–500 MT. Pneu à parte.', 'fixed', 350, 350, 500, 30, false, 'on_site', true, 30),
  (1, 'mec-scanner-obd2', 'Leitura de falhas no computador (OBD2)', '800–1.500 MT, mão de obra.', 'fixed', 800, 800, 1500, 45, false, 'on_site', true, 40),
  (1, 'mec-revisao-oleo', 'Revisão simples (óleo e filtros)', '800–1.200 MT. Óleos e filtros à parte.', 'fixed', 800, 800, 1200, 60, false, 'on_site', true, 50),
  (1, 'mec-pastilhas-travao', 'Troca de pastilhas de travão (por eixo)', '800–1.500 MT. Pastilhas à parte.', 'fixed', 800, 800, 1500, 60, false, 'on_site', true, 60),
  (1, 'mec-suspensao-alternador', 'Suspensão, alternador ou motor de arranque', 'A partir de 1.500 MT até 3.500 MT. Cliente leva à oficina. Peças à parte.', 'hybrid', 1500, 1500, 3500, 180, false, 'pickup', true, 70),
  (1, 'mec-motor-caixa-embraiagem', 'Reparação de motor, caixa ou embraiagem', 'Sob consulta: orçamento na oficina. Peças à parte.', 'quote', null, null, null, 240, false, 'pickup', true, 80),
  (1, 'mec-reboque', 'Reboque / guincho', 'A partir de 2.000 MT conforme a distância, quando o carro não pode seguir na rua.', 'hybrid', 2000, 2000, 5000, 60, false, 'on_site', true, 90),

  -- Electricista (7) — diagnóstico, unidades, quadro e certificação.
  (7, 'ele-visita-diagnostico', 'Visita técnica e diagnóstico de falha/curto', '350–500 MT. Exige foto do BI e formação técnica (INEFP ou equivalente).', 'fixed', 400, 350, 500, 45, false, 'on_site', true, 100),
  (7, 'ele-tomada-interruptor', 'Troca/instalação de tomada ou interruptor (por unidade)', '250–400 MT a 1ª unidade; seguintes a 200 MT. Material à parte.', 'fixed', 250, 200, 400, 30, false, 'on_site', true, 110),
  (7, 'ele-lampada', 'Instalação de lâmpada, aplique ou armadura simples', '300–500 MT por unidade. Lâmpada à parte.', 'fixed', 300, 300, 500, 30, false, 'on_site', true, 120),
  (7, 'ele-candeeiro-fita-led', 'Instalação de candeeiro complexo ou fita LED', 'A partir de 600 MT até 1.200 MT.', 'hybrid', 600, 600, 1200, 60, false, 'on_site', true, 130),
  (7, 'ele-chuveiro', 'Instalação de chuveiro elétrico', '600–1.000 MT. Chuveiro à parte.', 'fixed', 600, 600, 1000, 60, false, 'on_site', true, 140),
  (7, 'ele-ventoinha-exaustor', 'Instalação de ventoinha de teto ou exaustor', '700–1.200 MT. Equipamento à parte.', 'fixed', 700, 700, 1200, 60, false, 'on_site', true, 150),
  (7, 'ele-disjuntor', 'Troca de disjuntor ou fusível no quadro', '400–700 MT. Disjuntor à parte.', 'fixed', 400, 400, 700, 45, false, 'on_site', true, 160),
  (7, 'ele-quadro-recablagem', 'Quadro elétrico novo ou recablagem da casa', 'Sob consulta: orçamento no local. Urgência +30–50%.', 'quote', null, null, null, 240, false, 'on_site', true, 170),

  -- Explicador (17) — online, centro e domicílio, preço por hora e pacotes.
  (17, 'explicacao-online', 'Apoio escolar / TPC (online)', '300–500 MT por hora. Sem deslocação.', 'hourly', 400, 300, 500, 60, false, 'remote', true, 10),
  (17, 'explicacao-domicilio', 'Apoio escolar / TPC (ao domicílio)', '500–750 MT por hora. Deslocação 150–350 MT ou mínimo de 2 horas.', 'hourly', 600, 500, 750, 60, false, 'on_site', true, 20),
  (17, 'exp-1ciclo', 'Disciplinas específicas (7ª–9ª classe)', '500–800 MT/hora. Matemática, Português, Inglês. Online, centro ou domicílio.', 'hourly', 650, 500, 800, 60, false, 'remote', true, 30),
  (17, 'exp-2ciclo', 'Disciplinas de exame (10ª–12ª classe)', '700–1.200 MT/hora. Física, Química, Matemática, Biologia.', 'hourly', 950, 700, 1200, 60, false, 'remote', true, 40),
  (17, 'exp-pre-universitario', 'Preparação para exames de admissão', '800–1.500 MT/hora. UEM, UP, ISCTEM e outras.', 'hourly', 1150, 800, 1500, 60, false, 'remote', true, 50),
  (17, 'exp-superior', 'Cadeiras universitárias', '1.000–1.800 MT/hora. Cálculo, Contabilidade, Estatística.', 'hourly', 1000, 1000, 1800, 60, false, 'remote', true, 60),
  (17, 'exp-idiomas-informatica', 'Inglês, Francês, Excel ou Programação', '700–1.500 MT/hora.', 'hourly', 1100, 700, 1500, 60, false, 'remote', true, 70),
  (17, 'exp-pacote-4h', 'Pacote mensal de 4 horas', '4 horas/mês com 10% de desconto; valor final depende do nível (até 5.400 MT).', 'hybrid', 1080, 1080, 5400, 60, false, 'remote', true, 80),
  (17, 'exp-pacote-8h', 'Pacote mensal de 8 horas', '8 horas/mês com 15% de desconto; valor final depende do nível.', 'hybrid', 2040, 2040, 10200, 60, false, 'remote', true, 90),
  (17, 'exp-pacote-12h', 'Pacote mensal de 12 horas', '12 horas/mês com 15% de desconto; valor final depende do nível.', 'hybrid', 3060, 3060, 15300, 60, false, 'remote', true, 100),
  (17, 'exp-aluno-extra', 'Aluno extra na mesma aula', '+50% pelo segundo aluno; máximo de 2 alunos extra por hora.', 'fixed', 150, 150, 750, 60, false, 'remote', true, 110),

  -- Jardineiro (30) — área, diária, assinatura e equipamento.
  (30, 'jar-jardim-pequeno', 'Corte de relva e limpeza até 50 m²', '700–1.200 MT. Inclui deslocação e ferramentas básicas; máquina própria +30–50%.', 'fixed', 950, 700, 1200, 120, false, 'on_site', true, 10),
  (30, 'jar-jardim-medio', 'Corte de relva e limpeza de 50 a 150 m²', '1.200–2.200 MT. Máquina própria +30–50%.', 'fixed', 1200, 1200, 2200, 180, false, 'on_site', true, 20),
  (30, 'jar-diaria', 'Diária completa de jardineiro (até 8 h)', '1.000–1.500 MT.', 'fixed', 1000, 1000, 1500, 480, false, 'on_site', true, 30),
  (30, 'jar-poda', 'Poda de sebes, arbustos e plantas ornamentais', 'A partir de 800 MT até 1.500 MT.', 'hybrid', 800, 800, 1500, 180, false, 'on_site', true, 40),
  (30, 'jar-poda-pesada', 'Corte ou poda de árvore média/grande', 'Sob consulta: orçamento no local.', 'quote', null, null, null, 240, false, 'on_site', true, 50),
  (30, 'jar-adubo-pesticida', 'Aplicação de adubo, pesticida ou tratamento', '500–900 MT. Produtos à parte.', 'fixed', 500, 500, 900, 60, false, 'on_site', true, 60),
  (30, 'jar-lixo-verde', 'Remoção e transporte de lixo verde', 'A partir de 600 MT até 1.500 MT. Sacos à parte.', 'hybrid', 600, 600, 1500, 120, false, 'on_site', true, 70),
  (30, 'jar-paisagismo', 'Criação de jardim novo / plantio de relva', 'Sob consulta: orçamento no local.', 'quote', null, null, null, 480, false, 'on_site', true, 80),
  (30, 'jar-plano-quinzenal', 'Plano quinzenal (2 visitas/mês)', '10% de desconto; 1.260–2.160 MT/mês conforme o jardim.', 'hybrid', 1260, 1260, 2160, 120, false, 'on_site', true, 90),

  -- Cabeleireiro / barbeiro (35) — salão, domicílio e portfólio.
  (35, 'cab-corte-masculino', 'Corte de cabelo simples ou degradê (fade)', '250–500 MT no salão. Portfólio de 3–5 fotos obrigatório.', 'fixed', 350, 250, 500, 45, false, 'pickup', true, 10),
  (35, 'cab-corte-barba', 'Corte + barba completa com toalha quente', '400–750 MT no salão.', 'fixed', 500, 400, 750, 60, false, 'pickup', true, 20),
  (35, 'cab-corte-infantil', 'Corte infantil', '200–350 MT no salão.', 'fixed', 250, 200, 350, 30, false, 'pickup', true, 30),
  (35, 'cab-lavagem-secagem-prancha', 'Lavagem + secagem + prancha (brushing)', '600–1.200 MT no salão.', 'fixed', 900, 600, 1200, 60, false, 'pickup', true, 40),
  (35, 'cab-corte-feminino', 'Corte feminino + finalização', '700–1.500 MT no salão.', 'fixed', 1000, 700, 1500, 75, false, 'pickup', true, 50),
  (35, 'cab-hidratacao', 'Hidratação profunda / tratamento capilar', '800–1.800 MT no salão. Produto à parte.', 'fixed', 1200, 800, 1800, 90, false, 'pickup', true, 60),
  (35, 'cab-trancas-simples', 'Tranças simples / cornrows (mão de obra)', 'A partir de 800 MT até 1.500 MT. Cabelo/extensões à parte.', 'hybrid', 800, 800, 1500, 120, false, 'pickup', true, 70),
  (35, 'cab-box-braids', 'Box braids / tranças soltas compridas', 'A partir de 1.500 MT até 3.500 MT. Cabelo à parte.', 'hybrid', 1500, 1500, 3500, 240, false, 'pickup', true, 80),
  (35, 'cab-lace-wig', 'Aplicação de lace wig ou costura de cabelo', 'A partir de 1.200 MT até 2.500 MT. Peruca à parte.', 'hybrid', 1200, 1200, 2500, 180, false, 'pickup', true, 90),
  (35, 'cab-desfriso-pintura', 'Desfriso / relaxamento ou pintura', 'A partir de 1.200 MT até 2.500 MT, com produto incluído.', 'hybrid', 1200, 1200, 2500, 180, true, 'pickup', true, 100),
  (35, 'beleza-domicilio', 'Serviço de beleza ao domicílio', 'Mínimo 800 MT + deslocação 200–400 MT. Desconto se mais pessoas da casa fizerem o serviço na mesma visita.', 'hybrid', 800, 800, 3500, 60, false, 'on_site', true, 110)
on conflict (slug) do update set
  category_id = excluded.category_id,
  name = excluded.name,
  description = excluded.description,
  pricing_mode = excluded.pricing_mode,
  fixed_labor_amount = excluded.fixed_labor_amount,
  min_labor = excluded.min_labor,
  max_labor = excluded.max_labor,
  duration_min = excluded.duration_min,
  parts_included = excluded.parts_included,
  fulfillment_mode = excluded.fulfillment_mode,
  active = excluded.active,
  sort_order = excluded.sort_order;

-- ===== 4. Avaria / diagnóstico apresentado antes do pedido -----------------
insert into public.service_faults (category_id, slug, label, price, sort_order)
values
  (7, 'visita-canalizador', 'Visita técnica / diagnóstico (canalização)', 400, 10),
  (7, 'visita-electricista', 'Visita técnica / curto-circuito', 400, 11),
  (1, 'socorro-mecanico', 'Socorro no local / diagnóstico inicial', 650, 10),
  (1, 'reboque-guincho', 'Reboque / guincho', 2000, 11),
  (30, 'visita-jardim', 'Avaliação do jardim (m² e equipamento)', 0, 10),
  (35, 'servico-beleza-domicilio', 'Serviço de beleza ao domicílio', 800, 10),
  (17, 'aula-explicador', 'Aula particular (por hora)', 400, 10),
  (51, 'medidas-fato', 'Tirar medidas / prova', 400, 10)
on conflict (category_id, slug) do update set
  label = excluded.label,
  price = excluded.price,
  sort_order = excluded.sort_order,
  active = true,
  updated_at = now();
