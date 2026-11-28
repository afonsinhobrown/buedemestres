# BUÉ DE MESTRES — Estado do Projecto

**Última actualização:** 28 Nov 2026

## Estrutura

```
buedemestres/
├─ apps/
│  ├─ web/         → Next.js (site público, admin, superadmin)
│  ├─ cliente/     → Expo React Native (app do cliente, v1)
│  ├─ pro/         → Expo React Native (app do mestre, v1)
│  ├─ cliente-v2/  → Expo React Native (app do cliente, UI nova)
│  └─ pro-v2/      → Expo React Native (app do mestre, UI nova)
├─ packages/
│  ├─ domain/      → regras partilhadas (estados, comissões, formatação MT)
│  └─ providers/   → interfaces PaymentProvider, KycProvider, MapProvider
├─ migrations/     → SQL até 0268 (Supabase/PostgreSQL + PostGIS)
└─ turbo.json
```

## Estado actual

- **Base de dados:** Supabase (`mhipgiiwcsuhtsnbpttv`), PostgreSQL + PostGIS.
- **Segurança:** RLS activo nas tabelas da aplicação; `anon` sem DML; funções de dinheiro fechadas. Ver `pnpm security:verify`.
- **Auth:** Supabase Auth nas apps móveis; JWT/cookie próprio na web.
- **Pagamentos:** PaySuite (M-Pesa, e-Mola, Mkesh, cartão), com escrow e comissões.
- **Catálogo:** itens de "Diagnóstico / orçamento" activos; preços fixos/horários pendentes de validação comercial.
- **APKs:** builds v1/v2 em `apk/` (arm64); para universal/32-bit usar EAS `preview`.

## Comandos

```bash
git pull origin master
pnpm install

pnpm dev                 # web + apps (turbo)
cd apps/web && npm run dev
cd apps/cliente-v2 && npx expo start
cd apps/pro-v2 && npx expo start

pnpm test                # testes de domínio/fluxo
pnpm security:verify     # RLS, grants, funções de dinheiro e contas de teste
pnpm launch:verify       # GO/NO-GO do piloto + dependências de negócio
pnpm --filter web typecheck
```

## Build de APK/AAB

```bash
cd apps/cliente-v2
npx eas build -p android --profile preview      # APK interno
npx eas build -p android --profile production   # AAB para Google Play

cd ../pro-v2
npx eas build -p android --profile preview
npx eas build -p android --profile production
```

## Variáveis de ambiente (`.env.local`)

```
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?pgbouncer=true
NEXT_PUBLIC_SITE_URL=http://localhost:3000
AUTH_SECRET=...
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
RESEND_API_KEY=...
PAYSUITE_API_TOKEN=...
PAYSUITE_WEBHOOK_SECRET=...
NEXT_PUBLIC_VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
```

## Pendentes

Ver **`PENDENTES.md`** para a lista actualizada (P0 de segurança fechados; restam fluxos P1 e preparação de lojas).
