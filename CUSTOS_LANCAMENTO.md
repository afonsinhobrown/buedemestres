# Custos antes do lançamento — Bué de Mestres

**Data:** 28 Nov 2026  
**Câmbio usado:** 1 USD ≈ 63,74 MZN (MT)  
**Preços:** consultados nas páginas oficiais nesta data; não incluem IVA/impostos locais e podem mudar.

> Objectivo: saber o que **tem de estar pago/activo antes de lançar**, o que é mensal e o que só deve ser ligado quando houver volume. No fim há a ordem correcta para não bloquear o lançamento.

---

## 0. Resumo em 30 segundos

| Cenário | Custo inicial/ano 1 | Custo mensal fixo | Para quem |
|---|---:|---:|---|
| **A. Arranque enxuto (recomendado)** | **$675–694** (≈ 43.000–44.300 MT) | **$45/mês** (≈ 2.870 MT) | Vercel Pro + Supabase Pro + contas das lojas + domínio |
| **B. Com folga para iterar** | **$1.143–1.162** (≈ 72.900–74.100 MT) | **$84/mês** (≈ 5.350 MT) | A + Expo Starter + Resend Pro |
| **C. “Tudo ligado” (evitar)** | **$1.911–1.930** (≈ 121.800–123.000 MT) | **$148/mês** (≈ 9.430 MT) | A + Expo + Resend + Pusher pago + Neon pago |

O cenário A já cobre **web, base de dados, backups, Android, iOS e domínio**. O B só faz sentido se estiveres a fazer muitos builds/emails por mês. O C mostra o desperdício de manter **Neon + Pusher pagos** sem necessidade.

**Custos variáveis por transação:** PaySuite cobra **5,5% a 7%** por pagamento (detalhe na secção 4). Isto não é mensalidade, mas tem de entrar no preço dos planos/destaques.

---

## 1. Contas e taxas únicas/anuais

| Item | Tipo | USD | MZN aprox. | Obrigatório? | Notas |
|---|---|---:|---:|---|---|
| **Google Play Console** | única | **$25** | 1.593 MT | Sim (Android) | Taxa única, não reembolsável. Conta de **organização** exige D-U-N-S (grátis). |
| **Apple Developer Program** | anual | **$99/ano** | 6.310 MT | Sim (iOS) | Conta de organização exige D-U-N-S, site público e email no domínio da empresa. Há isenção para ONG/educação/governo que cumpram requisitos. Se abrires como individual, o vendedor aparece com o teu nome pessoal. |
| **Domínio .com** (`buedemestres.com`) | anual | **$11–22/ano** | 701–1.402 MT | Sim | Neste momento **não resolve**; trata como não registado e confirma no registrador. Registar em nome da empresa. |
| **Domínio .co.mz** (opcional) | anual | **2.400 MT/ano** | 2.400 MT | Recomendado | Preço da REGISTAR. Dá confiança local; podes manter o .com como principal e redireccionar o .co.mz. |
| **Email profissional no domínio** | anual | **$0–8,40/ano** | 0–535 MT | Sim para Apple org | Zoho Mail Free (até 5 utilizadores, 5 GB) chega para começar; Mail Lite fica ~$0,70/utilizador/mês (preço África/ME). Se já usares Google Workspace, conta ~$7/utilizador/mês. |
| **D-U-N-S Number** | única | **$0** | 0 MT | Sim para contas de organização | Pedir directamente à Dun & Bradstreet; é gratuito. Não pagar intermediários. Demora 1–2 semanas. |
| **Conta bancária + cartão internacional** | variável | — | — | Sim | Necessário para pagar Vercel/Supabase/Apple/Google em USD e receber payouts. Confirma fees de câmbio do banco. |

**Subtotal ano 1 (com .com e Zoho Free):** **$135–154** ≈ **8.600–9.800 MT**  
**Se adicionares .co.mz:** +2.400 MT/ano.

---

## 2. Infraestrutura mensal

