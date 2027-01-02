export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

type Table<Row, RequiredKeys extends keyof Row = never> = {
  Row: Row
  Insert: Pick<Row, RequiredKeys> & Partial<Omit<Row, RequiredKeys>>
  Update: Partial<Row>
  Relationships: []
}

type CT = {
  id: string
  nome: string
  razao_social: string | null
  cnpj_cpf: string | null
  telefone: string | null
  email_dpo: string | null
  endereco: string | null
  modalidades_ativas: string[]
  dias_tolerancia_totem: number
  regras_graduacao: Json
  ativo: boolean
  plano: 'starter' | 'pro' | 'master'
  preco_mensal: number
  limite_alunos: number | null
  limite_professores: number | null
  tem_chamada_foto: boolean
  tem_totem_facial: boolean
  tem_landing_page: boolean
  status_assinatura: 'trial' | 'ativo' | 'suspenso'
  plano_valido_ate: string | null
  logo_url: string | null
  created_at: string
}

type Perfil = {
  id: string
  ct_id: string
  nome: string
  role: 'dono' | 'professor' | 'aluno'
  ativo: boolean
  created_at: string
}

type Aluno = {
  id: string
  ct_id: string
  user_id: string | null
  nome: string
  telefone: string | null
  cpf: string | null
  data_nascimento: string | null
  categoria_idade: 'adulto' | 'infantil'
  modalidade: string
  graduacao_atual: string
  graus_atuais: number
  data_ultima_graduacao: string | null
  plano_nome: string | null
  frequencia_semanal_meta: number
  status: 'ativo' | 'inativo' | 'trancado'
  face_embedding: string | null
  avatar_url: string | null
  consentimento_biometria: boolean
  consentimento_biometria_em: string | null
  consentimento_imagem: boolean
  termo_aptidao_fisica: boolean
  ativado_em: string | null
  created_at: string
}

type Turma = {
  id: string
  ct_id: string
  nome: string
  modalidade: string
  dias_semana: string[]
  horario_inicio: string
  horario_fim: string
  professor_id: string | null
  ativa: boolean
  created_at: string
}

type Presenca = {
  id: string
  ct_id: string
  aluno_id: string
  turma_id: string | null
  data: string
  metodo: 'totem_facial' | 'foto_turma' | 'manual'
  confianca: number | null
  duracao_minutos: number
  percepcao_esforco: number | null
  anotacoes_tecnicas: string | null
  created_at: string
}

type Mensalidade = {
  id: string
  ct_id: string
  aluno_id: string
  valor: number
  forma_pagamento: 'pix' | 'cartao' | 'dinheiro' | 'boleto' | null
  data_vencimento: string
  data_pagamento: string | null
  status: 'pago' | 'pendente' | 'atrasado'
  created_at: string
}

type Venda = {
  id: string
  ct_id: string
  aluno_id: string | null
  descricao: string
  categoria: string
  valor: number
  forma_pagamento: 'pix' | 'cartao' | 'dinheiro'
  data_venda: string
  created_at: string
}

type Graduacao = {
  id: string
  ct_id: string
  aluno_id: string
  modalidade: string
  faixa_prajied: string
  graus: number
  data_conquista: string
  observacoes: string | null
  created_at: string
}

type Comunicado = {
  id: string
  ct_id: string
  titulo: string
  conteudo: string
  imagem_url: string | null
  data_evento: string | null
  fixado: boolean
  created_at: string
}

type TreinoCronometro = {
  id: string
  ct_id: string
  aluno_id: string
  modalidade: string
  duracao_minutos: number
  rounds_concluidos: number
  nivel_intensidade: string
  percepcao_esforco: number | null
  anotacoes_tecnicas: string | null
  data_treino: string
  created_at: string
}

export type MatchAlunoFace = Pick<
  Aluno,
  | 'id'
  | 'nome'
  | 'modalidade'
  | 'graduacao_atual'
  | 'status'
  | 'frequencia_semanal_meta'
> & {
  distancia: number
}

