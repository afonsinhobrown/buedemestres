# Pendentes — Bué de Mestres

**Actualizado:** 2 Jan 2027

## Actualização 2 Jan 2027 — produção da Cliente recusada (faltam testes)

- **Cliente:** a Google recusou o acesso à produção a 2 Jan, 18:15: «precisa de mais testes». Não aponta violação de política. Exige 12 testadores por mais 14 dias a contar da revisão: novo pedido a partir de **16 Jan 2027**.
- **Causa provável** (a Google não a detalha; a ajuda dela refere menos de 12 testadores ou pouco uso): em 28 dias só 11 dispositivos activos; a resposta sobre feedback dizia apenas que ninguém relatou falhas.
- **Até 16 Jan:** testadores a usar a app de verdade, feedback por escrito com data e pelo menos uma versão nova com melhorias pedidas por eles.
- **Pro:** não fazer o pedido já, apesar de o botão estar disponível: 8 dispositivos activos em 28 dias.

## Actualização 1 Jan 2027 — pedidos de produção na Play Store

- **Cliente:** pedido de acesso de produção enviado a 1 Jan (a Google responde por e-mail, em geral até 7 dias). Depois falta criar a versão de produção.
- **Pro:** requisitos cumpridos, pedido ainda não enviado. Antes, o ecrã «Planos» volta a existir só na versão web: no Android mostrava preços e levava ao site para pagar, contra a política de pagamentos da Google. Build 24 (`526d7ff`) enviado a 1 Jan para revisão no teste fechado; depois de aprovado, fazer o pedido de produção.
- **Por decidir:** as propostas automáticas de planos em `/superadmin/promocoes` também chegam por push à app Android; ao tocar, abre o início.

## Actualização 28 Dez 2026 — saques em grupo, com conta fixada pelo mestre

- **Envio:** em `/saques` (admin e financeiro) e `/superadmin/pagamentos-aprovacao`, a equipa escolhe um grupo ou envia a todos, com confirmação do total. Saques do mesmo mestre para a mesma conta seguem num só pagamento. Cada envio fica em `audit_logs` (`send_payouts`).
- **Permissões:** enviam e rejeitam `superadmin`, `admin` e `finance`; só o `superadmin` liga/desliga a aprovação (também em `/configuracoes`) e fecha os envios «Por verificar». A rota `/api/payouts/dispatch`, sem uso e que contornava a aprovação, foi retirada.
- **Conta de destino:** a equipa não tem forma de a alterar; vem do pedido do mestre, e a base só deixa o próprio mestre escrever em `provider_payout_accounts`. Se o pagamento falhar, o valor volta à carteira e o mestre é avisado para confirmar/corrigir os dados e pedir de novo.
- **Falha da plataforma** (chave sem permissão, sem saldo, limite de pedidos): o envio pára e os saques continuam pendentes, sem aviso ao mestre. No modo automático volta a tentar uma hora depois.
- **Prazo de 24 horas:** cada novo pedido gera a notificação `payout_requested`; a página da equipa marca a vermelho os que passaram do prazo. Textos novos na carteira e nos dados de pagamento da Pro v2: já na versão web; **no Android só entram no próximo build da Pro**.
- **Testado** numa base local com PaySuite simulada; não testado com pagamento real.
- **Antes de activar a chave de payouts da PaySuite:** confirmar que a aprovação está ligada e que não há saques por verificar; comparar o extracto da PaySuite de 26 Dez 22h13 a 27 Dez 16h43 (o servidor não encontrava tabelas da base) com pedidos e carregamentos; depois testar um saque pequeno.
- `tests/commission.test.ts` falha por estar desactualizado: espera 10% no trial, mas o código usa 20% desde `d694e01`.

## Actualização 24 Dez 2026 — iPhone sem App Store (PWA)

- **Cliente v2 e Pro v2** instalam-se pelo Safari («Adicionar ao ecrã principal»), com ícone, ecrã inteiro e Web Push. Fontes em `apps/*-v2/public`, `lib/push.web.ts` e `components/PwaBanner.web.tsx`.
- **Site:** botão «Tens iPhone? Instala a app aqui» no topo da página inicial e página `/iphone` para partilhar.
- **Limites:** push só com iOS 16.4+ e app instalada; a base guarda uma subscrição web por perfil, por isso só o último aparelho/app web usado recebe os avisos.
- **Testado:** build, typecheck e Chromium em modo iPhone (guia, service worker, abertura do ecrã certo). **Não testado:** iPhone real e entrega real de push.

## Actualização 21 Dez 2026 — Cliente 18 e Pro 22 em revisão na Play Store

- Builds `2c30699` enviados para revisão no teste fechado (Alpha) a 21 Dez.
- **Aprovados e activos a 21 Dez** (Cliente 18, Pro 22). Campanha «Atualização da app (novo build)» enviada pelo Afonso em `/superadmin/promocoes` a 21 Dez: 29 utilizadores (elegíveis passaram de 29 para 0). O «Enviar agora» pede confirmação (`confirm()`), por isso tem de ser feito num browser normal.
- Ki Ki tem 9 testadores; faltam 3 para começar os 14 dias.

## Actualização 20 Dez 2026 — checkout PaySuite em overlay no site (apps v2)

- **Web Cliente v2 e Pro v2:** o checkout da PaySuite abre num overlay a ecrã inteiro com iframe, cabeçalho «Pagamento seguro» com «Abrir noutra página» e «Fechar», indicador de carregamento, aviso se demorar mais de 12 s e fecho com Escape. Quando a PaySuite regressa ao `return_url` do nosso site, o overlay fecha e a navegação passa para a janela principal.
- **Sem prejuízo para iOS:** em iPhone/iPad (Safari, Chrome/Firefox iOS e WebViews WebKit), onde os iframes têm restrições de cookies/storage de terceiros que podem falhar M-Pesa/e-Mola, 3-D Secure e regressos, o checkout abre por redirecionamento direto na mesma aba (como no DoReMi). As apps nativas Android/iOS não mudam: mantêm a WebView/modal e o carregamento no site na Pro.
- **API:** `/api/payments/topup` e `/api/payments/addendum/charge` passam a enviar `return_url` (ecrã de carregamento da Pro e ecrã do pedido do aditamento) para o regresso funcionar também no iOS.
- **Bundles web actualizados** em `apps/web/public/apps/cliente-v2` e `apps/web/public/apps/pro-v2`; não é preciso novo build nas lojas. **Testado:** typecheck das 4 apps + web, lint e 32 testes; não testado em pagamento real.

