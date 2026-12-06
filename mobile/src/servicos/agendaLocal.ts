import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { Alarme, DiaSemana } from '../tipos';
import { proximoDisparo } from '../utils/formatar';
import {
  agendarNoNativo,
  cancelarNoNativo,
  cancelarTudoNoNativo,
  donoDoAgendamento,
  prepararCanais,
} from './despertadorNativo';
import {
  ARQUIVO_DOS_SONS,
  CANAL_DOS_SONS,
  canalDoAudio,
  normalizarAudio,
  somDoConteudo,
  somDoConteudoIOS,
  SONS_PADRAO,
} from './sons';

/**
 * Uso de áudio dos canais de despertador.
 *
 * `usage: ALARM` é o ponto do R-b: sem ele o Android toca o som no **volume de
 * notificação**, que é o que o usuário deixa quase no zero — "apitou e eu não
 * ouvi" é o mesmo defeito que "não apitou". Com `ALARM` o som usa o volume de
 * despertador e é roteado como alarme.
 *
 * `contentType: SONIFICATION` é o par correto de `ALARM` (o sistema sabe que
 * não é música nem voz).
 *
 * Lido dentro da função, e não no topo do módulo, de propósito: um enum
 * ausente no módulo nativo (plataforma sem o export, versão diferente do SDK)
 * derrubaria o `import` inteiro e, com ele, **todo** o agendamento de alarmes —
 * um erro de canal de som viraria "nenhum despertador agenda". Aqui o pior
 * caso é um canal sem uso de áudio explícito, que é degradação, não queda.
 */
function audioDeAlarme(): {
  usage: Notifications.AndroidAudioUsage;
  contentType: Notifications.AndroidAudioContentType;
} {
  return {
    usage: Notifications.AndroidAudioUsage.ALARM,
    contentType: Notifications.AndroidAudioContentType.SONIFICATION,
  };
}

/**
 * Chave do registro local de notificações agendadas.
 *
 * `{ alarmes: { [alarmeId]: string[] }, sonecas: { [alarmeId]: string[] } }`
 *
 * As duas gavetas são o que impede a sincronização da agenda de apagar a
 * soneca que o usuário acabou de pedir: o sync só mexe em `alarmes`. Sonecas
 * têm ciclo de vida próprio — nascem no toque em "Soneca" e são dispensadas ao
 * tocar, ao sonegar de novo, ao desligar o alarme ou no logout.
 */
const CHAVE_AGENDADOS = 'desperta_notificacoes_agendadas';

/** Discriminador em `content.data`: separa trigger de despertador de soneca. */
const TIPO_ALARME = 'alarme';
const TIPO_SONECA = 'soneca';

/**
 * Identificador da categoria de notificação do despertador.
 *
 * Serve a dois fins, e é importante não confundir:
 *
 * 1. **Ações** (Android e iOS): registrada por `registrarCategoriaDoAlarme()`,
 *    é o que permite ao alarme oferecer "Soneca" e "Desligar" direto na
 *    notificação, sem abrir o app.
 * 2. **Dica de categoria** para o sistema: `content.categoryIdentifier` viaja
 *    no payload e é o que um build nativo (ou um serviço de alarme) usa para
 *    decidir apresentação — é a metade ALCANÇÁVEL do R-c.
 *
 * O que isto **não** faz é abrir a tela em `fullScreenIntent`: o
 * `expo-notifications@58` não expõe esse builder (grep por `fullScreenIntent`
 * no pacote devolve zero; o `NotificationContentInput` nem tem o campo — um
 * `fullScreenIntent: true` aqui quebra o typecheck). Tela cheia real exige
 * `USE_FULL_SCREEN_INTENT` no manifesto e `setFullScreenIntent()` no
 * `NotificationCompat.Builder`, que a lib não chama. Ver o handoff.
 */
export const CATEGORIA_ALARME = 'desperta.alarme';

/**
 * Orçamento de triggers deste app.
 *
 * O iOS mantém no máximo **64 notificações locais pendentes** e descarta o
 * excedente em silêncio (sem erro nem log). O limite é **por trigger**, não por
 * alarme: um alarme de 7 dias consome 7. O backend aceita 30 alarmes, então
 * 30 × 7 = 210 triggers — mais de 3× o teto.
 *
 * Política (não é corte guloso pela ordem da API, que deixava os últimos
 * alarmes da lista completamente mudos):
 *   1. cada alarme ativo recebe a sua **próxima** ocorrência — nenhum alarme
 *      fica sem nenhum trigger por causa de um vizinho que usa 7 dias;
 *   2. o que sobra do orçamento é distribuído pela ordem global de "toca
 *      primeiro", não por alarme — assim os 7 dias de quem toca cedo não
 *      consomem o espaço de quem toca tarde.
 * Os triggers `WEEKLY` se repetem sozinhos, então a agenda não depende de o app
 * abrir para se renovar: é isso que permite um orçamento fixo sem janela
 * deslizante em JS (que precisaria de background task e não é confiável).
 */
const LIMITE_NOTIFICACOES_IOS = 56;
/**
 * Fatia do teto de 64 do iOS reservada às sonecas, que também são triggers.
 *
 * Não é só documentação: `sincronizarAgendaLocal` **desconta** as sonecas
 * pendentes deste orçamento (`56 - sonecasVivas`). Antes o planejador recebia
 * sempre 56 e uma soneca por alarme permitia 30 pendentes — 86 triggers, com o
 * iOS descartando 22 em silêncio. Some com `RESERVA` porque o teto duro do
 * sistema é 64; o app se limita a 56 + o que já está vivo, e 56 é o número que
 * deixa margem para as sonecas simultâneas sem quebrar alarme nenhum.
 */
const RESERVA_SONECAS_IOS = 8;