export interface Database {
  public: {
    Tables: {
      cts: Table<CT, 'nome'>
      perfis: Table<Perfil, 'id' | 'ct_id' | 'nome' | 'role'>
      alunos: Table<Aluno, 'ct_id' | 'nome' | 'modalidade'>
      turmas: Table<
        Turma,
        'ct_id' | 'nome' | 'modalidade' | 'horario_inicio' | 'horario_fim'
      >
      presencas: Table<Presenca, 'ct_id' | 'aluno_id' | 'metodo'>
      mensalidades: Table<
        Mensalidade,
        'ct_id' | 'aluno_id' | 'valor' | 'data_vencimento'
      >
      vendas: Table<Venda, 'ct_id' | 'descricao' | 'valor'>
      graduacoes: Table<
        Graduacao,
        'ct_id' | 'aluno_id' | 'modalidade' | 'faixa_prajied'
      >
      comunicados: Table<Comunicado, 'ct_id' | 'titulo' | 'conteudo'>
      treinos_cronometro: Table<
        TreinoCronometro,
        'aluno_id' | 'modalidade' | 'duracao_minutos'
      >
    }
    Views: Record<string, never>
    Functions: {
      claim_my_invite: {
        Args: { p_invite_token?: string | null }
        Returns: Array<{
          outcome: string
          invite_token: string | null
          ct_id: string | null
          ct_nome: string | null
          invite_role: string | null
          invite_nome: string | null
          requires_transfer_confirmation: boolean
          current_ct_nome: string | null
        }>
      }
      create_my_ct: {
        Args: { p_nome: string; p_aceite_dos_termos: boolean }
        Returns: string
      }
      get_admin_finance_overview: {
        Args: {
          p_ct_id: string
          p_today: string
          p_chart_start: string
          p_chart_monthly: boolean
        }
        Returns: Array<{
          received_this_month: number
          open_amount: number
          open_count: number
          overdue_amount: number
          overdue_count: number
          sales_this_month: number
          payment_pix: number
          payment_cartao: number
          payment_dinheiro: number
          payment_boleto: number
          chart_key: string
          chart_amount: number
        }>
      }
      get_admin_weekly_attendance: {
        Args: { p_ct_id: string; p_week_start: string }
        Returns: Array<{
          aluno_id: string
          attendance_count: number
        }>
      }
      set_ct_teacher_active: {
        Args: { p_teacher_id: string; p_ativo: boolean }
        Returns: undefined
      }
      get_my_ct_id: {
        Args: Record<PropertyKey, never>
        Returns: string | null
      }
      get_my_subscription_status: {
        Args: Record<PropertyKey, never>
        Returns: 'trial' | 'ativo' | 'suspenso' | 'vencido'
      }
      get_platform_ct_overview: {
        Args: Record<PropertyKey, never>
        Returns: Array<{
          id: string
          nome: string
          plano: 'starter' | 'pro' | 'master'
          status_assinatura: 'trial' | 'ativo' | 'suspenso'
          plano_valido_ate: string | null
          limite_alunos: number | null
          limite_professores: number | null
          tem_chamada_foto: boolean
          tem_totem_facial: boolean
          tem_landing_page: boolean
          alunos_ativos: number
          professores: number
        }>
      }
      is_platform_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      has_ct_role: {
        Args: { allowed_roles: string[] }
        Returns: boolean
      }
      match_aluno_face: {
        Args: {
          query_embedding: string
          match_threshold?: number
          p_ct_id?: string
        }
        Returns: MatchAlunoFace[]
      }
      promote_students: {
        Args: { p_promotions: Json }
        Returns: undefined
      }
      update_my_student_avatar: {
        Args: { p_avatar_url: string }
        Returns: undefined
      }
      update_ct_subscription: {
        Args: {
          p_ct_id: string
          p_plano: 'starter' | 'pro' | 'master'
          p_status_assinatura: 'trial' | 'ativo' | 'suspenso'
          p_plano_valido_ate: string | null
        }
        Returns: undefined
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