## Actualização 19 Dez 2026 — notificação de novo pedido sem pedido na lista

- **Relato:** o mestre `nachingweya` recebeu “Novo pedido de serviço”, mas a lista estava vazia.
- **Causas:** o toque na notificação `new_request` abria `/trabalhos` (“Os meus trabalhos”, só serviços aceites) em vez do início com “Pedidos na tua área”; e as notificações de pedidos cancelados/aceites ficavam por ler (o pedido de 18 Dez foi cancelado 28 s depois de criado), mantendo o aviso no sino.
- **Correcção (`0308`, aplicada):** ao sair de `open`, o pedido apaga as notificações `new_request`/`new_offer` ainda não lidas desse pedido; `notify_new_request` só avisa mestres sem serviço activo; limpeza das notificações antigas órfãs. A app Pro v2 abre o início `/` para `new_request` e a oferta `/oferta/[id]` para `new_offer`; o cartão “NOVO PEDIDO” deixa de ficar preso se o pedido fechar sem evento Realtime. Bundle web da Pro v2 actualizado.
- **Pedido cancelado antes de aceitar (`0309`, aplicada):** quando um pedido ainda aberto é cancelado, os mestres que receberam o aviso/oferta recebem “Pedido cancelado — O pedido foi cancelado antes de o aceitares.”; a app avisa também em tempo real se o cartão estava à vista e, ao tentar aceitar, distingue “Pedido cancelado” de “Pedido já atribuído” via `get_request_status`.
- **Testado:** migrations aplicadas com triggers validados em transacção revertida; typecheck das apps Pro v2, Pro e web. Não testado num pedido real ponta a ponta.

## Actualização 18 Dez 2026 — KYC: OCR automático, envio corrigido e selfie mais rápida

- **Confirmar dados deixou de ser manual:** ao abrir o ecrã depois da selfie, a app envia a fotografia da frente e do verso para `/api/kyc/ocr` (tesseract.js em português no servidor) e pré-preenche nome, número do BI, data de nascimento e validade. O mestre confirma ou corrige e submete; se a leitura falhar, os campos continuam editáveis.
- **Erro “Network request failed” corrigido:** o envio para o bucket `verification-documents` deixou de usar `fetch(file://)`/Blob (que falha em React Native) e passa a ler o ficheiro em base64 com `expo-file-system` e enviar um `ArrayBuffer`.
- **Selfie mais rápida:** a captura usa `skipProcessing` (sem descodificar/comprimir no disparo) e a compressão/redimensionamento para 1400px (`expo-image-manipulator`) é feita no envio, reduzindo também o tamanho das fotografias.
- **Web Pro v2:** bundle em `apps/web/public/apps/pro-v2` actualizado. **Nas lojas é preciso novo build** (entra o módulo nativo `expo-image-manipulator`).


> **Piloto: GO.** Ver `PILOTO_LANCAMENTO.md` e correr `pnpm launch:verify`.
> O bloqueador de segurança está fechado; o que resta para o piloto são dependências de negócio (Resend, mestres, contas). As lojas são a fase seguinte.
> **PaySuite validado:** pagamento real de 11 MT via e-Mola (`BMTOPMX0Y6GUGL7V2`) confirmado, carteira creditada e transacção registada. O webhook não chegou neste teste; a confirmação foi feita por `/api/payments/topup/status`. Validar o webhook no dashboard PaySuite.

## Actualização 12 Dez 2026 — mestres livres até ao fim de Fev 2027 (0306/0307)

- **Decisão do Afonso:** até 28 Fev 2027 os mestres aceitam pedidos **sem o cadastro completo** e **não lhes é descontado nada** (comissão 0, multas 0). A partir de 1 Mar 2027 (`master_fees_free_until`) o cadastro volta a ser obrigatório para aceitar, sem intervenção.
- **Antes disto, nenhum mestre conseguia aceitar** (os 11 publicados não tinham o cadastro completo da `0295`).
- **Lembrete diário** às 9h de Maputo (cron `registration-reminder`): notificação + push "Completa o teu cadastro — Falta: …", só para quem tem o cadastro incompleto, no máximo uma por dia. Primeiro envio feito a 12 Dez (10 mestres).
- **App Pro:** ao abrir, se houver lembrete de hoje por ler, pergunta **"Completar agora"** (abre o cadastro) ou **"Completar depois"**. O cartão no início diz até quando o cadastro é opcional. Já no site; **nos APK/loja só com novo build** — até lá recebem o lembrete por push e o aceite já funciona nos builds actuais (o servidor devolve "pode aceitar").
- **Testado:** `SIM_CADASTRO_INCOMPLETO=1 pnpm flow:simulate migrations/…` — mestre real (cadastro incompleto) aceita todos os cenários; com a data depois de Fev é recusado; desistência sem multa.

## Actualização 12 Dez 2026 — simulação ponta a ponta (`pnpm flow:simulate`)

