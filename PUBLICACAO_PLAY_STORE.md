# Publicação na Google Play — passos finais

**Actualizado:** 15 Dez 2026

## Estado na Play Console (9 Dez 2026)

Apps: **Bué de Mestres** (`mz.buedemestres.cliente.v2`) e **Bué de Mestres Pro** (`mz.buedemestres.pro.v2`), conta de desenvolvedor Tecnoincubadora.

- **Conteúdo do app:** "Tudo em dia" nas duas.
  - Login de revisão, política de privacidade, anúncios: não, ID de publicidade: não.
  - Público: 18+. Classificação IARC feita.
  - Segurança dos dados: 10 tipos, sem partilha com terceiros, eliminação de conta por https://buedemestres.vercel.app/eliminar-conta.
- **Configurações da loja:** categoria Casa e lar (Cliente), Empresa (Pro); contacto tecnoincubadora.info@tecnoincubadora.org e https://buedemestres.vercel.app.
- **Ficha da loja:** completa nas duas. Ícone e gráfico de destaque rotulados como gerados por IA (o logo foi feito com IA); capturas não.
  - Ficheiros em `play-store-upload/graphics` e `play-store-upload/screenshots`.
- **Testadores:** lista de e-mails "Testadores" (44), partilhada pelas duas apps. Feedback: tecnoincubadora.info@tecnoincubadora.org.
- **Teste interno:** Cliente build 9; Pro build 13 (publicado a 10 Dez).
- **Teste fechado (Alpha), todos os países, lista "Testadores":**
  - Cliente build 9 — **aprovado e activo** (10 Dez).
  - Pro build 12 — aprovado e activo (10 Dez). **Pro build 13 enviado para revisão a 10 Dez.**
- **Pro build 13 (commit `8f027ee`):** cadastro do mestre obrigatório para aceitar pedidos (dados pessoais, serviços que presta, documentos BI + selfie); escolha de serviços; "Carregar saldo" nas apps nativas abre https://buedemestres.vercel.app/pro/carteira/carregar. Migração `0295` aplicada no Supabase de produção pelo SQL Editor (a BD de `.env.local` é uma cópia antiga no Neon).
- **15 Dez: Cliente build 15 e Pro build 17 enviados para revisão** (teste fechado Alpha, targetSdk 36). Os builds 10/14 de 10 Dez tinham targetSdk 34 (o `.easignore` enviava as pastas `android/` antigas) e foram descartados; o rascunho do build 10 foi substituído. Plano EAS pago a 15 Dez.
  - Cliente 15: visual v2 em todos os ecrãs + pesquisa por serviços.
  - Pro 17: grátis para mestres até 28 Fev 2027; aceitar pedidos sem cadastro completo.
- **21 Dez: Cliente build 18 e Pro build 22 enviados para revisão** (Alpha, targetSdk 36, carregados à mão; código em `2c30699`): género no perfil, deep-link das notificações, negociação e confirmação de pagamentos; na Pro também carteira «Sacar tudo», planos/boosts com validade. Antes estavam activos o Cliente 17 e a Pro 21.
- **Testadores a 21 Dez (Painel):** Cliente 12 há 6 dias; Pro 12 há 3 dias; SOLLO 12 há 10 dias; Ki Ki 9 (faltam 3 para começar a contar).
- **Webhook PaySuite (21 Dez):** `https://buedemestres.vercel.app/api/webhooks/paysuite` responde e rejeita chamadas sem assinatura ("invalid signature"); `PAYSUITE_WEBHOOK_SECRET` existe em produção na Vercel. Falta confirmar no painel da PaySuite que o URL configurado é este.
- **19 Dez: Pro build 21 enviado para revisão** (Alpha, targetSdk 36, carregado à mão): notificação de novo pedido abre o pedido certo (`62b5fab`); mestre vê pedido cancelado antes de aceitar (`d17a698`, 0309). A Pro 20 já estava aprovada e activa.
- **18 Dez: Cliente build 17 e Pro build 20 enviados para revisão** (teste fechado Alpha, targetSdk 36, carregados à mão). Cliente 17: aviso «Conta já existe» (`d04f062`). Pro 20: OCR do BI, envio de documentos corrigido, selfie mais rápida (`9e6f392`). Antes disso estavam activos o Cliente 15 e a Pro 18.
- **Testadores a 18 Dez (Painel):** Cliente 12 há 3 dias; Pro 12 há 1 dia. Faltam os 14 dias seguidos em cada uma.
- **15 Dez (tarde): Pro build 18 (versionCode 18, commit `6e01903`) concluído com sucesso** — fix da captura da selfie + fallback da galeria (`12ed062`). Build EAS: https://expo.dev/accounts/afonsinhobrown/projects/bue-de-mestres-pro-v2/builds/28d50bcf-150f-4f7d-8121-b843d457c63b (11m21s). O envio automático `eas submit` falhou por falta de Google Service Account Key configurada no EAS (`Google Service Account Keys cannot be set up in --non-interactive mode`); o upload foi feito à mão na Play Console (ver abaixo). AAB de referência em `play-store-upload/bue-de-mestres-pro-b18.aab`.
- **Testadores a 17 Dez 2026 (Play Console):** lista "Testadores" com **72 e-mails** (novos a 17 Dez: nilzabuana337, aperengue81, cellacouto92, munavejunior0, mainlab453, americo.mavie, alcidio.francisco87, niniaangelo @gmail.com; enviado convite por e-mail com os links de teste). A 15 Dez eram 64 (Cliente 10, Pro 10 a participar; novos nesse dia: vozactiva5, info.amazinbox, eliasgodfreypedro, eufrednal, gomes.enosse, jjfagir, messiasd4, jalabreu @gmail.com). Lista "Testadores Ki Ki" sem alterações. ndlelene@gmail.com faz a Play Console recusar a gravação ("Não foi possível salvar as alterações"): ficou de fora até se confirmar o endereço.
- **15 Dez (tarde): Pro build 18 carregado à mão na faixa Alpha e publicado** (nome «18 (1.0.0)», notas pt-PT sobre a correção da selfie e a alternativa da galeria). Único aviso: falta o ficheiro de desofuscação (não bloqueia). Os testadores passam a receber o 18.
- **Testadores a 15 Dez (tarde, Painel):** a Cliente já cumpre os 12 (falta completar os 14 dias); a Pro tem 10 (faltam 2 para começar os 14 dias).
- A base de dados de `.env.local` é o Supabase de produção (`mhipgiiwcsuhtsnbpttv`), não uma cópia no Neon.
  - Links de convite (o testador abre no telemóvel com a conta Google que está na lista, aceita e instala):
    - Cliente: https://play.google.com/apps/testing/mz.buedemestres.cliente.v2
    - Pro: https://play.google.com/apps/testing/mz.buedemestres.pro.v2
  - A 10 Dez (tarde): **Cliente 7 testadores, Pro 5** a participar (precisam de 12 cada um). A lista "Testadores" é provisória e vai ser trocada.