| Item | USD/mês | MZN/mês | Obrigatório? | Porquê |
|---|---:|---:|---|---|
| **Vercel Pro** | **$20** | 1.275 MT | **Sim** | O plano Hobby é explicitamente para uso **pessoal/não comercial**. O site é comercial, logo precisa de Pro. Inclui 1 developer seat e $20 de crédito. |
| **Supabase Pro** | **$25** | 1.593 MT | **Sim/recomendado** | Base de dados, Auth, Storage (documentos KYC) e Realtime. Inclui 8 GB de DB, 100 GB de storage e **backups diários de 7 dias**. O Free pausa após 1 semana de inactividade e **não tem backups**. |
| **Neon** | $0–15 | 0–956 MT | **Não** | Ver secção 5. Só faz sentido se for a base de dados principal. Não pagar Neon **e** Supabase ao mesmo tempo. |
| **Firebase (FCM)** | $0 | 0 MT | Não | As notificações push via FCM são gratuitas. Não activar Blaze sem necessidade. |
| **Resend** | $0–20 | 0–1.275 MT | Não | Free: 3.000 emails/mês (100/dia), suficiente para o arranque. Pro ($20) só se precisares de mais volume/domínios. |
| **Pusher** | $0–49 | 0–3.123 MT | Não | Free: 100 ligações simultâneas e 200k mensagens/dia. Para o piloto chega. Se precisares de mais, $49/mês — ou remove e usa Supabase Realtime. |
| **Expo / EAS** | $0–19 | 0–1.211 MT | Não | Free: 15 builds Android + 15 iOS/mês e 1.000 MAU de updates. Chega para lançar 2 apps. Starter ($19) só se o limite/queue apertar. |
| **Mapas (OSM/tiles)** | $0–25 | 0–1.594 MT | Não | O código actual usa OSM/WebView, sem custo. Para produção com volume, usa um provedor de tiles/geocoding; define alerta de gasto. |

**Subtotal obrigatório:** **$45/mês** ≈ **2.868 MT/mês** (Vercel Pro + Supabase Pro).  
**Ano 1 completo (cenário A):** $45 × 12 + $135–154 = **$675–694** ≈ **43.000–44.300 MT**.

> Se entrares com mais um developer na Vercel: +$20/mês por seat.  
> Se precisares de mais compute no Supabase: +$10–15/mês (Micro → Small).  
> Dentro dos limites de arranque, não precisas de PITR ($100/mês) nem domínio custom do Supabase ($10/mês).

---

## 3. Opcionais — só ligar quando doer

| Item | Custo | Quando ligar |
|---|---:|---|
| **Expo Starter** | $19/mês | Quando os 15 builds/mês ou a fila lenta atrapalharem. |
| **Resend Pro** | $20/mês | Quando passares de 100 emails/dia ou 3.000/mês. |
| **Pusher Startup** | $49/mês | Só se ultrapassares 100 ligações simultâneas. Alternativa: migrar o tracking para Supabase Realtime. |
| **Neon Launch** | ~$15/mês típico | Só se o Neon for a DB principal. Não recomendo manter os dois. |
| **Provedor de tiles/geocoding** | $0–25/mês | Se o mapa OSM ficar lento/instável ou precisares de rotas/ETA. |
| **KYC comercial (API)** | Por verificação | No arranque, faz verificação manual no admin; só contrata API quando o volume justificar. |
| **Sentry / monitorização** | $0 (free tier) | Recomendado, mas não bloqueia o lançamento. |
| **Design de ícones/screenshots** | $0–? | Podes fazer internamente; contrata só se a qualidade da ficha da loja for crítica. |
| **Marketing de lançamento** | Variável | Não é infraestrutura; define um valor com a RFL (ads, flyers, activação de mestres). |

---

## 4. Custos variáveis por transação (os que mais pesam)

### 4.1 PaySuite

A PaySuite **não cobra adesão nem mensalidade**. Cobra por transacção:

| Método | Taxa plataforma | Taxa gateway | **Total** | Exemplo em 1.000 MT |
|---|---:|---:|---:|---:|
| **M-Pesa** | 3% | 3% | **6,0%** | 60 MT |
| **e-Mola** | 3% | 3% | **6,0%** | 60 MT |
| **Mkesh** | 3% | 2,5% | **5,5%** | 55 MT |
| **Visa/Mastercard** | 3% | 4% | **7,0%** | 70 MT |

- **Saques:** taxa mínima de 100 MT por transferência bancária e 1 MT por mobile money; o valor exacto varia com o montante/canal — confirma a tabela actual.
- Isto tem de estar embutido no preço dos planos, destaques e carregamentos. Se cobras 500 MT e recebes por M-Pesa, ficam ~470 MT.

### 4.2 Comissão das lojas (só se venderes planos dentro da app)

| Loja | Taxa | Quando se aplica |
|---|---:|---|
| **Apple App Store** | **15%** (Small Business Program) ou **30%** (standard) | Subscrições/planos digitais vendidos dentro da app iOS via In-App Purchase. |
| **Google Play** | **15%** em subscrições; **15%** nos primeiros $1M/ano; **30%** acima | Planos digitais vendidos com Play Billing. |

- Se venderes os planos **fora da app** (web/PaySuite), podes evitar a comissão — mas a Apple pode rejeitar se a app permitir comprar/usar conteúdo digital sem IAP. **Decide isto antes de submeter.**
- Se usares IAP, o PaySuite deixa de ser usado para essa compra e passas a pagar 15–30% à loja.

### 4.3 Outros

- **Cartão/FX:** pagar serviços em USD com cartão moçambicano pode custar ~3–5% de câmbio/taxa. Confirma com o banco.
- **IVA/retensões:** o sistema actualmente **não modela IVA nem retenções**. Confirma com contabilista se os planos/destaques levam IVA (16%) e como facturar.
- **Reembolsos/chargebacks:** reserva uma margem; não está modelado no sistema.

---

## 5. “Neon etc.” — o que podes cortar

### Neon

Os documentos antigos (`README.md`, `ESTADO_30SET2026.md`, `APRESENTACAO_PLATAFORMA.md`) falam em Neon, mas:

- O `.env.local` actual aponta `DATABASE_URL` para `aws-0-eu-west-1.pooler.supabase.com` (Supabase).
- As apps móveis usam Supabase (URL/anon key no `eas.json`).
- O código usa Supabase para Auth/Storage/Realtime.

**Conclusão:** se a produção está no Supabase, **não precisas de pagar Neon**. Se ainda tiveres Neon activo, cancela ou usa só o free para testes. Se a produção estiver no Neon, então o Supabase Pro pode ser substituído pelo free para Auth/Storage — mas ficas com dois fornecedores e mais complexidade. No arranque, **consolida num só**.

### Pusher

- O mobile já usa Supabase Realtime; o Pusher está no web (tracking).
- Free chega para o piloto (100 ligações, 200k mensagens/dia).
- Se ultrapassares, $49/mês. Alternativa: migrar o tracking para Supabase Realtime e cortar o Pusher.

### Outros que não precisas de pagar agora

- **Google Maps Platform:** o código actual usa OSM/WebView, não Google Maps. SDK de mapas é grátis, mas geocoding/rotas pagam por evento — só ligar com orçamento e alertas.
- **Cloudinary/S3:** usa o Storage do Supabase (incluído no Pro) para KYC/fotos.
- **KYC API:** verificação manual no admin chega para o piloto.
- **Firebase Blaze:** FCM é grátis; não precisas de plano pago.
- **Expo Production ($199/mês):** overkill para lançar 2 apps.
- **Supabase PITR ($100/mês) / custom domain ($10/mês):** não são necessários no arranque; backups diários chegam.

---

## 6. O que **não** podes cortar