- **Novo comando:** `pnpm flow:simulate` corre o fluxo inteiro na base real como cliente e mestre (mesmas permissões das apps) e como servidor, numa transacção desfeita no fim. 74 passos, todos ✅. Passar uma migration como 2.º argumento testa-a antes de aplicar.
- **Cobre:** pedido → oferta → aceite → proposta → bloqueio sem pagamento → pagamento retido → a caminho → chegou → em curso → confirmação (24 h) → libertação (ganhos 100%, comissão do saldo) → avaliação → saque; fim do período grátis (comissão 10% trial/20% do saldo, bloqueio com saldo < 200); recusa da proposta; desistência antes/depois de chegar; disputa dividida; denúncia "não fez o serviço"; pagar só diagnóstico; serviço por hora.
- **Corrigido (`0304`, aplicada):** o mestre conseguia dar por concluído um serviço em disputa; recusar a proposta deixava o pedido preso em "proposta enviada".
- **`0305` (aplicada; cron `expire-unmatched-requests` a cada 5 min):** pedidos sem mestre ficavam abertos para sempre (há um real desde 11 Dez, sem nenhuma oferta). Passam a fechar às 2 h e o cliente é avisado.
- **Cadastro incompleto bloqueava todos os mestres** (`0295`). Resolvido pela `0306` (ver acima).
- **Preço da deslocação:** a regra da categoria Electricidade (`/precos`) tem base MT 400 e mínimo 350 — numa tomada de MT 250 a deslocação custa mais do que o serviço. Decisão comercial.

## Actualização 12 Dez 2026 — prazos e regra dos 15 minutos (0303)

- **Erro corrigido:** `refund_held_job_payment_full` gravava texto no enum `escrow_status` e usava uma coluna inexistente (`job_addenda.refunded_at`). Por isso as regras "mestre não parte em 10 min" e "15 min" **nunca correram** e, havendo um serviço nesse estado, `/api/payments/status` falhava para toda a gente. Nenhum dinheiro foi mexido por elas até hoje.
- **Regra dos 15 min:** passa a valer só quando o mestre **chegou** e o cliente não aparece. O cliente recebe 80%; dos 20% retidos, a deslocação vai para os ganhos do mestre e o resto para a plataforma. "A caminho" fica com a regra das 2 h (disputa) e "à espera de confirmação" com as 24 h (libertação ao mestre).
- **Regra dos 10 min** (pago e o mestre não parte): reembolso total ao cliente; a multa é a percentagem da comissão — zero no período grátis (antes 0,01 MT).
- **Comissão (confirmado no código):** sai sempre do **saldo de operação** carregado pelo mestre, nunca do pagamento do cliente. O mestre recebe 100% do serviço em "ganhos". Saldo insuficiente → dívida, que bloqueia novos pedidos e é paga no carregamento seguinte. Até 28 Fev 2027: 0%.
- **Testado** numa transacção revertida (chegou 20 min → cancela e paga deslocação; a caminho 20 min → intacto; 10 min → reembolso total sem multa no período grátis).

## Actualização 12 Dez 2026 — ocorrências, banimento e desistência do mestre (0300/0301)

- **Pagamento obrigatório pela app:** o mestre não consegue passar a "a caminho", "cheguei", "iniciar" ou "terminar" sem pagamento retido (`payment_required`).
- **Denúncias dos dois lados** (`/api/reports/incident`, tabela `job_incidents`):
  - **cliente:** não fez o serviço depois do diagnóstico, não apareceu, pediu pagamento por fora, veio outra pessoa, comportamento abusivo, outro;
  - **mestre:** cliente quis pagar por fora, cliente ausente, recusou pagar pela app, comportamento abusivo, outro.
  Cada denúncia abre ticket e avisa as duas partes. As queixas do cliente sobre um serviço pago (não fez, não apareceu, outra pessoa) **retêm o pagamento** até decisão.
- **Mestre desiste** ("Não vou fazer este serviço", `/api/jobs/withdraw`):
  - **antes de chegar:** reembolso total ao cliente pela PaySuite e multa ao mestre;
  - **depois de chegar (diagnóstico feito):** o pagamento fica retido em disputa e a equipa decide.
- **Suspeita automática:** o mesmo cliente e mestre com 2 ou mais serviços cancelados sem pagamento em 30 dias geram uma ocorrência "suspeita de pagamento por fora".
- **Banimento** (`/ocorrencias` no painel): "Confirmar e banir ambos", "Banir só o denunciado", "Resolvida" ou "Arquivar". O banimento bloqueia o login nas apps e na web, revoga as sessões e despublica o mestre (`account_bans`, `ban_profile`/`unban_profile`). Desbloquear em `/utilizadores`.
- **Corrigido:** "Reembolsar" numa disputa (tickets) passa a devolver o dinheiro (`refund_held_job_payment`, PaySuite); antes só mudava o estado.
- **Disputa com divisão** (`0302`, `settle_disputed_job_split`): no ticket, "Pagar parte e devolver o resto" — o mestre recebe o valor indicado (com comissão, zero no período grátis) e o resto volta ao cliente pela PaySuite (carteira se falhar). Testado numa transacção revertida.
- **Testado** numa transacção revertida na base real (6 cenários). **Não testado:** fluxo real nas apps.

## Actualização 12 Dez 2026 — preços e fluxo por tipo de serviço (0299)

- **Erro crítico corrigido:** desde a 0279 (29 Nov) nenhum mestre conseguia enviar proposta (trigger de turnos gravava texto em `jobs.status`). Os pedidos de Dezembro acabaram cancelados por isso.
- **O preço proposto pelo mestre passa a ser o cobrado.** `compute_service_total` usa a última proposta do mestre do job; antes, orçamentos cobravam só a deslocação.
- **Valor do serviço calculado no servidor** (trigger `service_requests_pricing`): catálogo/avaria × horas. O cliente deixou de poder escrever `service_amount`, mudar o serviço depois de haver job, alterar o valor de propostas ou o `price_proposed` do job.
- **Novas colunas em `service_requests`:** `catalog_id`, `hours`, `fulfillment_mode`, `urgency_chosen`, `diagnostic_only`.
- **Por hora:** o cliente escolhe as horas (1–12). **Híbrido:** mostra a faixa; o mestre pode propor até ao máximo sem plano pago.
- **Online / levar ao mestre / estafeta:** sem deslocação; online não exige mestre a 20 km; a app Pro mostra "Iniciar serviço" sem transporte nem chegada; a app Cliente mostra a morada do mestre (levar ao mestre) ou "combina pelo chat" (online).
- **Urgência:** sem escolha não há sobretaxa (antes aplicava ×1,3 de "Hoje").
- **"Pagar só deslocação/diagnóstico"** passa a ser pagamento real (escrow) via `/api/payments/charge` com `diagnostic: true`; antes fechava o pedido sem cobrar nada.
- **Estimativa** no ecrã do pedido voltou a funcionar (parâmetro errado).
- Bundles web publicados. **Nas lojas só com novos builds**; os builds antigos continuam a funcionar, mas o serviço do catálogo escolhido neles fica como "orçamento" (o mestre propõe o valor).
- **Testado** numa transacção revertida na base real: preços por tipo, proposta 3000 → cobra 3000, bloqueios do cliente, diagnóstico. **Não testado:** pagamento real ponta a ponta com o código novo.