/**
 * Teto de triggers **desta plataforma**.
 *
 * `Infinity` no Android é intencional: o limite de 64 é do iOS. Aplicá-lo no
 * Android cortaria alarmes válidos em silêncio (30 alarmes × 7 dias virariam 56
 * triggers em vez de 210), e o sintoma apareceria só em produção, com muitos
 * alarmes. Regra derivada do SO tem de morar atrás de `Platform.OS`, nunca numa
 * constante global.
 */
function tetoDeTriggers(): number {
  return Platform.OS === 'ios' ? LIMITE_NOTIFICACOES_IOS : Number.POSITIVE_INFINITY;
}

/** Re-tentativas por trigger antes de contar falha. */
const TENTATIVAS = 2;

/**
 * Prazo máximo de espera pelo retorno da tela de "Alarmes e lembretes".
 * O SDK 58 documenta que, se o usuário **revogar** a permissão ali, o Android
 * reinicia o app e a Promise não resolve; sem teto o banner ficaria "pedindo"
 * para sempre.
 */
const PRAZO_PEDIDO_EXATO_MS = 20000;

// 1 = Domingo ... 7 = Sábado (padrão expo-notifications)
const WEEKDAY_MAP: Record<DiaSemana, number> = {
  dom: 1,
  seg: 2,
  ter: 3,
  qua: 4,
  qui: 5,
  sex: 6,
  sab: 7,
};

/** 0 = Domingo ... 6 = Sábado (`Date.getDay`) */
const DIA_JS: Record<DiaSemana, number> = {
  dom: 0,
  seg: 1,
  ter: 2,
  qua: 3,
  qui: 4,
  sex: 5,
  sab: 6,
};

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

type RegistroPorAlarme = Record<string, string[]>;

/** Como o Android entrega o trigger (`NotificationDelivery` do SDK 58). */
export type Entrega = 'alarmClock' | 'bestEffort';

interface Registro {
  alarmes: RegistroPorAlarme;
  sonecas: RegistroPorAlarme;
}

function registroVazio(): Registro {
  return { alarmes: {}, sonecas: {} };
}

/**
 * Lê o registro aceitando o formato antigo (`{ [alarmeId]: string[] }`, sem
 * gavetas). Ali tudo é tratado como trigger de alarme: uma soneca pendente do
 * formato antigo é cancelada no primeiro sync, mas é recriada pelo próximo
 * toque em "Soneca" — migrar assim é seguro e não deixa lixo.
 */
function normalizarRegistro(bruto: unknown): Registro {
  const registro = registroVazio();
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) {
    return registro;
  }
  const objeto = bruto as Record<string, unknown>;

  const comoMapa = (valor: unknown): RegistroPorAlarme => {
    const mapa: RegistroPorAlarme = {};
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) {
      return mapa;
    }
    for (const [chave, ids] of Object.entries(valor as Record<string, unknown>)) {
      if (Array.isArray(ids)) {
        mapa[chave] = ids.filter((id): id is string => typeof id === 'string');
      }
    }
    return mapa;
  };

  if (!('alarmes' in objeto) && !('sonecas' in objeto)) {
    registro.alarmes = comoMapa(objeto);
    return registro;
  }

  registro.alarmes = comoMapa(objeto.alarmes);
  registro.sonecas = comoMapa(objeto.sonecas);
  return registro;
}

async function lerRegistro(): Promise<Registro> {
  try {
    const bruto = await AsyncStorage.getItem(CHAVE_AGENDADOS);
    if (!bruto) {
      return registroVazio();
    }
    return normalizarRegistro(JSON.parse(bruto) as unknown);
  } catch {
    return registroVazio();
  }
}

async function gravarRegistro(registro: Registro): Promise<void> {
  await AsyncStorage.setItem(CHAVE_AGENDADOS, JSON.stringify(registro));
}

/**
 * Cancela os triggers de um alarme. Usa `cancelScheduledNotificationAsync`
 * por id (e não `cancelAll`) para não derrubar sonecas nem os demais alarmes.
 */
async function cancelarIds(ids: string[]): Promise<void> {
  await Promise.all(
    ids.map((id) =>
      // Um id já disparado não existe mais no sistema; o erro é esperado.
      Notifications.cancelScheduledNotificationAsync(id).catch(() => {}),
    ),
  );
}

/**
 * Cria (uma vez) os canais de notificação dos sons.
 *
 * Android 8+ só aceita `content.sound` por CANAL — ver `sons.ts`. Como o
 * usuário escolhe o som do alarme, cada som recebe o seu canal, todos com uso
 * de áudio de ALARME para tocar no volume de despertador.
 *
 * **O canal do som do sistema não pode nascer aqui.** O `expo-notifications` só
 * sabe transformar nome de arquivo em `android.resource://…/raw/<nome>`; para
 * qualquer outra string ele devolve `DEFAULT_NOTIFICATION_URI` **sem erro**.
 * A URI simbólica do alarme do aparelho (`content://settings/system/alarm_alert`)
 * e o `setSound(uri, AudioAttributes(USAGE_ALARM, …))` só existem no módulo
 * nativo — daí a primeira tentativa ser `prepararCanais`.
 *
 * O caminho antigo continua como degradação (build sem o módulo): os canais `-v3`
 * são criados pelo expo-notifications com o arquivo de `res/raw`, e o som do
 * sistema cai no toque embutido em vez de ficar mudo.
 *
 * `idempotente por construção`: o Android ignora uma nova criação de canal com
 * o mesmo id (só name/description mudam), então chamar isto a cada sync não
 * reescreve nada nem perde a escolha de som do usuário no sistema.
 */
