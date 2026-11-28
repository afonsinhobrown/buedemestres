-- 0269: permitir carregamentos de sandbox (11 MT)
--
-- A constraint antiga exigia >= 50 MT, mas o fluxo de sandbox cria 11 MT.
-- O mínimo de produção continua a ser validado nas rotas/actions (50 MT);
-- a constraint da tabela passa a validar apenas valor positivo.

alter table public.payments
  drop constraint if exists payments_amount_check;

alter table public.payments
  add constraint payments_amount_check check (amount > 0);