## Actualização 12 Dez 2026 — login das apps deixou de revelar e-mails

- **Problema:** a RPC `resolve_login_email` estava aberta a `anon` e devolvia o e-mail de qualquer conta a partir do nome completo, do nome curto ou do telemóvel.
- **Feito:** migrations 0297 e 0298 aplicadas. A nova `resolve_login_email(identificador, senha)` só devolve o e-mail (`auth.users.email`) se a senha estiver certa; 5 falhas/15 min por identificador ou 30/15 min por IP bloqueiam (registo em `login_attempts` com prefixo `rpc:`). A versão de 1 argumento (builds antigos) já não consulta contas: só converte telemóvel no e-mail sintético `tel-258…@sememail.buedemestres.com`.
- **Triggers:** `anon`/`authenticated` deixaram de poder executar 3 funções de trigger SECURITY DEFINER. `pnpm security:verify` está todo a verde.
- **Apps v2 (Cliente e Pro):** `resolverEmailLogin` envia a senha (e a variante sem maiúscula inicial). Já no código; **nas lojas só com novo build**. Até lá, nos builds actuais, o login por e-mail e por telemóvel (contas sem e-mail) continua a funcionar, mas o login por **nome curto** deixa de funcionar.
- **Testado:** como `anon` pela API pública, nome curto → `null`; telemóvel → e-mail sintético; senha errada → `null`. Senha certa → e-mail, testado numa transacção revertida. Limite de 5 falhas confirmado. **Não testado:** login real na app com o novo código.

## Actualização 10 Dez 2026 — mestres grátis até 28 Fev 2027

- Feito: migration 0296 aplicada na base de dados. Comissão 0%, sem saldo mínimo, sem dívida e sem plano pago obrigatório até 28 Fev 2027 23:59 (Maputo). A 1 Mar 2027 volta tudo sozinho (20% / 10% trial). Data em `app_settings.master_fees_free_until`.
- App Pro: aviso "Grátis até 28 de Fevereiro de 2027" no início e nos planos. Já no site; nas lojas só com novo build da Pro.
- Resolvido: a migration 0295 (cadastro obrigatório) estava aplicada mas não registada em `_migrations`. Confirmado que todos os objectos existem e registada à mão; `db:migrate:new --dry-run` diz "Nada a aplicar".
- Não testado: um serviço real de ponta a ponta durante o período grátis (pagamento → libertação sem débito no saldo).

## Actualização 10 Dez 2026 — visual v2 em todos os ecrãs da app Cliente

- Feito: os 18 ecrãs secundários (pesquisar, categorias, pedido novo, a procurar, proposta de preço, mestre a caminho, confirmar, disputa, avaliar, suporte, chat, suporte-chat, ajuda-bot, reportar mestre, scan QR, termos, auth callback) passaram ao visual renovado (ScreenHeader, cartões brancos, cores do tema). A lógica não mudou.
- Já no site (buedemestres.vercel.app/apps/cliente-v2). Na Play Store só chega com novo build do Cliente (o build 9 em teste fechado ainda tem o visual antigo).
- Não testado com sessão iniciada: estados com dados reais (proposta de preço com orçamento, modais de contra-proposta/pagamento, mestre a caminho com mapa e ETA, a procurar com mestre aceite) e abrir serviço via /pedido/novo?servico=id. Vistos só no browser sem login.

## Actualização 10 Dez 2026 — pesquisa na app Cliente

- O ecrã **Pesquisar** da cliente-v2 passou a procurar categorias e serviços do catálogo (commit `dc00441`). Não se pesquisa mestres por nome (decisão do Afonso).
- Já está no site (bundle web). **Na app da Play Store só entra no próximo build do Cliente** (o build 9 ainda tem a pesquisa vazia).
- Não testado com sessão iniciada: abrir um serviço a partir da pesquisa (`/pedido/novo?servico=<id>`) deve cair no passo da descrição com o serviço escolhido.

## Actualização 28 Nov 2026 — P0 de segurança fechados