async function prepararCanaisDeSom(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  // Caminho preferido: módulo nativo, com a URI simbólica do alarme do aparelho.
  const canais = SONS_PADRAO.map((som) => ({
    id: CANAL_DOS_SONS[som.id],
    nome: `Despertadores · ${som.nome}`,
    som: som.arquivo === null ? ('sistema' as const) : som.arquivo,
  }));
  if (await prepararCanais(canais)) {
    return;
  }

  // Um canal que falha (export ausente, versão de SDK, validação nativa) não
  // pode levar o agendamento junto: os triggers são mais importantes que a
  // configuração do canal, e o alarme ainda toca com o canal que o sistema
  // tiver. Por isso cada canal é criado independente e o erro é contido.
  await Promise.all(
    SONS_PADRAO.map(async (som) => {
      try {
        await Notifications.setNotificationChannelAsync(CANAL_DOS_SONS[som.id], {
          name: `Despertadores · ${som.nome}`,
          description: `Despertadores com o som "${som.nome}"`,
          importance: Notifications.AndroidImportance.MAX,
          // O arquivo precisa estar em `res/raw`, publicado pelo array `sounds`
          // do plugin em app.json. Nome errado cai no som padrão SEM erro.
          // `system_alarm` não tem arquivo: degrada para o toque embutido —
          // audível, e a UI sabe (via `capacidades()`) que o alarme do aparelho
          // não está disponível neste build.
          sound: som.arquivo ?? ARQUIVO_DOS_SONS.padrao,
          audioAttributes: audioDeAlarme(),
          vibrationPattern: [0, 400, 250, 400],
          bypassDnd: true,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        });
      } catch {
        // Segue: o trigger vai usar este canal de qualquer forma e o Android
        // cria um canal implícito (sem som de alarme) se ele não existir.
        // A sonda `verifica-som-do-alarme.cjs` é quem cobra a configuração.
      }
    }),
  );
}

async function prepararPermissoesECanal(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }

  if (Platform.OS === 'android') {
    await prepararCanaisDeSom();
  }

  const { status: atual } = await Notifications.getPermissionsAsync();
  if (atual === 'granted') {
    return true;
  }
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

/**
 * Estado da permissão de alarme exato ("Alarmes e lembretes") no Android.
 *
 * `expo-notifications@58` só chama `AlarmManager.setAlarmClock()` quando
 * `canScheduleExactAlarms()` é true. Sem a permissão o trigger com
 * `delivery: 'alarmClock'` é **aceito** e entregue como inexato — no Android 12+
 * isso significa atraso de minutos sob Doze, sem nenhum erro na API. Ou seja: a
 * API não "falha", ela degrada em silêncio, e é o app que tem de perceber.
 *
 * `desconhecido` cobre o caso do módulo nativo não existir no build (Expo Go,
 * build antigo): aí não se sabe nem se a permissão foi negada, e mandar o
 * usuário para as configurações seria teatro.
 */
export type EstadoAlarmeExato = 'concedido' | 'negado' | 'desconhecido';

export async function estadoAlarmeExato(): Promise<EstadoAlarmeExato> {
  if (Platform.OS !== 'android') {
    return 'concedido';
  }
  try {
    const { status } = await Notifications.getExactAlarmPermissionsAsync();
    return status === 'granted' ? 'concedido' : 'negado';
  } catch {
    return 'desconhecido';
  }
}

/**
 * Confere se o Android permite alarme exato. Sem `SCHEDULE_EXACT_ALARM` /
 * `USE_EXACT_ALARM` o sistema cai para `bestEffort` e o toque atrasa sob Doze —
 * para um despertador isso é desvio de minutos. A permissão é declarada em
 * `app.json` (`android.permissions`); esta função só reporta o estado em tempo
 * de execução (o usuário pode revogá-la no Android 14+).
 */
export async function alarmeExatoPermitido(): Promise<boolean> {
  return (await estadoAlarmeExato()) === 'concedido';
}

/**
 * Pede a permissão de alarme exato ("Alarmes e lembretes"), abrindo a tela de
 * configurações do sistema, e devolve o estado resultante.
 *
 * Só deve ser chamado a partir de uma ação explícita do usuário — é um intent
 * de Settings, não um prompt.
 *
 * Duas armadilhas documentadas no SDK 58:
 * 1. declarar `SCHEDULE_EXACT_ALARM` é pré-requisito; sem a declaração a
 *    chamada **rejeita**;
 * 2. se o usuário revogar a permissão na tela, o Android reinicia o app e a
 *    Promise **nunca resolve**. Daí a corrida com prazo: a UI não pode ficar
 *    esperando para sempre.
 */
export async function solicitarAlarmeExato(): Promise<EstadoAlarmeExato> {
  if (Platform.OS !== 'android') {
    return 'concedido';
  }
  try {
    const pedido = Notifications.requestExactAlarmPermissionsAsync().catch(() => null);
    await Promise.race([
      pedido,
      new Promise((resolver) => setTimeout(resolver, PRAZO_PEDIDO_EXATO_MS)),
    ]);
  } catch {
    // Sem a declaração no manifesto a chamada rejeita; o estado abaixo conta.
  }
  return estadoAlarmeExato();
}

/**
 * Próxima ocorrência de um horário HH:MM, hoje se ainda não passou.
 * (O cálculo do próximo disparo considerando `dias_semana` vive em
 * `utils/formatar.ts` e é compartilhado com o cabeçalho da lista.)
 */
function proximaDataUnica(horario: string, referencia = new Date()): Date {
  const [hStr, mStr] = horario.split(':');
  const alvo = new Date(referencia);
  alvo.setHours(Number(hStr), Number(mStr), 0, 0);
  if (alvo <= referencia) {
    alvo.setDate(alvo.getDate() + 1);
  }
  return alvo;
}

