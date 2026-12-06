import { Alarme, DiaSemana } from '../tipos';

export const DIAS_ORDENADOS: { chave: DiaSemana; curto: string; rotulo: string }[] = [
  { chave: 'dom', curto: 'D', rotulo: 'Dom' },
  { chave: 'seg', curto: 'S', rotulo: 'Seg' },
  { chave: 'ter', curto: 'T', rotulo: 'Ter' },
  { chave: 'qua', curto: 'Q', rotulo: 'Qua' },
  { chave: 'qui', curto: 'Q', rotulo: 'Qui' },
  { chave: 'sex', curto: 'S', rotulo: 'Sex' },
  { chave: 'sab', curto: 'S', rotulo: 'Sáb' },
];

/** Nome por extenso do dia — o chip mostra só a inicial, o leitor de tela não pode. */
export const DIAS_EXTENSO: Record<DiaSemana, string> = {
  dom: 'Domingo',
  seg: 'Segunda-feira',
  ter: 'Terça-feira',
  qua: 'Quarta-feira',
  qui: 'Quinta-feira',
  sex: 'Sexta-feira',
  sab: 'Sábado',
};

/** Índice de `Date.getDay()` (0 = domingo) para a chave do modelo. */
const CHAVE_POR_DIA: DiaSemana[] = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

export function formatarDiasResumo(dias: DiaSemana[]): string {
  if (dias.length === 0) {
    return 'Uma vez';
  }
  if (dias.length === 7) {
    return 'Todos os dias';
  }
  const uteis: DiaSemana[] = ['seg', 'ter', 'qua', 'qui', 'sex'];
  if (dias.length === 5 && uteis.every((d) => dias.includes(d))) {
    return 'Seg – Sex';
  }
  if (dias.length === 2 && dias.includes('sab') && dias.includes('dom')) {
    return 'Fins de semana';
  }
  return DIAS_ORDENADOS.filter((d) => dias.includes(d.chave))
    .map((d) => d.rotulo)
    .join(', ');
}

export function horarioParaDate(horario: string): Date {
  const [h, m] = horario.split(':').map(Number);
  const data = new Date();
  data.setHours(Number.isFinite(h) ? h : 7, Number.isFinite(m) ? m : 0, 0, 0);
  return data;
}

export function dateParaHorario(data: Date): string {
  const h = String(data.getHours()).padStart(2, '0');
  const m = String(data.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function proximaDataUnica(horario: string, agora: Date): Date | null {
  const [h, m] = horario.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) {
    return null;
  }
  const alvo = new Date(agora);
  alvo.setHours(h, m, 0, 0);
  if (alvo <= agora) {
    alvo.setDate(alvo.getDate() + 1);
  }
  return alvo;
}

/**
 * Próximo instante real em que o alarme toca, a partir de `agora`.
 *
 * - Alarme sem dias é "uma vez": a próxima ocorrência é hoje (se o horário
 *   ainda não passou) ou amanhã.
 * - Alarme recorrente é o primeiro dos seus dias da semana cujo horário ainda
 *   não passou, ao longo dos próximos 7 dias.
 */
export function proximaOcorrencia(alarme: Alarme, agora: Date = new Date()): Date | null {
  if (alarme.dias_semana.length === 0) {
    return proximaDataUnica(alarme.horario, agora);
  }
  const [h, m] = alarme.horario.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) {
    return null;
  }
  for (let offset = 0; offset <= 7; offset++) {
    const candidato = new Date(agora);
    candidato.setDate(agora.getDate() + offset);
    candidato.setHours(h, m, 0, 0);
    if (candidato <= agora) {
      continue;
    }
    if (alarme.dias_semana.includes(CHAVE_POR_DIA[candidato.getDay()])) {
      return candidato;
    }
  }
  return null;
}

export interface ProximoAlarme {
  alarme: Alarme;
  /** Instante real do próximo disparo. */
  quando: Date;
}

/**
 * Alarme que vai tocar primeiro. Ordena pelo instante real (dias da semana +
 * horário vs. agora), não pela string "HH:MM" — senão um alarme de segunda
 * 09:00 apareceria como "próximo" num sábado só por ter horário menor.
 */
export function proximoAlarme(alarmes: Alarme[], agora: Date = new Date()): ProximoAlarme | null {
  const ativos = alarmes.filter((a) => a.ativo && !a.excluido);
  let melhor: ProximoAlarme | null = null;
  for (const alarme of ativos) {
    const quando = proximaOcorrencia(alarme, agora);
    if (!quando) {
      continue;
    }
    if (!melhor || quando.getTime() < melhor.quando.getTime()) {
      melhor = { alarme, quando };
    }
  }
  return melhor;
}

/** "Hoje", "Amanhã" ou o dia da semana — prefixo curto para o cabeçalho. */
export function rotuloDiaRelativo(quando: Date, agora: Date = new Date()): string {
  const inicioHoje = new Date(agora);
  inicioHoje.setHours(0, 0, 0, 0);
  const inicioAlvo = new Date(quando);
  inicioAlvo.setHours(0, 0, 0, 0);
  const dias = Math.round((inicioAlvo.getTime() - inicioHoje.getTime()) / 86_400_000);
  if (dias <= 0) {
    return 'Hoje';
  }
  if (dias === 1) {
    return 'Amanhã';
  }
  if (dias < 7) {
    return DIAS_ORDENADOS[quando.getDay()].rotulo;
  }
  return `${dias} dias`;
}

/**
 * Compatibilidade: o agendador (`agendaLocal.ts`) ainda pede o instante do
 * próximo disparo de um alarme isolado. É a mesma regra de `proximaOcorrencia`,
 * exposta com o nome que o serviço usa desde o R4.
 */
export function proximoDisparo(alarme: Alarme, referencia = new Date()): Date | null {
  if (!alarme.ativo || alarme.excluido) {
    return null;
  }
  return proximaOcorrencia(alarme, referencia);
}