- **RLS/grants:** migration `0262_security_lockdown.sql` aplicada. As 83 tabelas da aplicação têm RLS; `anon` perdeu DML e acesso a tabelas sensíveis; as funções de dinheiro (`complete_payment`, `wallet_apply`, `purchase_boost`, `hold_job_payment`) deixaram de estar expostas a `anon`/`authenticated`.
- **Contas de teste:** migration `0263_remove_test_data.sql` aplicada. Contas `@teste.com` banidas no Supabase Auth, passwords web apagadas, carteiras de 10.000 MT zeradas e perfis despublicados.
- **Top-up automático:** removido. O carregamento manual fica `pending` até confirmação do admin em `/admin/pagamentos`.
- **Rate limiting:** login web com limite de 5 falhas/15 min por email+IP e 20/15 min por IP (`0264_login_rate_limit.sql`).
- **Catálogo:** `0265` activou os 9 itens "Diagnóstico / orçamento" e os 9 sintomas "Não sei o que preciso". Preços fixos/horários continuam inactivos até validação comercial.
- **Apps móveis:** `0266` corrigiu a inserção de notificações (sem `RETURNING`), criou o índice único de `push_subscriptions` e `0267`/`0268` corrigiram a visibilidade de perfis de empresa / mestre atribuído e a recursão de policies.
- **KYC admin:** a migration `0260_temporary_provider_access.sql` foi aplicada (faltava na base). A secção "Mestres pendentes sem documentos" voltou a funcionar. Depois da correcção `0270`, filtra contas activas com `role='provider'`; `nachingweya` aparece lá e `afonso.pene` não. A fila principal continua a mostrar apenas documentos submetidos (`verification_documents.status='pending'`).
- **Compatibilidade:** testados os fluxos directos das apps (cliente e prestador): leituras, pedidos, jobs, propostas, notificações, reviews, conversas, favoritos, push, presença e RPCs — todos passaram. Os APKs actuais continuam compatíveis com as alterações de servidor.
- **EAS:** `apps/cliente/eas.json` ganhou o profile `production` com as variáveis Supabase (antes só o `preview` as tinha).
- **Verificação:** `pnpm security:verify` valida RLS, grants, funções de dinheiro, contas de teste e views.
- **Excepção conhecida:** `spatial_ref_sys` é propriedade de `supabase_admin`; o role `postgres` não consegue activar RLS nem revogar o DML de `anon` nela. É metadata PostGIS (não dados de utilizadores), mas deve ser corrigida no dashboard/SQL como `supabase_admin`.

## Actualização 29 Nov 2026 — contas internas

- Migration `0270_fix_team_roles.sql` aplicada: `afonso.pene` passou a **cliente** e o perfil de provider dele foi removido (sem jobs/pagamentos associados); `nachingweya` mantém-se como **mestre**.
- `/verificacoes` mostra agora primeiro os **mestres activos sem documentos** e só depois os documentos submetidos. `nachingweya` já aparece na lista de verificação, mesmo com `pending_docs = 0`.
- Não foi necessário alterar metadados do Supabase Auth: o papel vem de `profiles.role`.
- **“Terminar sessão”** passou a estar visível no topo do superadmin e em todas as páginas do grupo admin (`/verificacoes`, `/configuracoes`, `/empresas`, `/tickets`, `/pagamentos`, `/relatorios`), para forçar novo login após mudanças de papel.
- **Acesso das contas internas redefinido:** `afonso.pene` (cliente) e `nachingweya` (mestre) voltam a ter palavra-passe no login web (`user_passwords`, que estava vazio para ambos) e no Supabase Auth (apps móveis). Sessões/refresh tokens anteriores e tentativas falhadas foram limpos. Não guardar a palavra-passe neste repositório.
- Login web reproduzido com sucesso para ambas as contas com a nova palavra-passe; o cookie `bdm_session` é emitido e a tentativa é registada como sucesso. O login de mestre agora redirecciona para `/pro/trabalhos` em vez de `/painel`.
- O `/entrar` passou a aceitar também o **nome de utilizador** (`afonso.pene`, `nachingweya`) e e-mails com maiúsculas; antes só aceitava o e-mail exacto em minúsculas, o que explicava “Dados inválidos” quando se introduzia o utilizador.
- O formulário de login deixou de depender de `useSearchParams`/Suspense e passou a ser renderizado no servidor; antes o HTML inicial mostrava apenas “A carregar…” e, se o hydration falhasse, não aparecia campo nenhum.
- **Causa real de “credenciais inválidas” nas apps v2:** `signInWithPassword` só aceita e-mail exacto e não normaliza entrada. Um espaço invisível (copiar/colar ou autofill), a primeira letra capitalizada pelo teclado móvel, ou o nome curto em vez do e-mail produziam `Invalid login credentials` mesmo com a palavra-passe correcta. Confirmado por teste directo: cada uma dessas variantes falhava; com a correcção abaixo, todas passam.
- Correcção aplicada: as apps v2 (Pro e Cliente) passam a fazer `trim()` em e-mail e senha, a aceitar nome curto através da RPC `resolve_login_email` (migração `0271`), a evitar capitalização automática no campo de senha (`autoCapitalize="none"`, `autoCorrect={false}`) e a tentar a variante com a primeira letra minúscula como fallback. Os bundles web foram republicados.
- O campo de e-mail passou a `autoComplete="off"` e o de senha a `autoComplete="new-password"` para impedir que o navegador preencha uma senha antiga guardada — causa mais provável do 400 restante, já que um teste automatizado no browser com o mesmo bundle e as credenciais correctas devolveu HTTP 200.
- Quando o login falha, o alerta mostra agora o e-mail enviado ao Supabase, o tamanho da senha e o código/mensagem de erro, para diagnóstico sem expor a senha.
- Após o utilizador confirmar apenas o comprimento (14) no alerta, as palavras-passe das duas contas internas foram rodadas para um valor novo e distinto: hashes actualizados em `user_passwords` (bcrypt) e `auth.users` (bcrypt via `crypt`), sessões/refresh tokens limpos e presença do mestre libertada. Validação: login directo Supabase `ok` para ambas; fluxo real no browser com os bundles publicados devolveu HTTP 200 e redireccionou para a home nas apps Pro e Cliente. A palavra-passe não está registada neste repositório.
- **Localização do cliente deixou de reaproveitar posições antigas:** `apps/cliente-v2/app/pedido/novo.tsx` pede sempre uma posição nova (`getCurrentPositionAsync` com `maximumAge: 0`), rejeita posições com mais de 60 s ou precisão pior que 200 m e nunca usa coordenadas fixas de Maputo. `a-procurar.tsx` também deixa de aplicar `-25.9680/32.5700` como fallback. Migration `0273` removeu a coordenada antiga do pedido cancelado da conta de teste.
- **Ecrãs baixos das v2 deixaram de cortar botões:** `paddingBottom` do frame passou a seguir os safe-area insets nas duas apps; os ecrãs com acções no fundo (`a-procurar`, `mestre-a-caminho`, `confirmar`, `reportar-mestre`, `scan-qr`, `oferta/[offerId]`, `carregar`, `qr`, `verificacao/aguardar`) passaram a ter `ScrollView`, e a altura mínima dos mapas baixou de 220 px para 140 px.
- **Scroll no browser de desktop:** o Expo Router mantém `body{overflow:hidden}`; com o rato nas margens fora da coluna da app, a roda não chegava ao `ScrollView`. `lib/desktopScroll.ts` reencaminha a roda para o contentor com mais conteúdo por percorrer nas duas apps v2. Reproduzido em 1280×720: antes `scrollTop=0` na margem, depois `scrollTop=339`.
- **Localização deixou de ser rejeitada por baixa precisão:** o limite de 200 m foi removido. Continuam a ser rejeitadas apenas posições guardadas (idade > 120 s). Quando o computador/devolve precisão pior que 200 m, a app pergunta ao utilizador se quer usar essa zona em vez de bloquear o pedido.
- **Causa da "Rua Doutor Almeida Ribeiro":** o login do site (`/entrar` → `/painel`) redirecionava o cliente para `/apps/cliente/entrar` (app v1), que tem coordenadas fixas de Maputo. Corrigido: `/painel` → `/apps/cliente-v2/entrar`, `redirects` em `next.config.ts` enviam `/apps/cliente*` e `/apps/pro*` para as v2, e o returnUrl do PaySuite passou a `/apps/cliente-v2`. Confirmado por CDP: login web terminava em `/apps/cliente/entrar`.
- **Morada pode ser corrigida pelo cliente:** no passo de localização da v2, rua e bairro passaram a campos editáveis, com aviso quando a precisão é pior que 200 m. Se o cliente alterar o texto, a app geocodifica a morada indicada e envia essas coordenadas. O campo "Bairro" do formulário Next deixou de ser `readOnly` com "Polana, Maputo" e passou a `address` editável.
- **Mapa de ajuste no browser:** `components/MapaSelecao.web.tsx` usa Leaflet + tiles do OpenStreetMap; o cliente arrasta o marcador ou clica no mapa e a rua/bairro são recalculados por reverse geocoding. No telemóvel continua a valer o GPS.
- **Tabela de preços activada:** migration `0274` activou os 6 serviços do catálogo que já têm valor de referência (4 por hora e 2 por faixa), além dos 9 itens de diagnóstico/orçamento. O pedido da v2 mostra esses serviços com preço no primeiro passo; escolher um pré-preenche descrição e categoria, reduzindo texto ambiguo. O preço não entra no texto livre (o validador anti-bypass bloqueia algarismos); fica visível na tabela e no cartão do serviço.
- **Botões de urgência com selecção visível:** "🚨 SOS" e "⏰ Hoje" passaram a responder ao toque e a mudar de cor quando seleccionados (vermelho para SOS, amarelo para Hoje); tocar de novo desselecciona. A escolha vai agora no pedido (`urgency`) em vez do valor fixo `sos`.
- **Proposta de preço deixou de falhar com `service_request_fields_immutable`:** `propor-preco.tsx` e `aguardar-pagamento.tsx` escreviam `budget_max` no `service_requests`, bloqueado pelo trigger `0262` para prestadores. O valor da negociação vive em `job_price_proposals`/`jobs`; o prestador passa a actualizar só o `status`. Confirmado no pedido `9a31d85a-042a-4eb0-8cbb-df8c48302083` com 400 repetido.

