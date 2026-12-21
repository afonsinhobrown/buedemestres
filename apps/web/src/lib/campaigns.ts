export const CAMPAIGN_AUDIENCES = [
  { value: 'todos_utilizadores', label: 'Todos os utilizadores (clientes e mestres ativos)' },
  { value: 'clientes_inativos', label: 'Clientes inativos (sem pedidos no período)' },
  { value: 'clientes_ativos', label: 'Clientes ativos (com pedidos no período)' },
  { value: 'clientes_recorrentes', label: 'Clientes recorrentes (2+ pedidos)' },
  { value: 'mestres_sem_plano', label: 'Mestres sem plano pago ativo' },
  { value: 'mestres_poucos_servicos', label: 'Mestres com poucos serviços concluídos' },
  { value: 'mestres_inativos', label: 'Mestres inativos (sem serviço no período)' },
  { value: 'mestres_ativos', label: 'Mestres ativos (com serviço no período)' },
] as const;

export type CampaignAudience = (typeof CAMPAIGN_AUDIENCES)[number]['value'];

export const CAMPAIGN_AUDIENCE_VALUES: readonly string[] = CAMPAIGN_AUDIENCES.map((a) => a.value);

export const WEEKDAY_OPTIONS = [
  { value: '', label: 'Qualquer dia' },
  { value: '1', label: 'Segunda-feira' },
  { value: '2', label: 'Terça-feira' },
  { value: '3', label: 'Quarta-feira' },
  { value: '4', label: 'Quinta-feira' },
  { value: '5', label: 'Sexta-feira' },
  { value: '6', label: 'Sábado' },
  { value: '7', label: 'Domingo' },
] as const;

export const GENDER_OPTIONS = [
  { value: '', label: 'Qualquer género' },
  { value: 'feminino', label: 'Feminino' },
  { value: 'masculino', label: 'Masculino' },
  { value: 'outro', label: 'Outro / prefiro não dizer' },
] as const;

export type CampaignGender = 'masculino' | 'feminino' | 'outro';

export type CampaignTemplateRow = {
  id: string;
  name: string;
  audience: CampaignAudience;
  category_id: number | null;
  category_name: string | null;
  target_gender: CampaignGender | null;
  title: string;
  body: string;
  route: string | null;
  send_dow: number | null;
  send_hour: number;
  cooldown_hours: number;
  max_services: number;
  min_inactive_days: number;
  is_active: boolean;
  recipients_count: number;
  recipients_force_count: number;
};

export type CampaignCategoryOption = {
  id: number;
  name: string;
  parent_name: string | null;
};
