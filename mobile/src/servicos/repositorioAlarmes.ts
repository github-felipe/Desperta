import { criarAlarme, editarAlarme, excluirAlarme, listarAlarmes } from '../api/alarmes';
import { Alarme, DadosAlarme, Sessao } from '../tipos';
import {
  criarAlarmeLocal,
  editarAlarmeLocal,
  excluirAlarmeLocal,
  lerAlarmesLocais,
  salvarAlarmesLocais,
} from './alarmesLocal';

/**
 * Fonte de dados dos alarmes, decidida pela sessão.
 *
 * `sessao === null` é o **modo convidado**: a lista vive só no aparelho. Com
 * sessão, a lista vem da API — mas os alarmes locais que ainda não subiram
 * continuam aparecendo junto, porque são dados reais do usuário e não uma
 * cópia velha do servidor. É o que garante o invariante da spec ("nada some,
 * nada duplica"): o que está no aparelho e não está na conta é exatamente o que
 * falta enviar, nunca um duplicado.
 */

/** Id de alarme criado no modo convidado (nunca existe no servidor). */
export function ehAlarmeLocal(alarme: Alarme): boolean {
  return alarme.id.startsWith('local_');
}

/** Alarmes que existem só no aparelho e ainda não foram enviados à conta. */
export async function alarmesPendentesDeEnvio(): Promise<Alarme[]> {
  return lerAlarmesLocais();
}

export async function listar(sessao: Sessao | null, sinal?: AbortSignal): Promise<Alarme[]> {
  if (!sessao) {
    return lerAlarmesLocais();
  }
  const remotos = await listarAlarmes(sessao, sinal);
  const pendentes = await lerAlarmesLocais();
  if (pendentes.length === 0) {
    return remotos;
  }
  // Dedupe por id E por assinatura de conteúdo.
  //
  // Por id cobre o caso comum (envio concluído, registro local já apagado). Por
  // conteúdo cobre o caso em que o POST chegou ao servidor mas a resposta se
  // perdeu: o local continua aqui sem saber do id que ganhou lá, e sem esta
  // segunda checagem o alarme apareceria duas vezes. A assinatura usa os
  // campos que o usuário reconhece — dois alarmes realmente iguais em tudo
  // seriam indistinguíveis na tela de qualquer forma.
  const idsRemotos = new Set(remotos.map((a) => a.id));
  const assinaturas = new Set(remotos.map(assinatura));
  const soLocais = pendentes.filter((a) => !idsRemotos.has(a.id) && !assinaturas.has(assinatura(a)));
  // Pendentes primeiro: são os que o usuário acabou de criar e reconhece.
  return [...soLocais, ...remotos];
}

/** Identidade "o usuário não distingue": rótulo, horário, dias e desafios. */
function assinatura(alarme: Alarme): string {
  const desafios = alarme.desafios
    .map((d) => `${d.tipo}:${d.dificuldade}:${d.quantidade}`)
    .sort()
    .join(',');
  return [alarme.rotulo, alarme.horario, [...alarme.dias_semana].sort().join('|'), desafios].join('#');
}

export async function criar(sessao: Sessao | null, dados: DadosAlarme): Promise<Alarme> {
  if (!sessao) {
    return criarAlarmeLocal(dados);
  }
  return criarAlarme(sessao, dados);
}

export async function editar(
  sessao: Sessao | null,
  alarme: Alarme,
  dados: DadosAlarme,
): Promise<Alarme> {
  if (ehAlarmeLocal(alarme)) {
    return editarAlarmeLocal(alarme.id, dados);
  }
  if (!sessao) {
    // Alarme do servidor sem sessão: acontece depois do logout, quando a lista
    // ainda tem o que veio da conta e o usuário tenta editar antes do
    // re-carregamento. Erro com nome é melhor que "erro inesperado".
    throw new Error('Entre na conta para editar este despertador.');
  }
  return editarAlarme(sessao, alarme.id, dados);
}

export async function excluir(sessao: Sessao | null, alarme: Alarme): Promise<void> {
  if (ehAlarmeLocal(alarme)) {
    await excluirAlarmeLocal(alarme.id);
    return;
  }
  if (!sessao) {
    throw new Error('Entre na conta para excluir este despertador.');
  }
  await excluirAlarme(sessao, alarme.id);
}

export interface ResultadoEnvio {
  enviados: number;
  /** Alarmes que ficaram no aparelho porque o envio falhou. */
  pendentes: number;
}

/**
 * Envia os alarmes locais para a conta, um a um, apagando do aparelho cada um
 * que subiu. Nunca é tudo-ou-nada: uma falha no terceiro alarme não pode
 * desfazer os dois que já estão na nuvem, e o que falhou continua local (e
 * visível na lista) em vez de sumir.
 *
 * `aoProgredir` é chamado ANTES de cada envio, para a UI mostrar
 * "Enviando {feitos} de {total}…" sem esperar o primeiro retorno.
 */
export async function enviarParaConta(
  sessao: Sessao,
  aoProgredir?: (feitos: number, total: number) => void,
): Promise<ResultadoEnvio> {
  const locais = await lerAlarmesLocais();
  const total = locais.length;
  if (total === 0) {
    return { enviados: 0, pendentes: 0 };
  }

  const restantes: Alarme[] = [];
  let enviados = 0;
  for (let i = 0; i < locais.length; i++) {
    aoProgredir?.(i, total);
    const alarme = locais[i];
    try {
      await criarAlarme(sessao, dadosDe(alarme));
      enviados += 1;
    } catch {
      restantes.push(alarme);
    }
  }

  // Grava o que sobrou. Se o app morrer no meio, a próxima abertura reavalia e
  // a faixa de pendência reaparece — o envio nunca "desaparece" em silêncio.
  await salvarAlarmesLocais(restantes);
  return { enviados, pendentes: restantes.length };
}

/** Só os campos que o servidor aceita; `id`/`criado_em` são dele. */
function dadosDe(alarme: Alarme): DadosAlarme {
  return {
    rotulo: alarme.rotulo,
    horario: alarme.horario,
    dias_semana: alarme.dias_semana,
    ativo: alarme.ativo,
    soneca_minutos: alarme.soneca_minutos,
    limite_sonecas: alarme.limite_sonecas,
    audio: alarme.audio,
    audio_nome: alarme.audio_nome,
    desafios: alarme.desafios,
  };
}