## Actualização 29 Nov 2026 — saque do mestre no piloto

- **Relato:** “mestre solicitou pagamento e não foi pago”. O job `e58dfa7c…` estava `completed`, o pagamento `released` e MT 11 creditados na carteira; o saque `BMPAYMX1PDHZM73NP` falhou na PaySuite e o valor foi devolvido (notificação `payout_failed` emitida). A carteira escondia o botão de repetir quando existia um saque falhado.
- **Saques continuam reais:** mesmo com `sandbox_mode=true` (só limita os valores dos serviços), o dinheiro entra por carregamento real e o saque para e-Mola/M-Pesa/banco é real. Não há simulação de payout.
- **Diagnóstico:** consulta protegida à PaySuite confirmou `BMPAYMX1PDHZM73NP` como `failed` sem motivo exposto pela API; o evento/estado do webhook passa a ficar em `payouts.failure_reason`, e falhas síncronas de criação já gravam a mensagem da PaySuite.
- **Correcção na carteira v2:** motivo da falha visível no cartão do serviço e botão “Tentar novamente” quando o saque falhou (`request_job_payout` apaga o registo `failed` e cria outro). O `payout_failed`/`payout_completed` continua a notificar.
- **Validação em produção:** novo saque real do mestre `7bd56597…`, `BMPAYMX1QIGE81XJT`, confirmado como `completed` na PaySuite (beneficiário `877981166`, titular Afonso). Notificação “Pagamento enviado” registada, ganhos debitados e saldo de operação intacto.

## Actualização 29 Nov 2026 — comissão da plataforma

- **Relato:** “falha grave — não houve nenhum desconto para a plataforma”. Confirmado: `job_payments` do job piloto tinha `commission_rate=0`, `commission_amount=0` e não existia linha em `platform_revenue`.
- **Causa:** a migration `0247` tinha forçado `trial_commission_rate=0`; o mestre estava em trial, por isso o charge calculou 0% e o release não gerou receita. A regra documentada é 10% durante o trial e 20% normal.
- **Correcção:** migration `0277` restaura 10%/20% e impede valores a zero. `apps/web/src/lib/rates.ts` agora ignora taxas inválidas ou zero e usa os defaults; o painel de configuração já não aceita valores abaixo de 1% nas duas taxas.
- **Job já pago:** a comissão de MT 1,10 (10% de MT 11) foi liquidada do saldo de operação do mestre, registada em `platform_revenue` e anotada em `job_payments.pricing_snapshot`. O saque real de MT 11 já feito não foi alterado — não há como desfazer o e-Mola.
- **Validação:** `commission_rate=0.1000`, `commission_amount=1.10`, `commission_from_wallet=1.10`, uma linha de receita de MT 1,10 e saldo de operação do mestre de MT 9,90.