function conteudoDoAlarme(alarme: Alarme): Notifications.NotificationContentInput {
  const corpo =
    alarme.desafios.length > 0
      ? 'Toque para resolver os desafios e desligar'
      : 'Toque para desligar o despertador';

  return {
    title: `${alarme.horario} · ${alarme.rotulo}`,
    body: corpo,
    // R-a: o som ESCOLHIDO no alarme, não 'default'. O usuário abria o seletor,
    // escolhia 'bipe', e o despertador tocava o toque padrão do sistema — a
    // escolha era decorativa. `somDoConteudo` devolve `undefined` para áudio
    // personalizado (arquivo do aparelho não está em res/raw nem no bundle).
    //
    // **iOS tem uma razão a mais para não ser o mesmo valor:** lá não existe
    // URI de alarme do sistema, então `system_alarm` precisa cair no toque do
    // bundle — o único som que o `UNNotificationSound` aceita. No Android 8+
    // este campo é ignorado mesmo (quem manda é o canal).
    sound:
      Platform.OS === 'ios'
        ? somDoConteudoIOS(alarme.audio)
        : somDoConteudo(alarme.audio),
    priority: Notifications.AndroidNotificationPriority.MAX,
    sticky: true,
    autoDismiss: false,
    // Categoria de ALARME: no Android é o que dá ao sistema a dica de que isto
    // não é um heads-up qualquer (e é o que o `setNotificationCategoryAsync`
    // registrado em `App.tsx` usa para montar as ações do alarme).
    categoryIdentifier: CATEGORIA_ALARME,
    // `tipo` é o discriminador que permite ao sync cancelar só triggers de
    // despertador: sem ele, a soneca recém-agendada (que carrega o mesmo
    // `alarmeId`) era cancelada no remonte da lista e o alarme nunca tocava.
    data: { alarmeId: alarme.id, tipo: TIPO_ALARME },
  };
}

/**
 * Entrega a usar no trigger.
 *
 * Não é `'alarmClock'` cego: sem a permissão exata o SDK aceita o valor e
 * **cai para `bestEffort` sem avisar**. Pedir `bestEffort` quando já se sabe que
 * a permissão falta deixa o estado honesto e rastreável (a tela avisa com base
 * nisso), em vez de prometer um alarme exato que o sistema não vai entregar.
 */
async function entregaDeAlarme(): Promise<Entrega> {
  return (await estadoAlarmeExato()) === 'concedido' ? 'alarmClock' : 'bestEffort';
}

/**
 * Resultado honesto da sincronização.
 *
 * Antes a função não devolvia nada útil (ou devolvia `{agendados, falhas}` em
 * outra árvore) e a tela descartava — falha parcial ficava invisível: 30
 * alarmes com 5 falhas mostravam a lista inteira e nenhum aviso, e o usuário
 * só descobria no dia em que o despertador não tocava.
 */
export interface ResultadoAgenda {
  /** `false` na web: não há agenda local, e isso não é falha. */
  suportado: boolean;
  /** Triggers criados com sucesso. */
  agendados: number;
  /** Triggers que falharam mesmo depois da re-tentativa. */
  falhas: number;
  /**
   * Ocorrências que não couberam no orçamento do sistema.
   * Sempre 0 no Android: o teto de 64 notificações é do iOS.
   */
  cortados: number;
  /** Alarmes que perderam pelo menos uma ocorrência (ou todas). */
  alarmesIncompletos: string[];
  /** Entrega efetiva: `bestEffort` significa "pode atrasar" no Android. */
  entrega: Entrega;
}

function resultadoVazio(suportado: boolean): ResultadoAgenda {
  return {
    suportado,
    agendados: 0,
    falhas: 0,
    cortados: 0,
    alarmesIncompletos: [],
    entrega: 'alarmClock',
  };
}

/** Próxima vez que este dia da semana toca neste horário (hoje conta). */
function proximaOcorrenciaDoDia(
  dia: DiaSemana,
  hour: number,
  minute: number,
  referencia = new Date(),
): Date {
  for (let adiante = 0; adiante <= 7; adiante++) {
    const candidato = new Date(referencia);
    candidato.setDate(candidato.getDate() + adiante);
    candidato.setHours(hour, minute, 0, 0);
    if (candidato > referencia && candidato.getDay() === DIA_JS[dia]) {
      return candidato;
    }
  }
  // Inalcançável com dia válido; o fallback mantém a ordenação sã.
  const fallback = new Date(referencia);
  fallback.setDate(fallback.getDate() + 7);
  fallback.setHours(hour, minute, 0, 0);
  return fallback;
}

/** Triggers deste app que o sistema ainda tem pendentes, com o tipo. */
async function pendentesNoSistema(): Promise<Array<{ id: string; soneca: boolean }>> {
  try {
    const pendentes = await Notifications.getAllScheduledNotificationsAsync();
    const lista: Array<{ id: string; soneca: boolean }> = [];
    for (const pedido of pendentes) {
      const dados = pedido.content.data as Record<string, unknown> | null | undefined;
      if (!dados) {
        continue;
      }
      if (dados.tipo === TIPO_SONECA) {
        lista.push({ id: pedido.identifier, soneca: true });
      } else if (typeof dados.alarmeId === 'string') {
        lista.push({ id: pedido.identifier, soneca: false });
      }
    }
    return lista;
  } catch {
    // Sem leitura da agenda do sistema: o registro local basta.
    return [];
  }
}

/**
 * Quantas sonecas estão VIVAS agora (registro local + o que o sistema reporta,
 * sem contar o mesmo id duas vezes).
 *
 * Existe porque a reserva de 8 do R4 era só um número no comentário: o
 * planejador recebia sempre 56 e uma soneca por alarme permitia 30 pendentes —
 * 56 + 30 = 86 triggers, e o iOS descarta os 22 excedentes em silêncio, que é
 * exatamente o alarme mudo que o R4 dizia ter eliminado.
 */
