# Publicação na App Store (iOS) — plano

**Criado:** 10 Dez 2026 · **Estado:** à espera da conta Apple Developer (registo em curso)

Apps:
- **Bué de Mestres** — bundle id `mz.buedemestres.cliente.v2` (`apps/cliente-v2`)
- **Bué de Mestres Pro** — bundle id `mz.buedemestres.pro.v2` (`apps/pro-v2`)

Ambas são Expo (SDK 52) e já têm `ios.bundleIdentifier` e os textos de permissão (localização em uso, câmara, fotografias) em `app.json`. O build iOS é feito no EAS, na nuvem: **não é preciso Mac**.

---

## 1. Conta Apple (o Afonso)

1. Concluir a inscrição no **Apple Developer Program** (99 USD/ano).
   - Como organização (Tecnoincubadora), é preciso um número **D-U-N-S**. Se ainda não existir, pede-se gratuitamente pela Apple e demora alguns dias.
   - Como pessoa individual é mais rápido, mas o nome do vendedor na loja passa a ser o nome pessoal.
2. Activar a **autenticação de dois factores** no Apple ID.
3. Em App Store Connect, em **Acordos, Impostos e Contas Bancárias**, aceitar o acordo das apps gratuitas. Como as apps são gratuitas e sem compras dentro da app, não é preciso conta bancária.
4. Dar-me os dados para o EAS. **Não escrevo palavras-passe.** O mais seguro é o Afonso criar uma **chave da API do App Store Connect** (Utilizadores e Acesso → Integrações → Chave, função "App Manager") e guardá-la no EAS com `eas credentials`.

## 2. Criar as apps no App Store Connect

Para cada app, em **Apps → +**:
- Plataforma iOS; nome "Bué de Mestres" ou "Bué de Mestres Pro"; idioma principal Português (Portugal); bundle id acima; SKU `buedemestres-cliente` ou `buedemestres-pro`.
- Categoria: Estilo de vida ou Utilitários (Cliente), Negócios (Pro).
- URL de suporte https://buedemestres.vercel.app · URL de privacidade https://buedemestres.vercel.app/privacidade.

## 3. Build e envio (eu faço, no EAS)

```
cd apps/cliente-v2    # depois apps/pro-v2
npx eas-cli build -p ios --profile production
npx eas-cli submit -p ios --profile production
```
- Na primeira vez, o EAS cria o certificado de distribuição e o perfil de provisionamento na conta Apple.
- `eas.json` já tem `submit.production`; falta preencher `ascAppId` depois de criar as apps.
- Confirmar no `app.json` o `ios.buildNumber`. O EAS pode incrementá-lo sozinho com `autoIncrement`.

## 4. TestFlight (testes)

- **Testadores internos** (até 100 membros da equipa no App Store Connect): instalam logo, sem revisão.
- **Testadores externos** (até 10 000, por e-mail ou link público): a primeira versão passa por uma revisão beta rápida.
- **Não há regra de 12 testadores durante 14 dias** como na Google. Pode-se pedir a publicação logo.

## 5. Ficha da loja

- Capturas de ecrã obrigatórias para iPhone 6,9" (1320×2868) e 6,5" (1242×2688 ou 1284×2778). Gero-as a partir das que já existem em `play-store-upload/screenshots`, ou novas num simulador.
- Ícone 1024×1024 sem transparência (o EAS usa o de `app.json`).
- Texto: reaproveitar `PLAY_STORE_FICHA.md` (subtítulo de até 30 caracteres, palavras-chave de até 100 caracteres).
- A Apple não tem rótulo de "gerado por IA". Basta que o logótipo seja nosso.

## 6. Privacidade (App Privacy)

Preencher como na Segurança dos dados da Google: nome, e-mail, telemóvel, localização aproximada e precisa, fotografias, documentos de identidade (Pro), histórico de pagamentos e conteúdo das mensagens. Indicar que estão ligados à identidade, que não são usados para rastreio e que não são partilhados com terceiros para publicidade.

## 7. Regras da Apple que nos afectam

| Regra | Situação |
|---|---|
| **3.1.1 / 3.1.3(e) Pagamentos** | Os pagamentos são por **serviços físicos** prestados por pessoas (como na Uber e na Bolt), por isso são permitidos fora do In-App Purchase. Os **planos de pedidos** e os **afiliados** são digitais e continuam só no site (`lib/storePolicy.ts` esconde-os em iOS e Android). "Carregar saldo" abre o site. |
| **5.1.1(v) Eliminar conta** | Já existe dentro da app (Perfil → Eliminar conta). |
| **4.8 Iniciar sessão com a Apple** | Não é obrigatório, porque não usamos login com Google ou Facebook, só e-mail e telemóvel. |
| **2.1 Conta de demonstração** | Dar ao revisor uma conta de cliente e outra de mestre **com o cadastro completo** (dados, serviços e documentos aprovados), senão ele não consegue aceitar pedidos. Explicar nas notas de revisão que o serviço funciona em Moçambique. |
| **5.1.1 Localização** | Só localização "em uso", já configurada. A Pro não usa localização em segundo plano. |
| **4.2 Funcionalidade mínima** | Não é problema: as apps são nativas e não apenas um site embrulhado. |

## 8. Ordem de trabalho

1. Conta Apple aprovada e chave da API criada (Afonso).
2. Criar as 2 apps no App Store Connect (Afonso ou eu, pelo navegador).
3. Build iOS das duas apps no EAS e envio para o TestFlight (eu).
4. Testar no iPhone com o TestFlight: login, GPS, câmara, cadastro do mestre e pedido completo.
5. Capturas, ficha, privacidade e contas de demonstração.
6. **Enviar para revisão: só com a confirmação do Afonso.** A revisão leva normalmente entre 24 e 48 horas.