## Actualização 29 Nov 2026 — regras operacionais do piloto

- Migration `0278` aplicada: saldo a zero bloqueia novos pedidos (mesmo em sandbox), o mestre só recebe pedidos cuja carteira cobre a comissão, turno único por negociação, aceite invisível para os rivais, prioridade dos planos no despacho e preços fora do catálogo só com plano pago (excepto MT 11 em sandbox).
- Migration `0279` aplicada: comissão sobre `serviço + deslocação`; ganhos mostram o valor integral libertado e a comissão sai do saldo de operação (com dívida se falhar); estorno por atraso do cliente devolve 80% e retém 20%; tolerância de 2 min para `processing`; prazos 5/10/15 min executados pelo polling das APIs.
- Rotas actualizadas: `charge` exige turno do cliente, grava breakdown e dá 15 min para pagar; `job-payment` não falha antes de 2 min; `status`/`cancel` chamam as expirações; `release` usa `settle_job`.
- A contra-proposta do cliente deixou de chamar `set_negotiation_turn` antes de inserir: o trigger da BD valida o turno, transfere a vez e aplica o limite de rondas. A carteira v2 deixou de somar duas vezes a comissão.
- Pendente de validação em produção após deploy: fluxo completo com um pedido novo (proposta → contra-proposta → pagamento → aceitação → conclusão → saque), incluindo os três prazos.

## Actualização 29 Nov 2026 — catálogo, avarias e preços por área (`0281`)

- Migration `0281` aplicada: `pricing_rules.kind='service'` com `fixed_amount`, precedência área+serviço → área+categoria → área → serviço → categoria → global. Área = `districts`; a localização actual continua a ser usada para a deslocação.
- `/precos` passou a criar/editar/desactivar serviços em `service_catalog`, criar/editar/eliminar regras de preço por área, criar/editar/eliminar avarias em `service_faults` e alterar a regra global de deslocação. Todas as alterações ficam em `audit_logs`.
- Preços deixaram de vir de texto livre: `compute_service_total()` é chamado por `charge`, proposta do mestre e ecrã de pagamento; os números `250`/`800`/`150`/`950` saíram das apps v2.
- Taxa de diagnóstico sai de `diagnostic_fee_for_request()` (regra configurável). No fluxo “problema diferente”, o pedido fica `service_amount=0`/`fault_id=null` e o pagamento entra no escrow normal.
- `/configuracoes`: o papel `admin` já pode alterar comissões, trial, multas, escrow e estornos (saques só superadmin desde 28 Dez); a divisão de receita entre sócios continua só para superadmin (tanto na UI como na validação da Server Action).
- **Pendente de validação em produção:** criar uma regra de preço por área em `/precos`, confirmar a estimativa no cliente, a proposta do mestre e o pagamento MT 11 em sandbox; confirmar que um `admin` (não superadmin) consegue guardar taxas.
- **Limitação conhecida:** regras `kind='service'` com `catalog_id` afectam a estimativa; o total final do pedido usa `fault_id`/área/categoria porque `service_requests` não guarda `catalog_id`. Para preço fixo por serviço no cobrança, usar regra por área+categoria/ávria.

## Estado actual

- Apps v2 (cliente/pro) criadas e a correr em paralelo com as v1.
- Home, login, conta e tabs principais das v2 com layout novo.
- Migrações `0254`–`0259` aplicadas (pagamentos, split, catálogo, sintomas, lotes).
- Auth das APIs fechada: cookie web ou Bearer Supabase JWT.
- Apps v1 e v2 passaram a enviar o JWT (`apiFetch`).
- APKs v1/v2 reconstruídos com a auth nova.
- Links web das v2 publicados para iPhone.

## P0 — antes de produção

1. **RLS/grants da base de dados** — ✅ **fechado** pela migration `0262` (83 tabelas com RLS, `anon` sem DML, funções de dinheiro revogadas). Excepção: `spatial_ref_sys` (metadata PostGIS, owned by `supabase_admin`).
2. **Remover/rodar contas de teste** `@teste.com` e `password123` — ✅ **fechado** pela migration `0263`.
3. **Remover o top-up automático da web** — ✅ **fechado**: `createTopUpPayment` deixa o pagamento `pending` até confirmação do admin.
4. **Rate limiting** — ✅ login web protegido (`0264`) e login das apps (`0297`, 5 falhas/15 min). **Falta (dashboard Supabase):** rever os limites do Supabase Auth (Authentication → Rate Limits).

## P1 — fluxo novo

5. ✅ **Coberto pelo fluxo actual** (decisão 12 Dez): a deslocação entra no total da proposta (`0299`), a conclusão usa QR (`job_qr_tokens`) em vez de PIN e o release faz o split. `job_charges` fica só para builds antigos.
6. ✅ **Coberto:** a "reclassificação no local" é a proposta do mestre depois do diagnóstico (contra-proposta / recusar / pagar só diagnóstico). Trabalho extra → aditamento.
7. ✅ **Não necessário:** os saques são enviados um a um e automaticamente (`payout_dispatch`); lotes diários só se a PaySuite o exigir.
8. Activar catálogo e preços por categoria — ✅ painel `/precos` cria serviços, avarias e regras por área sem deploy (`0281`); preços fixos/horários entram activos conforme definido pelo admin.
9. Preencher sintomas e regras de preço por categoria/distrito — ✅ regras por área configuráveis em `/precos`; validar em produção com o pedido piloto.
10. Actualizar UI v2: sintomas, catálogo, orçamento, reclassificação, PIN.
11. Migrar ecrãs secundários das v2 para o visual novo.
12. ✅ Canais Pusher privados (`private-job-*`, `private-provider-*`) com `/api/pusher/auth`. O Pusher ainda não está configurado em produção (sem `PUSHER_*` na Vercel): sem ele, o mapa no site não actualiza em tempo real; as apps usam o Supabase.