async function contarSonecasVivas(registro: Registro): Promise<number> {
  const ids = new Set<string>(Object.values(registro.sonecas).flat());
  for (const { id, soneca } of await pendentesNoSistema()) {
    if (soneca) {
      ids.add(id);
    }
  }
  return ids.size;
}


export interface Candidato {
  alarme: Alarme;
  quando: Date;
  trigger: Notifications.NotificationTriggerInput;
}

/**
 * Decide QUAIS triggers cabem no orçamento. Função pura, separada do agendamento
 * para ser exercitável sem nativo — a política é a parte difícil.
 *
 * Devolve também o que ficou de fora (`cortados`) e quais alarmes perderam
 * ocorrência (`limitados`), porque a tela precisa avisar em vez de mostrar a
 * lista inteira como se estivesse tudo agendado.
 */
export function planejarTriggers(
  alarmes: Alarme[],
  entrega: Entrega,
  teto: number = LIMITE_NOTIFICACOES_IOS,
  referencia = new Date(),
): { escolhidos: Candidato[]; cortados: Candidato[]; limitados: Set<string> } {
  const ativos = alarmes
    .filter((a) => a.ativo && !a.excluido)
    .map((alarme) => ({ alarme, candidatos: candidatosDoAlarme(alarme, entrega, referencia) }));

  const execucoes: Candidato[] = [];

  // Passada 1 — garantia: cada alarme ativo, na ordem de quem toca primeiro,
  // recebe a sua próxima ocorrência.
  const ordenados = ativos
    .filter((x) => x.candidatos.length > 0)
    .sort((a, b) => a.candidatos[0].quando.getTime() - b.candidatos[0].quando.getTime());

  const escolhidos: Candidato[] = [];
  const excedentes: Candidato[] = [];
  for (const { candidatos } of ordenados) {
    if (escolhidos.length < teto) {
      escolhidos.push(candidatos[0]);
      execucoes.push(...candidatos.slice(1));
    } else {
      // Orçamento acabou na passada 1: o resto (inclusive a primeira ocorrência
      // deste alarme) tem de entrar em `cortados`, senão o alarme desapareceria
      // sem aviso — exatamente o silêncio que este bug pedia para eliminar.
      excedentes.push(...candidatos);
    }
  }

  // Passada 2 — o resto do orçamento vai para as ocorrências mais próximas,
  // independentemente do alarme de origem.
  execucoes.sort((a, b) => a.quando.getTime() - b.quando.getTime());
  const espaco = Number.isFinite(teto) ? Math.max(0, teto - escolhidos.length) : execucoes.length;
  escolhidos.push(...execucoes.slice(0, espaco));
  const cortados = [...execucoes.slice(espaco), ...excedentes];

  const limitados = new Set<string>(cortados.map((c) => c.alarme.id));
  // Alarme sem nenhuma ocorrência válida (horário/dia inválido) também fica
  // mudo: entra no aviso, senão a UI mentiria "agendado".
  for (const { alarme, candidatos } of ativos) {
    if (candidatos.length === 0) {
      limitados.add(alarme.id);
    }
  }

  return { escolhidos, cortados, limitados };
}

/**
 * Triggers candidatos de um alarme, ordenados por quando tocam.
 * `dias_semana` é deduplicado: um dia repetido no payload da API criaria dois
 * triggers idênticos e queimaria orçamento à toa.
 */
function candidatosDoAlarme(
  alarme: Alarme,
  entrega: Entrega,
  referencia = new Date(),
): Candidato[] {
  const [hStr, mStr] = alarme.horario.split(':');
  const hour = Number(hStr);
  const minute = Number(mStr);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return [];
  }

  const dias = Array.from(new Set(alarme.dias_semana));
  // O canal carrega o SOM (Android 8+) e o uso de áudio de alarme; por isso é
  // derivado do alarme e não uma constante. Ver `sons.ts`.
  const canal = canalDoAudio(alarme.audio);

  if (dias.length === 0) {
    const quando = proximaDataUnica(alarme.horario, referencia);
    return [
      {
        alarme,
        quando,
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: quando,
          channelId: canal,
          delivery: entrega,
        },
      },
    ];
  }

  return dias
    .map((dia) => ({
      alarme,
      quando: proximaOcorrenciaDoDia(dia, hour, minute, referencia),
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: WEEKDAY_MAP[dia],
        hour,
        minute,
        channelId: canal,
        delivery: entrega,
      } as Notifications.NotificationTriggerInput,
    }))
    .sort((a, b) => a.quando.getTime() - b.quando.getTime());
}

/** Id nativo da soneca de um alarme (separado do id do alarme, para o cancelar não confundir). */
export function idDaSonecaNativa(alarmeId: string): string {
  return `soneca:${alarmeId}`;
}

/**
 * Tipo de som a mandar ao nativo.
 *
 * `sistema` não tem arquivo de propósito: quem toca é o alarme do aparelho,
 * resolvido pelo SO no disparo. Guardar a URI no banco (ou no registro nativo)
 * congelaria o som de HOJE — o usuário troca o alarme do celular e o nosso
 * despertador continua tocando o antigo, sem ter como consertar.
 */
function somParaNativo(audio: string): {
  somTipo: 'sistema' | 'embutido' | 'arquivo';
  somValor: string | null;
} {
  const canonico = normalizarAudio(audio);
  if (canonico === 'system_alarm') {
    return { somTipo: 'sistema', somValor: null };
  }
  const embutido = ARQUIVO_DOS_SONS[canonico];
  if (embutido) {
    return { somTipo: 'embutido', somValor: embutido };
  }
  // `content://`, `file://`, `http…`: arquivo do usuário. O nativo toca por
  // MediaPlayer e cai no alarme do aparelho se a URI morreu — o canal nunca
  // recebe esta URI (é perecível, e canal é imutável).
  return { somTipo: 'arquivo', somValor: audio };
}

