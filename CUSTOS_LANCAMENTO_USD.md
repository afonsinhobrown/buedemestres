# Custos antes do lançamento — tabela em USD

**Bué de Mestres** · 28 Nov 2026

Valores em **USD**. Percentagens têm exemplo por cada **$1.000** movimentados. A versão detalhada, com notas e fontes, está em [`CUSTOS_LANCAMENTO.md`](./CUSTOS_LANCAMENTO.md).

| Grupo | Despesa | Tipo | Valor (USD) | Obrigatório? | Observação |
|---|---|---|---:|---|---|
| Loja | **Google Play Console** | Única | **$25** | Sim (Android) | Conta de organização; D-U-N-S grátis |
| Loja | **Apple Developer Program** | Anual | **$99/ano** | Sim (iOS) | Organização exige D-U-N-S, site e email no domínio |
| Domínio | **.com** | Anual | **$11–22/ano** | Sim | `buedemestres.com` ainda não resolve |
| Domínio | **.co.mz** | Anual | **$37,65/ano** | Opcional | Preço da REGISTAR |
| Email | **Zoho Mail** | Anual | **$0–8,40/ano** | Sim p/ Apple org | Free até 5 utilizadores |
| Empresa | **D-U-N-S** | Única | **$0** | Sim p/ organização | Demora 1–2 semanas |
| Infra | **Vercel Pro** | Mensal | **$20/mês** | Sim | Hobby é só pessoal/não comercial |
| Infra | **Supabase Pro** | Mensal | **$25/mês** | Sim | Backups diários, 8 GB DB, 100 GB storage |
| **Subtotal** | **Fixo obrigatório** | | **$45/mês + $135–154/ano** | | **Ano 1: $675–694** |
| Infra | **Neon** | Mensal | $0–15 | Não | Só se for a base de dados principal; não pagar Neon + Supabase |
| Infra | **Resend** | Mensal | $0–20 | Não | Free: 3.000 emails/mês |
| Infra | **Pusher** | Mensal | $0–49 | Não | Free: 100 ligações/200k msgs por dia |
| Infra | **Expo/EAS** | Mensal | $0–19 | Não | Free: 15 Android + 15 iOS builds/mês |
| Infra | **Firebase FCM** | Mensal | $0 | Não | Push é grátis |
| Infra | **Mapas OSM/tiles** | Mensal | $0–25 | Não | OSM grátis no arranque |
| Serviço | **KYC API** | Por verificação | variável | Não | Verificação manual chega no piloto |
| Financeiro | **Conta/cartão internacional** | Variável | — | Sim | Para pagar USD e receber payouts |
| Legal | **Revisão de termos** | Variável | — | Opcional | Rascunhos já existem no repo |
| Marketing | **Lançamento** | Variável | — | Não | Define com a RFL |
| Empresa | **Constituição/alvará** | Variável | — | Se não existir | Caminho crítico mais longo |
| Pagamento | **PaySuite M-Pesa** | % | **6%** ($60 por $1.000) | Sim | 3% plataforma + 3% gateway |
| Pagamento | **PaySuite e-Mola** | % | **6%** ($60 por $1.000) | Sim | 3% plataforma + 3% gateway |
| Pagamento | **PaySuite Mkesh** | % | **5,5%** ($55 por $1.000) | Sim | 3% plataforma + 2,5% gateway |
| Pagamento | **PaySuite cartão** | % | **7%** ($70 por $1.000) | Sim | 3% plataforma + 4% gateway |
| Loja | **Apple IAP** | % | **15–30%** ($150–300 por $1.000) | Se vender planos na app | Small Business 15% |
| Loja | **Google Play Billing** | % | **15–30%** ($150–300 por $1.000) | Se vender planos na app | Subscrições 15% |
| Financeiro | **Câmbio/cartão** | % | ~3–5% ($30–50 por $1.000) | Sim | Confirma com o banco |
| Imposto | **IVA/retensões** | % | 16%? ($160 por $1.000) | Confirmar | Contabilista |

## Totais em USD

| Cenário | Custo mensal | Custo anual/ano 1 |
|---|---:|---:|
| **A. Arranque enxuto (recomendado)** | **$45/mês** | **$675–694** |
| **B. Com Expo Starter + Resend Pro** | **$84/mês** | **$1.143–1.162** |
| **C. Tudo ligado (evitar)** | **$148/mês** | **$1.911–1.930** |

## Notas rápidas

- **Neon:** o `.env.local` actual aponta para Supabase; se a produção também for Supabase, cancela o Neon.
- **Domínio:** `buedemestres.com` não resolve neste momento; é obrigatório para a conta Apple de organização (site + email no domínio).
- **D-U-N-S:** gratuito, mas demora 1–2 semanas; necessário para Apple org e Google Play org.
- **Google Play pessoal:** exige 12 testers durante 14 dias; conta de organização evita esse requisito.
- **PaySuite:** 5,5–7% por transação, sem adesão nem mensalidade.
- **Lojas:** 15–30% apenas se venderes planos digitais dentro da app.
