# Bué de Mestres — Cliente v2

Nova geração visual da app do cliente. A app antiga (`apps/cliente`) continua intacta e funcional.

## O que é

- Mesma base funcional: Supabase, API web, pedidos, propostas, chat, notificações, avaliações e pagamentos.
- Novo shell visual: tema claro, cartões, navegação inferior e novos ecrãs de entrada/conta.
- Ecrãs principais redesenhados: início, pedidos, notificações e conta.
- Os restantes ecrãs foram clonados da v1 e continuam acessíveis; serão migrados para o novo visual de forma incremental.

## Correr localmente

```bash
pnpm --filter cliente-v2 start
pnpm --filter cliente-v2 web     # http://localhost:8091
```

O script já define `EXPO_NO_METRO_WORKSPACE_ROOT=1`, necessário para o Metro resolver a entrada correctamente neste monorepo.

## Build

- Bundle ID: `mz.buedemestres.cliente.v2`
- Scheme: `buedemestrescliente2`
- EAS: projeto próprio `2e92f85b-5cfd-4338-9918-09bd84ab3e45` (owner `afonsinhobrown`).
- `google-services.json` próprio: o projeto Firebase `buedemestres` já tem registada a app Android `mz.buedemestres.cliente.v2` (app id `1:357221464697:android:6c4e36c3b9462e2a18b2a8`).
- Push Android: falta apenas garantir no EAS a credencial FCM V1 do projeto (`eas credentials`), não é preciso alterar o `google-services.json`.

## Variáveis

As mesmas da v1. Se não existirem, o código usa os fallbacks já existentes (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_API_URL`).