/**
 * Sincroniza pelo DONO NATIVO (Android sempre; iOS 26+ com AlarmKit).
 *
 * Cada alarme ativo vira UM agendamento nativo (`setAlarmClock` no Android,
 * `AlarmKit` no iOS), e o próprio nativo cuida da recorrência: o receiver se
 * re-arma para a próxima ocorrência depois de tocar. Isso também elimina o
 * orçamento de 56 triggers do iOS para os alarmes nativos — um alarme semanal é
 * um registro, não sete.
 *
 * **A soneca continua no caminho de notificação**, de propósito: ela é um toque
 * curto pedido de dentro da tela (o app está vivo, o listener de recebimento
 * roda e o loop do `expo-audio` começa). Levá-la para o `AlarmManager` daria um
 * alarme de sistema para "daqui a 5 minutos", e um alarme de sistema com o
 * `setAlarmClock` aparece no ícone de despertador do aparelho — o usuário
 * acharia que criou um alarme novo.
 *
 * Um alarme que falha no nativo NÃO cai para notificação: seria um segundo toque
 * para o mesmo alarme. Ele entra em `alarmesIncompletos` e a tela avisa — falha
 * visível, não silêncio.
 */
async function sincronizarNoNativo(
  alarmes: Alarme[],
  resultado: ResultadoAgenda,
  registroAnterior: Registro,
): Promise<ResultadoAgenda> {
  const sonecas: RegistroPorAlarme = { ...registroAnterior.sonecas };
  const porId = new Map(alarmes.map((a) => [a.id, a]));

  const ativos = alarmes.filter((a) => a.ativo && !a.excluido);
  const idsAtivos = new Set(ativos.map((a) => a.id));

  let agendados = 0;
  const falharam: string[] = [];

  for (const alarme of ativos) {
    const { somTipo, somValor } = somParaNativo(alarme.audio);
    const ok = await agendarNoNativo({
      alarmeId: alarme.id,
      horario: alarme.horario,
      dias: [...alarme.dias_semana],
      canalId: canalDoAudio(alarme.audio),
      somTipo,
      somValor,
      titulo: `${alarme.horario} · ${alarme.rotulo}`,
      corpo:
        alarme.desafios.length > 0
          ? 'Toque para resolver os desafios e desligar'
          : 'Toque para desligar o despertador',
      criarCanal: true,
      nomeCanal: `Despertadores · ${alarme.rotulo}`,
    });
    if (ok) {
      agendados += 1;
    } else {
      falharam.push(alarme.id);
    }
  }

  // Cancela no nativo quem saiu da lista (desligado, excluído ou apagado na API).
  // DEPOIS de agendar: cancelar antes deixaria o alarme de amanhã sem trigger
  // nenhum se o agendamento novo falhasse no meio.
  for (const id of Object.keys(registroAnterior.alarmes)) {
    if (!idsAtivos.has(id)) {
      await cancelarNoNativo(id);
    }
  }

  // Sonecas de alarmes que deixaram de existir morrem junto (mesma política do
  // caminho antigo: só o alarme excluído leva a soneca dele).
  for (const [alarmeId, ids] of Object.entries(sonecas)) {
    if (!porId.has(alarmeId)) {
      await cancelarIds(ids);
      delete sonecas[alarmeId];
    }
  }

  // O registro local passa a ser "quais alarmes estão no nativo" — ids de
  // notificação não existem mais para eles. A soneca continua guardando os ids
  // de notificação dela.
  const registro: RegistroPorAlarme = {};
  for (const alarme of ativos) {
    if (!falharam.includes(alarme.id)) {
      registro[alarme.id] = [];
    }
  }
  await gravarRegistro({ alarmes: registro, sonecas });

  resultado.agendados = agendados;
  resultado.falhas = falharam.length;
  resultado.cortados = 0;
  resultado.alarmesIncompletos = falharam;
  return resultado;
}

/**
 * Reagenda todas as notificações locais a partir dos alarmes ativos vindos da API.
 *
 * Diferente da versão anterior, NÃO chama `cancelAllScheduledNotificationsAsync`
 * e NÃO cancela por `data.alarmeId` genericamente: só o que tem
 * `data.tipo === 'alarme'` entra no conjunto de "antigos". A soneca, que carrega
 * `alarmeId` mas tem `tipo: 'soneca'`, fica viva — antes ela era cancelada pelo
 * sync que rodava logo após o toque em "Soneca" e o despertador nunca voltava.
 *
 * **Um dono por plataforma.** Com o módulo nativo no binário (Android sempre;
 * iOS 26+ com AlarmKit), quem agenda é ele — `AlarmManager.setAlarmClock` +
 * serviço `mediaPlayback` no Android, `AlarmManager` do AlarmKit no iOS. O JS
 * NÃO agenda a notificação do mesmo alarme: seriam dois toques sobrepostos, cada
 * um com o seu cancelamento, e o segundo impossível de parar. Sem o módulo
 * (Expo Go, APK antigo, iOS ≤ 25) o caminho antigo continua inteiro.
 */