**Pro sem localização em segundo plano:** as versões 10 e 11 pediam `ACCESS_BACKGROUND_LOCATION` / serviço de localização em primeiro plano, o que obriga a uma declaração com vídeo. O código que usava isso nunca era chamado, por isso foi retirado: permissões bloqueadas em `app.json` e o `LocationTaskService` do expo-location removido pelo plugin `apps/pro-v2/plugins/withoutLocationService.js`. Se no futuro a Pro precisar de localização com a app fechada, será preciso repor isto e fazer a declaração na Play Console.

**Próximos passos:**
1. **Pro build 18:** publicado no Alpha a 15 Dez. Confirmar que os testadores recebem a atualização e arranjar mais 2 testadores para a Pro. (Alternativa para automatizar os próximos envios: configurar uma Google Service Account Key no EAS para o projeto Pro.)
2. Trocar a lista de testadores (se for o caso) e enviar os links de convite.
3. Os testadores aceitam o convite (link de opt-in do teste fechado) e instalam. Mínimo 12 testadores activos durante 14 dias seguidos, em cada app.
4. Depois dos 14 dias: pedir acesso à produção no Painel de cada app.
5. Antes de submeter qualquer coisa para revisão: confirmar com o Afonso.

## Feito

- **Cliente v2:** target SDK 35 (Android 15) configurado. Há um AAB de produção no EAS, com versionCode 6.
- **Pro v2:** target SDK 35 configurado (commit `51be995`). Textos dos planos reescritos como "planos de pedidos", pagos com o saldo (commit `019fe0e`).
  - O build de produção `e6c63728-a047-49cc-9176-1d1f76fea02d` (versionCode 8) foi lançado no EAS. Confirmar que terminou: https://expo.dev/accounts/afonsinhobrown/projects/bue-de-mestres-pro-v2/builds/e6c63728-a047-49cc-9176-1d1f76fea02d
- **Play Billing:** decidido **não usar**. Todo o dinheiro entra pela PaySuite (M-Pesa, e-Mola, cartão). A comissão e os planos são pagos com o saldo e estão ligados a serviços físicos, como na Yango, Uber e Bolt.
  - Se a Google contestar na revisão, a resposta é esconder o botão "Ativar plano" no Android e activar o plano pelo site ou pelo admin.
- **Eliminação de conta (base de dados):** migração `migrations/0294_eliminar_conta.sql` **aplicada em produção** e testada.
  - A função `delete_user_account(profile_id)` bane o login, apaga sessões, senha web, dados pessoais, localização, push, notificações e favoritos, e despublica o mestre.
  - O histórico financeiro fica guardado, anonimizado.
  - A eliminação é recusada se houver um trabalho em curso.
  - Só o servidor pode chamar a função (está revogada para `anon` e `authenticated`).

## Falta fazer (por ordem)

