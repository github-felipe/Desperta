import { Platform } from 'react-native';

/**
 * A fronteira entre o JS e o módulo nativo `SomDoSistema`.
 *
 * **Por que este arquivo existe em vez de importar o módulo direto:** o módulo é
 * local e pode NÃO estar no binário (Expo Go, APK gerado antes deste card, web).
 * Um `import` estático de `modules/som-do-sistema` num harness de lógica pura
 * quebra o `require` (o pacote `expo` entra na cadeia e não resolve fora do
 * bundler), e um `requireNativeModule` **lança** — derrubando com ele todo o
 * agendamento de alarmes. Aqui o carregamento é preguiçoso e o pior caso é
 * "sem módulo", que degrada para o caminho antigo em vez de falhar.
 */

/** Quem agenda e toca os alarmes nesta instalação. */
export type DonoDoAgendamento = 'nativo' | 'notificacao';

interface ModuloNativo {
  plataforma(): 'android' | 'ios';
  versaoMaiorDoSO(): number;
  uriDoAlarmePadrao(): Promise<string>;
  temAlarmePadrao(): Promise<boolean>;
  criarCanalDeAlarme(id: string, nome: string, som: string | null): Promise<boolean>;
  canalDoSistema(): string;
  canalDoArquivo(arquivo: string): string;
  removerCanaisAntigos(manter: string[]): Promise<string[]>;
  podeAbrirEmTelaCheia(): boolean;
  abrirAjusteDeTelaCheia(): Promise<boolean>;
  agendar(pedido: PedidoNativo): Promise<number>;
  cancelar(alarmeId: string): Promise<boolean>;
  cancelarTudo(): Promise<boolean>;
  reagendarTudo(): Promise<number>;
  proximoDisparo(alarmeId: string): Promise<number | null>;
  alarmeTocandoAgora(): Promise<string | null>;
  pararSom(): Promise<boolean>;
  volumeDeAlarme(): number;
  podeAgendarExato(): boolean;
  proximaOcorrenciaDe(horario: string, dias: string[]): number;
  fusoLocal(): string;
  alarmeKitDisponivel(): boolean;
  pedirAutorizacaoDeAlarme(): Promise<string>;
  estadoDaAutorizacao(): Promise<string>;
  agendarAlarme(pedido: PedidoNativo): Promise<boolean>;
  cancelarAlarme(alarmeId: string): Promise<boolean>;
  alarmesAgendados(): Promise<string[]>;
  maxDuracaoDoToque: number;
  furaModoSilenciosoSemAlarmKit: boolean;
}

interface PedidoNativo {
  alarmeId: string;
  horario: string;
  dias: string[];
  canalId: string;
  somTipo: 'sistema' | 'embutido' | 'arquivo';
  somValor?: string | null;
  titulo: string;
  corpo: string;
  criarCanal?: boolean;
  nomeCanal?: string | null;
}

let carregado = false;
let modulo: ModuloNativo | null = null;

/**
 * Carrega o módulo uma vez. `try/catch` largo de propósito: fora do bundler do
 * Expo (`require('expo')` não resolve em Node puro) a exceção é esperada e não
 * significa defeito.
 */
function carregar(): ModuloNativo | null {
  if (carregado) {
    return modulo;
  }
  carregado = true;
  if (Platform.OS === 'web') {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pacote = require('../../modules/som-do-sistema');
    const candidato = pacote?.default ?? null;
    modulo = candidato && reconhecivel(candidato as ModuloNativo, Platform.OS)
      ? (candidato as ModuloNativo)
      : null;
  } catch {
    modulo = null;
  }
  return modulo;
}

/**
 * O módulo é reconhecível NESTA plataforma?
 *
 * A checagem tem de ser por plataforma, e não por um nome só. Os dois alvos
 * expõem assinaturas diferentes de propósito — não compartilham mecanismo
 * (`AlarmManager`/Kotlin × `AlarmKit`/Swift) —, então não existe uma função
 * "genérica" que ambos tenham:
 *
 * - Android (Kotlin): `agendar`, e é ele que devolve o instante do disparo.
 * - iOS (Swift): `agendarAlarme`, `alarmeKitDisponivel`, `estadoDaAutorizacao`.
 *
 * Procurar `agendar` em TODA plataforma custava caro e mentia calado: em iOS o
 * módulo era descartado como se não existisse, `donoDoAgendamento()` respondia
 * `'notificacao'` e o AlarmKit nunca era chamado — com o framework compilado,
 * linkado e autorizado. O sintoma era o de sempre (alarme de 30 s que não fura
 * o silencioso), e a causa nenhuma sonda via, porque o gate olhava o Swift e o
 * wrapper ao mesmo tempo sem olhar a COSTURA entre os dois.
 */
function reconhecivel(m: ModuloNativo, plataforma: string): boolean {
  if (plataforma === 'ios') {
    return typeof m.alarmeKitDisponivel === 'function' && typeof m.agendarAlarme === 'function';
  }
  return typeof m.agendar === 'function';
}

