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
  // A conta também é deduplicada **contra si mesma**.
  //
  // Sem isso o par remoto×remoto passa intacto: `enviarParaConta` (antes de
  // consultar a conta) reenviava os locais a cada login, o POST cria sempre id
  // novo e a lista mostrava 4 linhas onde o usuário reconhece 2. O dedupe
  // local×remoto abaixo nunca cobriu esse caso porque compara gavetas
  // diferentes.
  //
  // Fica a primeira ocorrência (ordem do servidor). Duas linhas idênticas em
  // rótulo, horário, dias e desafios são indistinguíveis para o usuário de
  // qualquer forma — é a mesma definição de identidade que `adotarComoLocais`
  // já usa desde o logout.
  const vistasRemoto = new Set<string>();
  const remotosUnicos = remotos.filter((a) => {
    const chave = assinatura(a);
    if (vistasRemoto.has(chave)) {
      return false;
    }
    vistasRemoto.add(chave);
    return true;
  });
  if (pendentes.length === 0) {
    return remotosUnicos;
  }
  // Dedupe por id E por assinatura de conteúdo.
  //
  // Por id cobre o caso comum (envio concluído, registro local já apagado). Por
  // conteúdo cobre o caso em que o POST chegou ao servidor mas a resposta se
  // perdeu: o local continua aqui sem saber do id que ganhou lá, e sem esta
  // segunda checagem o alarme apareceria duas vezes. A assinatura usa os
  // campos que o usuário reconhece — dois alarmes realmente iguais em tudo
  // seriam indistinguíveis na tela de qualquer forma.
  const idsRemotos = new Set(remotosUnicos.map((a) => a.id));
  const soLocais = pendentes.filter((a) => !idsRemotos.has(a.id) && !vistasRemoto.has(assinatura(a)));
  // Pendentes primeiro: são os que o usuário acabou de criar e reconhece.
  return [...soLocais, ...remotosUnicos];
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
  /** Alarmes que este envio CRIOU na conta. */
  enviados: number;
  /**
   * Alarmes locais que já existiam na conta (mesma assinatura) e por isso não
   * foram postados. Sem este número o anúncio de sucesso diria "Seus 0
   * alarmes estão na nuvem" num relogin em que nada precisava subir.
   */
  jaNaConta: number;
  /** Alarmes que ficaram no aparelho porque o envio falhou. */
  pendentes: number;
}

/**
 * Envia os alarmes locais para a conta, um a um, apagando do aparelho cada um
 * que subiu. Nunca é tudo-ou-nada: uma falha no terceiro alarme não pode
 * desfazer os dois que já estão na nuvem, e o que falhou continua local (e
 * visível na lista) em vez de sumir.
 *
 * **Antes de postar, consulta a conta.** O POST cria sempre id novo (o backend
 * não é idempotente), então reenviar às cegas a cada login somava +2 por ciclo
 * e estourava o teto de 30 alarmes em ~15 relogins. A comparação é pela
 * assinatura de conteúdo — a mesma identidade que a lista e o logout usam —, e
 * o local que já está na conta simplesmente sai do aparelho em vez de virar
 * uma segunda cópia no servidor.
 *
 * A consulta é best-effort: se falhar (offline, servidor fora), cai no
 * comportamento antigo (tenta postar tudo). O POST também vai falhar e os
 * alarmes ficam pendentes no aparelho — o que nunca acontece é perdê-los.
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
    return { enviados: 0, jaNaConta: 0, pendentes: 0 };
  }

  // Retrato da conta ANTES do primeiro POST: depois dele o que foi criado
  // entraria na comparação e o segundo local idêntico seria descartado como
  // "já estava lá" mesmo tendo acabado de ser criado nesta rodada.
  const naConta = new Set<string>();
  let contaConsultada = false;
  try {
    for (const remoto of await listarAlarmes(sessao)) {
      naConta.add(assinatura(remoto));
    }
    contaConsultada = true;
  } catch {
    // Sem retrato da conta: segue com o envio cego de antes.
  }
  const jaVistas = new Set<string>();

  const restantes: Alarme[] = [];
  let enviados = 0;
  let jaNaContaCount = 0;
  for (let i = 0; i < locais.length; i++) {
    aoProgredir?.(i, total);
    const alarme = locais[i];
    const chave = assinatura(alarme);
    // Já está na conta (de outro aparelho ou de uma sessão anterior): o
    // aparelho fica com a versão do servidor, que é a que a lista mostra.
    //
    // `jaVistas` cobre o caso de a conta ter DUAS cópias idênticas (já
    // duplicada antes desta correção): os dois locais correspondentes saem do
    // aparelho, mas nenhum vira uma terceira cópia no servidor.
    if (contaConsultada && (naConta.has(chave) || jaVistas.has(chave))) {
      jaVistas.add(chave);
      jaNaContaCount += 1;
      continue;
    }
    jaVistas.add(chave);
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
  return { enviados, jaNaConta: jaNaContaCount, pendentes: restantes.length };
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
