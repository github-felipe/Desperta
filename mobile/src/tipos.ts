export interface Usuario {
  id: string;
  nome: string;
  email: string;
}

export interface Sessao {
  token: string;
  usuario: Usuario;
}

export type DiaSemana = 'dom' | 'seg' | 'ter' | 'qua' | 'qui' | 'sex' | 'sab';

export type CategoriaDesafio = 'matematica';

export type TipoDesafio = 'aritmetica' | 'equacao_1_grau' | 'equacao_2_grau';

export type Dificuldade = 'facil' | 'medio' | 'dificil';

export interface OpcoesDesafio {
  incluir_subtracao?: boolean;
  permitir_negativos?: boolean;
  objetivo?: 'maior_raiz' | 'soma_raizes';
}

export interface DesafioConfig {
  id: string;
  categoria: CategoriaDesafio;
  tipo: TipoDesafio;
  quantidade: number;
  dificuldade: Dificuldade;
  opcoes?: OpcoesDesafio;
}

export interface Alarme {
  id: string;
  usuario_id: string;
  /**
   * Conta de onde este alarme foi ADOTADO (só existe em alarme local).
   *
   * O logout copia os alarmes da conta para o aparelho com id novo, e a cópia
   * perdia a única informação que responde "isto já está na conta?": o dono.
   * Sem o carimbo, o relogin reenviava tudo, o POST cria id novo e a conta
   * somava +2 por ciclo até o teto de 30. Vazio/ausente = alarme nascido no
   * aparelho, que nunca subiu e portanto é pendência de verdade.
   */
  origem_conta?: string;
  rotulo: string;
  horario: string; // HH:MM
  dias_semana: DiaSemana[];
  ativo: boolean;
  excluido: boolean;
  soneca_minutos: number;
  limite_sonecas: number;
  audio: string;
  audio_nome?: string;
  desafios: DesafioConfig[];
  criado_em: string;
  atualizado_em: string;
}

export interface DadosAlarme {
  rotulo: string;
  horario: string;
  dias_semana: DiaSemana[];
  ativo: boolean;
  soneca_minutos: number;
  limite_sonecas: number;
  audio: string;
  audio_nome?: string;
  desafios: DesafioConfig[];
}

export function criarAlarmePadrao(): DadosAlarme {
  return {
    rotulo: '',
    horario: '07:00',
    dias_semana: ['seg', 'ter', 'qua', 'qui', 'sex'],
    ativo: true,
    soneca_minutos: 5,
    limite_sonecas: 2,
    audio: 'system_default',
    audio_nome: 'Padrão do sistema',
    desafios: [],
  };
}