export async function sincronizarAgendaLocal(alarmes: Alarme[]): Promise<ResultadoAgenda> {
  if (Platform.OS === 'web') {
    return resultadoVazio(false);
  }

  const resultado = resultadoVazio(true);
  resultado.entrega = await entregaDeAlarme();

  const permitido = await prepararPermissoesECanal();
  if (!permitido) {
    // Permissão de notificação negada: nenhum trigger existe, e isso precisa
    // chegar à tela — não é "tudo certo, lista vazia".
    const ativos = alarmes.filter((a) => a.ativo && !a.excluido);
    resultado.falhas = ativos.length;
    resultado.alarmesIncompletos = ativos.map((a) => a.id);
    return resultado;
  }

  const registroAnterior = await lerRegistro();

  if (donoDoAgendamento() === 'nativo') {
    return sincronizarNoNativo(alarmes, resultado, registroAnterior);
  }

  // Anfra de triggers de alarme: registro local + o que o sistema reporta.
  // A varredura cobre registro perdido/regenerado; sonecas ficam de fora.
  const idsAnteriores = new Set<string>(Object.values(registroAnterior.alarmes).flat());
  for (const { id, soneca } of await pendentesNoSistema()) {
    if (!soneca) {
      idsAnteriores.add(id);
    }
  }

  const teto = tetoDeTriggers();
  // A reserva de sonecas deixa de ser decorativa: o orçamento de ALARME é o
  // teto da plataforma MENOS as sonecas que já estão pendentes. Sem isso 30
  // alarmes + 30 sonecas coexistiam (86 triggers) e o iOS descartava 22 sem
  // avisar. `Math.max` porque uma soneca pendente pode ter sobrado de um teto
  // anterior (iOS mudou de versão, registro migrado) e o orçamento não é
  // negativo.
  const sonecasVivas = Platform.OS === 'ios' ? await contarSonecasVivas(registroAnterior) : 0;
  const orcamento = Number.isFinite(teto) ? Math.max(0, teto - sonecasVivas) : teto;
  const plano = planejarTriggers(alarmes, resultado.entrega, orcamento);
  const idsPorAlarme: RegistroPorAlarme = {};
  const novosIds = new Set<string>();
  let falhas = 0;

  for (const candidato of plano.escolhidos) {
    let id: string | null = null;
    for (let tentativa = 0; tentativa < TENTATIVAS && id === null; tentativa++) {
      try {
        id = await Notifications.scheduleNotificationAsync({
          content: conteudoDoAlarme(candidato.alarme),
          trigger: candidato.trigger,
        });
      } catch {
        id = null;
      }
    }
    if (id) {
      novosIds.add(id);
      (idsPorAlarme[candidato.alarme.id] ??= []).push(id);
    } else {
      falhas += 1;
      plano.limitados.add(candidato.alarme.id);
    }
  }

  // Remove só o que ficou para trás, depois que o novo conjunto foi agendado.
  await cancelarIds([...idsAnteriores].filter((id) => !novosIds.has(id)));

  // Sonecas: só morrem quando o alarme DEIXA DE EXISTIR (excluído, ou seja,
  // fora da lista que a API devolve).
  //
  // Deliberadamente NÃO se checa `ativo` aqui. No iOS o trigger de soneca já é
  // consumido ao tocar, então "desligar o alarme" nunca cancelou soneca por lá;
  // fazer isso só no Android seria comportamento divergente entre plataformas.
  // E o usuário já recebeu a promessa de ser acordado de novo — o alarme estar
  // desligado na lista não a revoga. Quem dispensa a soneca é o ciclo dela:
  // tocar, sonegar de novo, desligar no desafio (`cancelarSonecasDoAlarme`) ou
  // sair da conta (`cancelarTodaAgendaLocal`).
  const sonecas: RegistroPorAlarme = { ...registroAnterior.sonecas };
  const porId = new Map(alarmes.map((a) => [a.id, a]));
  for (const [alarmeId, ids] of Object.entries(sonecas)) {
    if (!porId.has(alarmeId)) {
      await cancelarIds(ids);
      delete sonecas[alarmeId];
    }
  }

  if (plano.cortados.length > 0 || falhas > 0) {
    // Sem aviso o usuário acha que o alarme está agendado e ele simplesmente
    // não toca. O teto é do sistema operacional, não uma escolha do app.
    console.warn(
      `[agendaLocal] ${plano.cortados.length + falhas} ocorrência(s) sem trigger: ` +
        `orçamento de ${Number.isFinite(orcamento) ? orcamento : LIMITE_NOTIFICACOES_IOS} ` +
        `trigger(s) (teto ${LIMITE_NOTIFICACOES_IOS} + ${RESERVA_SONECAS_IOS} de reserva, ` +
        `${sonecasVivas} soneca(s) pendente(s)) e ${falhas} falha(s) de agendamento.`,
    );
  }

  await gravarRegistro({ alarmes: idsPorAlarme, sonecas });

  resultado.agendados = novosIds.size;
  resultado.falhas = falhas;
  resultado.cortados = plano.cortados.length;
  resultado.alarmesIncompletos = [...plano.limitados];
  return resultado;
}

/**
 * Reagenda um alarme de ocorrência única depois que ele tocou.
 *
 * Sem isso um alarme com `dias_semana: []` dispara uma vez e morre: continua
 * `ativo: true` na API e na UI, mas sem trigger no aparelho. Chamado pelo
 * listener de notificação recebida (App.tsx) e ao concluir o desafio.
 */
export async function reagendarAlarmeUnico(alarme: Alarme): Promise<void> {
  if (Platform.OS === 'web' || alarme.dias_semana.length > 0) {
    return;
  }
  if (!alarme.ativo || alarme.excluido) {
    return;
  }
  const permitido = await prepararPermissoesECanal();
  if (!permitido) {
    return;
  }

  // Com o dono nativo, reagendar é agendar de novo: o receiver apaga o registro
  // de ocorrência única ao disparar (o alarme "tocou e morreu"), e cabe ao app
  // recriá-lo. Idempotente: `agendar` sobrescreve o id no `AlarmManager`.
  if (donoDoAgendamento() === 'nativo') {
    const { somTipo, somValor } = somParaNativo(alarme.audio);
    await agendarNoNativo({
      alarmeId: alarme.id,
      horario: alarme.horario,
      dias: [],
      canalId: canalDoAudio(alarme.audio),
      somTipo,
      somValor,
      titulo: `${alarme.horario} · ${alarme.rotulo}`,
      corpo:
        alarme.desafios.length > 0
          ? 'Toque para resolver os desafios e desligar'
          : 'Toque para desligar o despertador',
      criarCanal: false,
    });
    return;
  }

  const entrega = await entregaDeAlarme();
  const registro = await lerRegistro();
  await cancelarIds(registro.alarmes[alarme.id] ?? []);

  const id = await Notifications.scheduleNotificationAsync({
    content: conteudoDoAlarme(alarme),
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: proximaDataUnica(alarme.horario),
      channelId: canalDoAudio(alarme.audio),
      delivery: entrega,
    },
  });

  registro.alarmes[alarme.id] = [id];
  await gravarRegistro(registro);
}