### 1. Libertar espaço no disco C:
O disco ficou a **0 bytes livres**, e foi por isso que o trabalho parou. O cache do Gradle (`%USERPROFILE%\.gradle\caches`, ~3,9 GB) pode ser apagado sem perder nada.

### 2. Eliminação de conta — completar (obrigatório na Play Store)
- [ ] Rota `apps/web/src/app/api/account/delete/route.ts` (POST).
  - Autenticação: `requireApiActor`.
  - Chamar `select public.delete_user_account($1)` com `actor.userId`.
  - Se o resultado for `active_job`, responder 409. Se for `deleted`, responder `{ok:true}`.
  - Na web, chamar também `deleteSession()`.
- [ ] Página pública `apps/web/src/app/(public)/eliminar-conta/page.tsx`. Deve dizer:
  - como eliminar (na app: Perfil → Eliminar conta; no site, depois de entrar na conta; por e-mail);
  - o que é apagado e o que é guardado;
  - incluir um botão com confirmação para quem já entrou na conta.
  - **Este URL é o que se indica na Play Console:** `https://buedemestres.vercel.app/eliminar-conta`
- [ ] Botão **"Eliminar conta"** no perfil das duas apps:
  - `apps/cliente-v2/app/` (ecrã de perfil/conta) e `apps/pro-v2/app/perfil.tsx`;
  - pedir confirmação e chamar `apiFetch('/api/account/delete', { method: 'POST' })`;
  - se correr bem, terminar a sessão no Supabase e voltar ao login.
- [ ] Acrescentar uma secção "Eliminação de conta" em `apps/web/src/app/(public)/privacidade/page.tsx` com o link para `/eliminar-conta`.

### 3. Nome das apps (sem "v2")
- [ ] `apps/cliente-v2/app.json`: mudar `"name"` para `"Bué de Mestres"`.
- [ ] `apps/pro-v2/app.json`: mudar `"name"` para `"Bué de Mestres Pro"`.
- Os pacotes (`mz.buedemestres.cliente.v2` / `mz.buedemestres.pro.v2`) **ficam como estão**. Não aparecem ao utilizador e não se podem mudar depois de publicar.

### 4. Webhook da PaySuite
- [ ] No painel da PaySuite, confirmar que o webhook aponta para `https://buedemestres.vercel.app/api/webhooks/paysuite`.
- [ ] Na Vercel, confirmar que estão definidas as variáveis `PAYSUITE_WEBHOOK_URL` e o segredo da assinatura.
- No teste real de MT 11 o webhook não chegou. Sem ele, o saldo só é creditado quando a app consulta o estado do pagamento.

### 5. Gerar os AAB finais (depois dos pontos 2 e 3)
```bash
cd apps/cliente-v2 && npx eas build -p android --profile production
cd ../pro-v2      && npx eas build -p android --profile production
```
É preciso ter sessão no EAS com a conta `afonsinhobrown` (`npx eas whoami`).

### 6. Play Console (para cada app)
1. **Conta de programador** (25 USD).
   - Se for **pessoal e nova**, a Google exige um teste fechado com **12 testadores durante 14 dias** antes de libertar para produção.
   - Uma conta de **organização** não tem esta exigência, mas precisa de um número D-U-N-S.
2. **Criar a app** com o nome "Bué de Mestres" ou "Bué de Mestres Pro", gratuita.
3. **Ficha da loja:**
   - ícone 512×512;
   - imagem de destaque 1024×500;
   - pelo menos 4 capturas de ecrã do telemóvel;
   - descrição curta (até 80 caracteres) e descrição longa.
4. **Política de privacidade:** `https://buedemestres.vercel.app/privacidade`
5. **Eliminação de conta:** `https://buedemestres.vercel.app/eliminar-conta`
6. **Segurança dos dados (Data Safety)** — dados recolhidos:
   - nome, e-mail e telefone;
   - localização exacta;
   - fotografias;
   - histórico de pagamentos;
   - identificadores do dispositivo (push).
   - Respostas: dados cifrados em trânsito, utilizador pode pedir eliminação, não vendemos dados.
7. **Classificação de conteúdo** (questionário) e **público-alvo**: 18+.
8. **Pro v2 — declaração de localização em segundo plano:** é exigido um vídeo curto a mostrar porque o mestre precisa da localização com a app fechada (para receber pedidos próximos).
9. **Acesso para a revisão:** dar à Google uma conta de teste de cliente e outra de mestre, com instruções.
10. **App signing by Google Play:** aceitar. O EAS assina o AAB com a chave de upload.
11. Carregar o AAB em **Teste interno**, instalar e testar (login, GPS, câmara, pagamento MT 11).
    - Depois passar para **Teste fechado** ou **Produção** e submeter para revisão (de horas a alguns dias).

### 7. Depois de publicar
- Cada actualização é um novo `eas build --profile production`. O versionCode sobe automaticamente.
- Pode usar-se `npx eas submit -p android` para enviar o AAB directamente para a Play Console.