/** O módulo existe neste binário E nesta plataforma? */
export function moduloDisponivel(): boolean {
  return carregar() !== null;
}

/**
 * Quem é o DONO do agendamento — regra dura, um dono por plataforma.
 *
 * - **Android** com o módulo: `nativo`. O `AlarmManager` + serviço em primeiro
 *   plano é o único caminho que abre em tela cheia e toca com o processo morto.
 *   Se o JS também agendasse uma notificação para o mesmo alarme, o usuário
 *   ouviria dois toques sobrepostos (um deles impossível de parar).
 * - **iOS 26+** com `AlarmKit` compilado E disponível: `nativo`. AlarmKit é
 *   alarme de verdade; a notificação local seria um segundo toque.
 * - **iOS ≤ 25** (ou SDK sem AlarmKit) e **Android sem o módulo**: `notificacao`,
 *   o caminho antigo — com as limitações documentadas (≤ 30 s no iOS, sem tela
 *   cheia nem loop com o app morto no Android).
 */
export function donoDoAgendamento(): DonoDoAgendamento {
  const m = carregar();
  if (!m) {
    return 'notificacao';
  }
  if (Platform.OS === 'android') {
    return 'nativo';
  }
  if (Platform.OS === 'ios') {
    try {
      return m.alarmeKitDisponivel() ? 'nativo' : 'notificacao';
    } catch {
      return 'notificacao';
    }
  }
  return 'notificacao';
}

/**
 * Prepara os canais de ALARME no Android.
 *
 * Roda no módulo e não no `expo-notifications` porque ali o som do canal só
 * pode ser um arquivo de `res/raw`: `SoundResolver.resolve()` devolve
 * `DEFAULT_NOTIFICATION_URI` para qualquer outra string, **sem erro**. O canal
 * do "som de alarme do aparelho" precisa da URI simbólica
 * `content://settings/system/alarm_alert`, e o `setSound(uri, AudioAttributes(USAGE_ALARM, …))`
 * — nada disso existe no JS da lib.
 *
 * Devolve `true` quando criou; `false` manda o chamador usar o caminho antigo.
 */
export async function prepararCanais(
  canais: Array<{ id: string; nome: string; som: 'sistema' | string | null }>,
): Promise<boolean> {
  const m = carregar();
  if (!m || Platform.OS !== 'android') {
    return false;
  }
  try {
    for (const canal of canais) {
      let som: string | null = null;
      if (canal.som === 'sistema') {
        // A simbólica, resolvida pelo SO na hora de tocar. Guardar a "actual"
        // congelaria o som de hoje para sempre.
        som = await m.uriDoAlarmePadrao();
      } else if (typeof canal.som === 'string') {
        som = await uriDeArquivo(canal.som);
      }
      await m.criarCanalDeAlarme(canal.id, canal.nome, som);
    }
    // Canais antigos (`desperta-alarmes-v2-*`) só depois que os triggers novos
    // estão apontando para os `-v3-`. Ordem invertida deixa notificação órfã.
    await m.removerCanaisAntigos(canais.map((c) => c.id));
    return true;
  } catch {
    return false;
  }
}

/** `bipe.wav` → URI `android.resource://<pkg>/raw/bipe`, ou `null`. */
async function uriDeArquivo(arquivo: string): Promise<string | null> {
  const m = carregar();
  if (!m) {
    return null;
  }
  // O id do recurso só é resolvível nativamente; o módulo já sabe montar a URI
  // a partir do nome ao criar o canal, então aqui basta devolver o nome — quem
  // resolve é `Canais.criar` no Kotlin quando `som` é um nome simples.
  return arquivo;
}

/** Status honesto do que esta instalação consegue entregar. */
export interface CapacidadesDoDespertador {
  dono: DonoDoAgendamento;
  /** Android: `canUseFullScreenIntent()` — no 14+ pode ser `false` sem erro. */
  telaCheia: boolean;
  /** Android: volume do stream de alarme (0 = mudo; a UI avisa). */
  volumeDeAlarme: number;
  /** Android: `canScheduleExactAlarms()` (o `setAlarmClock` é isento, mas informa). */
  alarmeExato: boolean;
  /** iOS 26+: `AlarmKit` linkado e disponível neste aparelho. */
  alarmeKit: boolean;
  /** iOS: estado da autorização do `AlarmKit` (`indisponivel` fora do 26+). */
  autorizacao: string;
  /** iOS ≤ 25: o toque de notificação nunca passa disso. */
  tetoDoToque: number;
  /** iOS ≤ 25: sem `criticalAlert`, silencioso e Foco ganham. */
  furaSilencioso: boolean;
}

