# Piloto de lançamento — Bué de Mestres

**Data:** 28 Nov 2026  
**Resultado da verificação:** ✅ **PILOTO: GO** (0 bloqueadores, 2 avisos de negócio)  
**Comando:** `pnpm launch:verify`

---

## 1. O que já está pronto

| Área | Estado |
|---|---|
| Segurança da base de dados | ✅ RLS, `anon` bloqueado, funções de dinheiro fechadas |
| Contas de teste | ✅ Removidas/banidas; carteiras de teste zeradas |
| Top-up automático | ✅ Removido; fica pendente até confirmação do admin |
| Login web | ✅ Rate limiting activo |
| Catálogo | ✅ 53 categorias, 6 planos, 9 itens de diagnóstico/orçamento, 9 sintomas |
| Mestres publicados | ✅ 2 (mínimo para piloto) |
| Web | ✅ Home, entrar, termos, privacidade e resultados a responder 200 |
| Apps móveis | ✅ Queries/fluxos principais testados contra a nova RLS |
| Pagamentos | ✅ PaySuite configurado e validado com pagamento real de **11 MT** (e-Mola) |
| Email | ⚠️ Resend sem chave; notificações in-app funcionam |
| Domínio | ⚠️ `buedemestres.com` ainda não resolve; piloto usa `buedemestres.vercel.app` |

---

## 2. Âmbito do piloto (o que vamos lançar)

**Objectivo:** validar a plataforma com um grupo pequeno de mestres e clientes em Maputo/Matola, sem esperar pelas lojas.

**Incluído:**
- Web pública + app do cliente + app do mestre por **APK sideload**.
- Fluxo **agendado/orçamento** (o marketplace clássico): cliente publica pedido → mestres enviam orçamento → cliente aceita → trabalho → avaliação.
- **Diagnóstico/orçamento** como entrada principal do catálogo (sem preços fixos).
- **KYC manual** no admin.
- **Pagamentos manuais** confirmados pelo admin, ou PaySuite quando o token estiver configurado.
- 5–20 mestres, 20–50 clientes.

**Fora do piloto (fica para a fase seguinte):**
- Publicação na Google Play/App Store.
- Preços fixos/horários por categoria.
- Fluxo on-demand completo (deslocação automática, reclassificação, PIN, `settle_job`).
- Payout batches, canais Pusher privados e ecrãs secundários da UI v2.
- iOS/TestFlight.

---

## 3. Dependências para arrancar o piloto

1. **PaySuite:** já configurado em produção (token + webhook). Criar uma cobrança de teste de 11 MT e aprovar no telemóvel.
2. **Resend:** configurar `RESEND_API_KEY` (opcional; sem isso, só notificações in-app).
3. **Mestres:** garantir pelo menos 5 perfis publicados e verificados manualmente.
4. **Conta de QA:** as contas `@teste.com` estão banidas; criar uma conta real para testes.
5. **APK universal:** gerar com EAS `preview` (ver secção 5).

---

## 4. Checklist de arranque

- [x] Confirmar PaySuite em produção (cobrança `BMTOPMX0Y6GUGL7V2`).
- [x] Pagamento de **11 MT** aprovado no e-Mola; estado `completed`, carteira creditada e transacção registada.
- [ ] Configurar Resend (recomendado).
- [ ] Validar o webhook PaySuite no dashboard (neste teste não chegou; a confirmação foi feita por `/api/payments/topup/status`).
- [ ] Publicar 5–10 mestres com KYC manual aprovado.
- [ ] Criar 2–3 contas de cliente reais.
- [ ] Testar 1 pedido completo com valor de 1–10 MT.
- [ ] Testar avaliação, notificação e carteira.
- [ ] Gerar APK universal do cliente e do mestre.
- [ ] Enviar APK aos primeiros utilizadores.
- [ ] Monitorizar 48 h; depois abrir o registo.

---

## 5. Build dos APKs

```bash
# Apps v2 (UI mais recente). Requer login EAS com acesso a afonsinhobrown.
cd apps/cliente-v2 && npx eas build -p android --profile preview
cd ../pro-v2 && npx eas build -p android --profile preview

# Apps v1 (acessíveis com o login actual incubadoraservicos/incubadoraservicoss-team)
cd ../cliente && npx eas build -p android --profile preview
cd ../pro && npx eas build -p android --profile preview
```

Os perfis `preview` geram APK universal. Os `production` geram AAB para a loja.

> **Nota EAS:** o login actual tem acesso às apps v1; para as v2 é preciso `eas login` com a conta `afonsinhobrown` ou criar projectos novos em `incubadoraservicoss-team`.

---

## 6. Fase seguinte — lojas

Só depois de o piloto validar:
- Registar domínio `.com`/`.co.mz` e email profissional.
- Pedir D-U-N-S.
- Abrir Apple Developer e Google Play Console (organização).
- Preparar fichas, screenshots, privacy policy e data safety.
- TestFlight + closed testing.
- Passar PaySuite e Resend para produção.
- iOS/TestFlight e APK/AAB assinados.

---

## 7. Mensagem para a equipa

O bloqueador real era a segurança da base de dados. **Está fechado e verificado.** O que resta para o piloto são dependências de negócio (PaySuite, mestres, contas), não uma reescrita da plataforma.

**Podemos lançar o piloto agora.** As lojas são a fase seguinte, não um pré-requisito para começar.
