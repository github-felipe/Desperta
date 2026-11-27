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

export function proximoAlarme(alarmes: Alarme[]): Alarme | null {
  const ativos = alarmes.filter((a) => a.ativo && !a.excluido);
  if (ativos.length === 0) {
    return null;
  }
  return [...ativos].sort((a, b) => a.horario.localeCompare(b.horario))[0];
}