export async function capacidades(): Promise<CapacidadesDoDespertador> {
  const m = carregar();
  const dono = donoDoAgendamento();
  if (!m) {
    return {
      dono,
      telaCheia: false,
      volumeDeAlarme: 0,
      alarmeExato: false,
      alarmeKit: false,
      autorizacao: 'indisponivel',
      tetoDoToque: Platform.OS === 'ios' ? 30 : 0,
      furaSilencioso: false,
    };
  }
  const ios = Platform.OS === 'ios';
  let telaCheia = false;
  let volume = 0;
  let exato = false;
  try {
    telaCheia = ios ? false : m.podeAbrirEmTelaCheia();
    volume = ios ? 0 : m.volumeDeAlarme();
    exato = ios ? true : m.podeAgendarExato();
  } catch {
    // Módulo presente mas método ausente (build parcial): trata como ausente.
  }
  let autorizacao = 'indisponivel';
  let alarmeKit = false;
  if (ios) {
    try {
      alarmeKit = m.alarmeKitDisponivel();
      autorizacao = alarmeKit ? await m.estadoDaAutorizacao() : 'indisponivel';
    } catch {
      autorizacao = 'erro';
    }
  }
  return {
    dono,
    telaCheia,
    volumeDeAlarme: volume,
    alarmeExato: exato,
    alarmeKit,
    autorizacao,
    tetoDoToque: ios ? 30 : 0,
    furaSilencioso: alarmeKit,
  };
}

/** Pede a autorização do AlarmKit (iOS 26+). `indisponivel` fora dele. */
export async function pedirAutorizacao(): Promise<string> {
  const m = carregar();
  if (!m || Platform.OS !== 'ios') {
    return 'indisponivel';
  }
  try {
    return await m.pedirAutorizacaoDeAlarme();
  } catch {
    return 'erro';
  }
}

/**
 * Agenda um alarme no dono nativo.
 *
 * **Devolve `false` quando o nativo não assumiu** — e aí o chamador DEVE cair
 * para a notificação local. Nunca os dois: é a regra que impede o alarme de
 * tocar duas vezes (e a segunda vez ser impossível de parar, porque cada stack
 * tem o seu cancelamento).
 */
export async function agendarNoNativo(pedido: PedidoNativo): Promise<boolean> {
  const m = carregar();
  if (!m || donoDoAgendamento() !== 'nativo') {
    return false;
  }
  try {
    if (Platform.OS === 'ios') {
      return await m.agendarAlarme(pedido);
    }
    const quando = await m.agendar(pedido);
    return typeof quando === 'number' && Number.isFinite(quando);
  } catch {
    return false;
  }
}

export async function cancelarNoNativo(alarmeId: string): Promise<boolean> {
  const m = carregar();
  if (!m || donoDoAgendamento() !== 'nativo') {
    return false;
  }
  try {
    if (Platform.OS === 'ios') {
      return await m.cancelarAlarme(alarmeId);
    }
    return await m.cancelar(alarmeId);
  } catch {
    return false;
  }
}

export async function cancelarTudoNoNativo(): Promise<boolean> {
  const m = carregar();
  if (!m || donoDoAgendamento() !== 'nativo') {
    return false;
  }
  try {
    if (Platform.OS === 'ios') {
      // AlarmKit cancela por id; o módulo conhece os que agendou.
      return await m.cancelarTudo();
    }
    return await m.cancelarTudo();
  } catch {
    return false;
  }
}

/**
 * Para o som do serviço nativo.
 *
 * No iOS devolve `false` sempre: quem para o alarme lá é o botão do sistema
 * (o `stopButton` do `AlarmPresentation`), e um `pararSom` caseiro concorrente
 * com o do sistema daria dois caminhos para a mesma coisa.
 */
export async function pararSomNativo(): Promise<boolean> {
  const m = carregar();
  if (!m || Platform.OS !== 'android') {
    return false;
  }
  try {
    return await m.pararSom();
  } catch {
    return false;
  }
}

/** Qual alarme o serviço nativo está tocando agora (Android), ou `null`. */
export async function alarmeTocandoNoNativo(): Promise<string | null> {
  const m = carregar();
  if (!m || Platform.OS !== 'android') {
    return null;
  }
  try {
    return await m.alarmeTocandoAgora();
  } catch {
    return null;
  }
}

/**
 * Próxima ocorrência calculada pelo NATIVO (Kotlin/Swift), em epoch ms.
 *
 * Serve para comparar com o cálculo do JS: divergência entre os dois é alarme
 * que toca na hora errada, e o sintoma ("toca 1 h depois") não aponta sozinho
 * para fuso nem horário de verão.
 */
export function proximaOcorrenciaNativa(horario: string, dias: string[]): number | null {
  const m = carregar();
  if (!m || Platform.OS !== 'android') {
    return null;
  }
  try {
    return m.proximaOcorrenciaDe(horario, dias);
  } catch {
    return null;
  }
}

/** Test hook: esquece o módulo carregado (as sondas trocam o mock entre casos). */
export function _reiniciarParaSonda(): void {
  carregado = false;
  modulo = null;
}