## P2 — lançamento

13. ✅ Projectos EAS das v2 em `afonsinhobrown` (login desta máquina já é essa conta).
14. Gerar APK universal/32-bit e builds de produção com keystore próprio.
15. Preparar iOS/TestFlight (conta Apple Developer).
16. Testes em telemóveis reais: GPS background, câmara/KYC, push, QR, pagamentos.
17. Testes E2E dos fluxos e excepções (cancelamento, no-show, recusa de PIN).
18. Actualizar README/docs e limpar artefactos antigos.

## Links web temporários

- Cliente v2: https://buedemestres.vercel.app/apps/cliente-v2
- Pro v2: https://buedemestres.vercel.app/apps/pro-v2

São links web (Safari/Chrome), não App Store/TestFlight. Para iPhone nativo é necessário Apple Developer/TestFlight.

## Build de APKs (quando for necessário)

```bash
# Apps v2 (as que estão nos APKs mais recentes)
cd apps/cliente-v2
npx eas build -p android --profile preview      # APK interno/universal
npx eas build -p android --profile production   # AAB para Google Play

cd ../pro-v2
npx eas build -p android --profile preview
npx eas build -p android --profile production

# Apps v1 (mantidas em paralelo)
cd ../cliente
npx eas build -p android --profile preview
npx eas build -p android --profile production

cd ../pro
npx eas build -p android --profile preview
npx eas build -p android --profile production
```

Os perfis `preview` geram APK; os `production` geram AAB para a loja. É necessário ter sessão EAS e as credenciais/keystore configuradas. Os APKs arm64 locais em `apk/` não incluem 32-bit; para cobrir telemóveis antigos, usar o build EAS `preview` (universal) ou configurar `reactNativeArchitectures=armeabi-v7a,arm64-v8a`.

> **Bloqueio actual do EAS:** o login desta máquina é `incubadoraservicos` e tem acesso a `incubadoraservicoss-team` (apps v1), mas **não** a `afonsinhobrown` (apps v2). Para gerar APKs v2, fazer `eas login` com a conta `afonsinhobrown`; ou criar projectos novos em `incubadoraservicoss-team` e actualizar `owner`/`extra.eas.projectId` nos `app.json` das v2.
## P3 � Google Play Store (pr�ximos passos)

**Estado t�cnico atual (j� conclu�do):**
- **Target SDK 35** configurado em pps/cliente-v2/app.json via expo-build-properties. A Google exige API 35+ para apps novas/atualiza��es desde 31/08/2025.
- **AAB de produ��o** gerado pelo EAS (profile production). Link de download: https://expo.dev/artifacts/eas/Ghy8oy6VElTB61IGb4JA2eLtsfWcdhzPkp9IgFkyR0Q.aab
- **APK preview** (sideload) dispon�vel: https://expo.dev/accounts/afonsinhobrown/projects/bue-de-mestres-cliente-v2/builds/f5f7f806-d251-4a46-93d5-dc58d82c48e6 � versao instal�vel sem Play Store.
- **versionCode** = 6 (incrementado automaticamente pelo EAS).

**Passos na Google Play Console (para executar noutra m�quina ou continuar):**
1. **Criar app** nova no Play Console, pacote: mz.buedemestres.cliente.v2.
2. **Ficha da app:** t�tulo, descri��o longa, screenshots (8 fotos 720x1280+), v�deo opcional.
3. **Pol�tica de Privacidade:** URL p�blica � o site pps/web j� tem p�ginas privacidade e 	ermos em pps/web/src/app/(public)/privacidade/page.tsx e 	ermos/page.tsx. Usar https://buedemestres.vercel.app/privacidade (ou dom�nio pr�prio ap�s confirma��o).
4. **Data Safety:** marcar coleta de dados: localiza��o (precisa de consentimento), c�mera, notifica��es. Indicar que n�o vendemos dados para terceiros. Preencher as perguntas sobre criptografia, exclus�o, etc.
5. **Permiss�es:** declarar ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION, CAMERA � j� vno pp.json/google-services.json.
6. **App signing by Google Play:** Como o app � novo, a Console obriga a usar "App signing by Google Play". O EAS j� tem keystore configurada (umSQY6d5Xc). No upload do AAB, a Console vai comparar o certificado com o da conta do developer; se for a primeira vez, ser� pedida a "Upload signing certificate" (pode ser a do pr�prio EAS). Geralmente basta marcar "Use the same signing key for future updates".
7. **Upload AAB:** Arrastar o ficheiro Ghy8oy6VElTB61IGb4JA2eLtsfWcdhzPkp9IgFkyR0Q.aab para o track Internal testing primeiro. Fazer upload e aguardar processamento (poucos minutos).
8. **Internal testing:** adicionar emails de testadores (ex: contas internas fonso.pene, 
achingweya), gerar links de teste, instalar e validar que o app abre, c�mera/localiza��o funcionam, login com Supabase JWT funciona.
9. **Review and rollout:** ap�s teste interno bem-sucedido, mudar track para Production e publicar. A revis�o da Google pode levar de algumas horas a alguns dias.

**Lembretes importantes:**
- O google-services.json do cliente-v2 tem package_name: mz.buedemestres.cliente.v2 � coincide com o pacote da app.
- Caso a Console pe�a "Enable app signing", usar a mesma keystore do EAS (umSQY6d5Xc) para consist�ncia em futuras atualiza��es.
- Depois de publicado, futuros builds de produ��o devem usar eas build -p android --profile production para gerar AAB alinhado com a Console.
- O APK preview � para piloto interno (sideload) e nao substitui o processo da loja.

*"Depois de publicado, o piloto continua via APK sideload para os primeiros utilizadores; a Play Store � a fase seguinte, conforme documento PILOTO_LANCAMENTO.md."*

