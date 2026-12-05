# Bué de Mestres — Pro v2

Nova geração visual da app do mestre. A app antiga (`apps/pro`) continua intacta e funcional.

## O que é

- Mesma base funcional: Supabase, ofertas, propostas, trabalhos, carteira, saques, KYC, planos e afiliados.
- Novo shell visual: tema claro, cartões, navegação inferior e novos ecrãs de entrada/conta.
- Ecrãs principais redesenhados: início, trabalhos, carteira e conta.
- Os restantes ecrãs foram clonados da v1 e continuam acessíveis; serão migrados para o novo visual de forma incremental.

## Correr localmente

```bash
pnpm --filter pro-v2 start
pnpm --filter pro-v2 web     # http://localhost:8092
```

O script já define `EXPO_NO_METRO_WORKSPACE_ROOT=1`, necessário para o Metro resolver a entrada correctamente neste monorepo.

## Build

- Bundle ID: `mz.buedemestres.pro.v2`
- Scheme: `buedemestrespro2`
- EAS: projeto próprio `81688f2d-0124-43a8-b6d0-c36ae9ec7d6c` (owner `afonsinhobrown`).
- `google-services.json` próprio: o projeto Firebase `buedemestres` já tem registada a app Android `mz.buedemestres.pro.v2` (app id `1:357221464697:android:999f60e10483669918b2a8`). O mesmo ficheiro também traz `mz.buedemestres.cliente.v2`, por partilharem o projeto Firebase.
- Push Android: falta apenas garantir no EAS a credencial FCM V1 do projeto (`eas credentials`), não é preciso alterar o `google-services.json`.

## Variáveis

As mesmas da v1. Se não existirem, o código usa os fallbacks já existentes (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_API_URL`).