/**
 * Agenda um novo toque após N minutos de soneca.
 *
 * Usa trigger `DATE` (instante absoluto) e não `TIME_INTERVAL` por dois
 * motivos: `TimeIntervalTriggerInput` **não aceita** `delivery`, então a soneca
 * ficava sem `alarmClock` e sujeita a Doze/batch no Android; e o `DATE` aceita
 * a mesma entrega de alarme exato dos despertadores.
 *
 * Devolve `false` quando não foi possível agendar — a tela precisa avisar em
 * vez de descontar uma soneca que nunca vai tocar.
 */
export async function agendarSonecaLocal(alarme: Alarme, minutos: number): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  const permitido = await prepararPermissoesECanal();
  if (!permitido) {
    return false;
  }

  const entrega = await entregaDeAlarme();
  const quando = new Date(Date.now() + Math.max(1, minutos) * 60 * 1000);

  const registro = await lerRegistro();
  const anteriores = registro.sonecas[alarme.id] ?? [];

  // Teto de sonecas simultâneas no iOS. O teto de 64 é do sistema e o
  // orçamento do sync já desconta as sonecas vivas, mas elas nascem DEPOIS do
  // sync (o usuário soneca com a lista montada): sem este limite, 30 alarmes
  // com uma soneca cada davam 86 triggers. `cancelarIds` aqui dispensa a mais
  // antiga — quem soneca de novo já teve a promessa anterior revogada.
  if (Platform.OS === 'ios') {
    const vivas = await contarSonecasVivas(registro);
    // `anteriores` conta para o próprio alarme: sonegar de novo substitui, não
    // soma. Só precisa abrir vaga quando a soneca é de OUTRO alarme.
    const outras = Math.max(0, vivas - (anteriores.length > 0 ? 1 : 0));
    if (outras >= RESERVA_SONECAS_IOS) {
      const excedente = outras - RESERVA_SONECAS_IOS + 1;
      const descartaveis = Object.entries(registro.sonecas)
        .filter(([id]) => id !== alarme.id)
        .slice(0, excedente);
      for (const [id, ids] of descartaveis) {
        await cancelarIds(ids);
        delete registro.sonecas[id];
      }
    }
  }

  let id: string | null = null;
  for (let tentativa = 0; tentativa < 2 && id === null; tentativa++) {
    try {
      id = await Notifications.scheduleNotificationAsync({
        content: {
          title: `Soneca · ${alarme.rotulo}`,
          body: 'Hora de acordar e resolver seus desafios',
          // A soneca é o MESMO despertador, minutos depois: se ela tocasse o
          // som padrão enquanto o alarme toca 'bipe', o usuário ouviria um som
          // diferente do que escolheu justamente na hora em que está com sono.
          sound: somDoConteudo(alarme.audio),
          priority: Notifications.AndroidNotificationPriority.MAX,
          sticky: true,
          autoDismiss: false,
          categoryIdentifier: CATEGORIA_ALARME,
          data: { alarmeId: alarme.id, tipo: TIPO_SONECA },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: quando,
          channelId: canalDoAudio(alarme.audio),
          delivery: entrega,
        },
      });
    } catch {
      id = null;
    }
  }

  if (!id) {
    await gravarRegistro(registro);
    return false;
  }

  if (anteriores.length > 0) {
    // "Sonecar de novo" dispensa o toque anterior: duas sonecas vivas do mesmo
    // alarme tocariam em sequência e a segunda viraria alarme fantasma.
    await cancelarIds(anteriores);
  }
  registro.sonecas[alarme.id] = [id];
  await gravarRegistro(registro);
  return true;
}

/**
 * Cancela as sonecas pendentes de um alarme (usado ao desligar o alarme).
 * Devolve quantas foram canceladas.
 */
export async function cancelarSonecasDoAlarme(alarmeId: string): Promise<number> {
  if (Platform.OS === 'web') {
    return 0;
  }
  const registro = await lerRegistro();
  const ids = registro.sonecas[alarmeId];
  if (!ids || ids.length === 0) {
    return 0;
  }
  await cancelarIds(ids);
  delete registro.sonecas[alarmeId];
  await gravarRegistro(registro);
  return ids.length;
}

/** Remove da central a notificação já entregue (sticky sobrevive ao desafio concluído). */
export async function limparNotificacaoDoAlarme(alarmeId: string): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }
  try {
    const entregues = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      entregues
        .filter((n) => n.request.content.data?.alarmeId === alarmeId)
        .map((n) => Notifications.dismissNotificationAsync(n.request.identifier).catch(() => {})),
    );
  } catch {
    // Sem permissão de leitura das entregues: nada a limpar.
  }
}

/** Cancela tudo que este app agendou (usado no logout). */
export async function cancelarTodaAgendaLocal(): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }
  // Os dois caminhos, sempre: o registro pode ter sobrado de um build anterior
  // (o usuário atualizou o app), e um alarme órfão no `AlarmManager`/`AlarmKit`
  // tocaria sem nada na lista para desligá-lo.
  await cancelarTudoNoNativo();
  const registro = await lerRegistro();
  await cancelarIds([
    ...Object.values(registro.alarmes).flat(),
    ...Object.values(registro.sonecas).flat(),
  ]);
  await gravarRegistro(registroVazio());
}
