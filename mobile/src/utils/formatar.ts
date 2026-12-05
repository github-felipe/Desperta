import { Alarme, DiaSemana } from '../tipos';

/**
 * Dias na ordem de exibição. `curto` é o glifo do chip ("D", "S"…), `rotulo` é
 * a forma abreviada usada em resumos ("Seg") e `rotuloLongo` é o nome por
 * extenso que o leitor de tela anuncia — o chip mostra uma letra só, que seria
 * lida como "S" sem dizer de qual dia se trata.
 */
export const DIAS_ORDENADOS: {
  chave: DiaSemana;
  curto: string;
  rotulo: string;
  rotuloLongo: string;
}[] = [
  { chave: 'dom', curto: 'D', rotulo: 'Dom', rotuloLongo: 'Domingo' },
  { chave: 'seg', curto: 'S', rotulo: 'Seg', rotuloLongo: 'Segunda-feira' },
  { chave: 'ter', curto: 'T', rotulo: 'Ter', rotuloLongo: 'Terça-feira' },
  { chave: 'qua', curto: 'Q', rotulo: 'Qua', rotuloLongo: 'Quarta-feira' },
  { chave: 'qui', curto: 'Q', rotulo: 'Qui', rotuloLongo: 'Quinta-feira' },
  { chave: 'sex', curto: 'S', rotulo: 'Sex', rotuloLongo: 'Sexta-feira' },
  { chave: 'sab', curto: 'S', rotulo: 'Sáb', rotuloLongo: 'Sábado' },
];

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

/**
 * Próximo alarme a tocar de verdade.
 *
 * A versão anterior ordenava por `horario.localeCompare` — só o HH:MM, sem
 * olhar `dias_semana` nem a hora atual. Numa terça à tarde, um alarme "só
 * segunda" aparecia como "Próximo" se tivesse o menor horário, mesmo tendo
 * mais de 5 dias até disparar.
 *
 * Aqui cada alarme tem seu próximo instante calculado (mesma regra do
 * agendamento: horário local do aparelho; `dias_semana` vazio = ocorrência
 * única) e vence o menor deles.
 */
export function proximoDisparo(alarme: Alarme, referencia = new Date()): Date | null {
  if (!alarme.ativo || alarme.excluido) {
    return null;
  }

  const [hStr, mStr] = alarme.horario.split(':');
  const hour = Number(hStr);
  const minute = Number(mStr);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return null;
  }

  if (alarme.dias_semana.length === 0) {
    const unico = new Date(referencia);
    unico.setHours(hour, minute, 0, 0);
    if (unico <= referencia) {
      unico.setDate(unico.getDate() + 1);
    }
    return unico;
  }

  // 8 dias cobrem qualquer combinação de dias da semana a partir de hoje.
  for (let adiante = 0; adiante < 8; adiante++) {
    const candidato = new Date(referencia);
    candidato.setDate(candidato.getDate() + adiante);
    candidato.setHours(hour, minute, 0, 0);
    if (candidato <= referencia) {
      continue;
    }
    const chave: DiaSemana = (
      ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'] as DiaSemana[]
    )[candidato.getDay()];
    if (alarme.dias_semana.includes(chave)) {
      return candidato;
    }
  }
  return null;
}

export function proximoAlarme(alarmes: Alarme[], referencia = new Date()): Alarme | null {
  let melhor: Alarme | null = null;
  let melhorInstante = Number.POSITIVE_INFINITY;

  for (const alarme of alarmes) {
    const instante = proximoDisparo(alarme, referencia);
    if (instante && instante.getTime() < melhorInstante) {
      melhor = alarme;
      melhorInstante = instante.getTime();
    }
  }

  return melhor;
}