1. **Empresa constituída** (NUIT, alvará, conta bancária) — se ainda não estiver, é o caminho crítico mais longo.
2. **D-U-N-S** — gratuito, mas obrigatório para Apple org e Google Play org.
3. **Domínio + email + site no domínio** — a Apple exige site público e email associado à organização.
4. **Apple Developer + Google Play Console** — sem isto não há lojas.
5. **Vercel Pro** — o Hobby é para uso pessoal/não comercial.
6. **Supabase Pro** — pelo menos antes de haver dinheiro real e documentos KYC; os backups não são opcionais.
7. **Contrato PaySuite em produção** — testar com 1–10 MT antes de abrir.
8. **Termos, Privacidade e Política de Reembolsos** publicados com URL nas lojas.
9. **Fichas das lojas** (ícones, screenshots, descrição, classificação, data safety).

---

## 7. Ordem correcta antes de lançar

1. **Confirmar empresa + NUIT + conta bancária.** Se não existir, trata disto primeiro.
2. **Pedir D-U-N-S** (grátis, 1–2 semanas).
3. **Registar domínio** (.com e, se possível, .co.mz) em nome da empresa; apontar para a Vercel.
4. **Criar email no domínio** (Zoho Free) e publicar o site com Termos/Privacidade/Reembolsos.
5. **Abrir Apple Developer (organização)** e **Google Play Console (organização)** com D-U-N-S e email do domínio.
6. **Configurar PaySuite produção** + webhook + conta de recebimento; testar pagamentos pequenos.
7. **Activar Vercel Pro + Supabase Pro**; confirmar backups, Resend domain, VAPID e FCM.
8. **Preparar fichas das lojas** (ícones, screenshots, descrição, classificação, data safety) e uma **conta demo** para os revisores testarem o login.
9. **Testes:** TestFlight (Apple); Google closed testing. Se usares conta **pessoal** Google Play, são **12 testers durante 14 dias**; conta de **organização** evita esse requisito.
10. **Soft launch** com os primeiros mestres; só depois activar planos/destaques pagos.

**Prazos a contar:** D-U-N-S 1–2 semanas; Apple review 1–7 dias; Google production access até ~7 dias depois do teste; PaySuite depende do contrato. Começa **4–6 semanas antes** da data desejada.

---

## 8. O que ficou fora desta lista

- Constituição da sociedade, alvará, notário, contabilista e impostos (IVA/retenções).
- Revisão jurídica dos termos (podes usar os rascunhos existentes no repo).
- Marketing de lançamento, flyers, ads e activação de mestres.
- Hardware (iPhone/Android para testes), se ainda não tiveres.
- Reembolsos, chargebacks e reserva de tesouraria.
- Fee de câmbio do banco/cartão.
- Custos de pessoal/apoio ao cliente.

Estes valores dependem da RFL/empresa e não entram nos totais de SaaS acima.

---

## Fontes (consultadas em 28 Nov 2026)

- Google Play — taxa e testes: <https://support.google.com/googleplay/android-developer/answer/6112435> · <https://support.google.com/googleplay/android-developer/answer/14151465>
- Google Play — conta de organização / D-U-N-S: <https://support.google.com/googleplay/android-developer/answer/13634885>
- Apple Developer Program: <https://developer.apple.com/programs/enroll/>
- Apple Small Business Program: <https://developer.apple.com/app-store/small-business-program/>
- Vercel: <https://vercel.com/pricing> · Hobby não comercial: <https://vercel.com/legal/terms>
- Supabase: <https://supabase.com/pricing>
- Neon: <https://neon.com/pricing>
- Expo: <https://expo.dev/pricing>
- Resend: <https://resend.com/pricing>
- Pusher: <https://pusher.com/channels/pricing/>
- PaySuite: <https://paysuite.co.mz/fees/>
- REGISTAR (.co.mz): <https://www.registar.co.mz/domain/pricing>
- Zoho Mail: <https://www.zoho.com/mail/zohomail-pricing.html>
- Câmbio USD/MZN: <https://open.er-api.com/v6/latest/USD>
