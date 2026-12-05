import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { Alarme, DiaSemana } from '../tipos';
import { proximoDisparo } from '../utils/formatar';

const CANAL_ID = 'desperta-alarmes';

/**
 * Chave do registro local de notificações agendadas.
 * `{ [alarmeId]: string[] }` — cada alarme guarda os ids dos próprios triggers.
 * É o que permite cancelar e reagendar SELEÇÃO em vez de `cancelAll`, que
 * apagava sonecas pendentes e alarmes ainda válidos.
 */
const CHAVE_AGENDADOS = 'desperta_notificacoes_agendadas';

/**
 * Teto de notificações pendentes.
 *
 * O iOS mantém no máximo 64 notificações locais agendadas e **descarta o
 * excedente em silêncio** — sem erro, sem log. O backend aceita 30 alarmes e um
 * alarme de 7 dias consome 7 triggers (30 × 7 = 210), então sem orçamento o
 * excedente simplesmente não toca. Ficamos abaixo do limite para deixar espaço
 * às sonecas, que também são notificações locais.
 */
const LIMITE_NOTIFICACOES = 56;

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

type RegistroAgendados = Record<string, string[]>;

async function lerRegistro(): Promise<RegistroAgendados> {
  try {
    const bruto = await AsyncStorage.getItem(CHAVE_AGENDADOS);
    if (!bruto) {
      return {};
    }
    const dados = JSON.parse(bruto) as unknown;
    return dados && typeof dados === 'object' ? (dados as RegistroAgendados) : {};
  } catch {
    return {};
  }
}

async function gravarRegistro(registro: RegistroAgendados): Promise<void> {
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

async function prepararPermissoesECanal(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CANAL_ID, {
      name: 'Despertadores',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      vibrationPattern: [0, 400, 250, 400],
      bypassDnd: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }

  const { status: atual } = await Notifications.getPermissionsAsync();
  if (atual === 'granted') {
    return true;
  }
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

/**
 * Confere se o Android permite alarme exato. Sem `SCHEDULE_EXACT_ALARM` /
 * `USE_EXACT_ALARM` o sistema cai para `bestEffort` e o toque atrasa sob Doze —
 * para um despertador isso é desvio de minutos. A permissão é declarada em
 * `app.json` (`android.permissions`); esta função só reporta o estado em tempo
 * de execução (o usuário pode revogá-la no Android 14+).
 */
export async function alarmeExatoPermitido(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }
  try {
    const { status } = await Notifications.getExactAlarmPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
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
    sound: 'default',
    priority: Notifications.AndroidNotificationPriority.MAX,
    sticky: true,
    autoDismiss: false,
    data: { alarmeId: alarme.id },
  };
}

/**
 * Reagenda todas as notificações locais a partir dos alarmes ativos vindos da API.
 *
 * Diferente da versão anterior, NÃO chama `cancelAllScheduledNotificationsAsync`:
 * cancela apenas os ids que este app agendou, então uma soneca pendente
 * sobrevive a um recarregamento da lista.
 */
export async function sincronizarAgendaLocal(alarmes: Alarme[]): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  const permitido = await prepararPermissoesECanal();
  if (!permitido) {
    return;
  }

  const registroAnterior = await lerRegistro();
  await cancelarIds(Object.values(registroAnterior).flat());

  const registro: RegistroAgendados = {};

  // Ordena por quem dispara primeiro: se o orçamento estourar, o critério de
  // corte é "o que toca mais longe", não a ordem arbitrária da lista da API.
  const ativos = alarmes
    .filter((a) => a.ativo && !a.excluido)
    .map((a) => ({ alarme: a, proximo: proximoDisparo(a) }))
    .filter((x): x is { alarme: Alarme; proximo: Date } => x.proximo !== null)
    .sort((a, b) => a.proximo.getTime() - b.proximo.getTime());

  let usados = 0;
  let cortados = 0;

  for (const { alarme } of ativos) {
    const [hStr, mStr] = alarme.horario.split(':');
    const hour = Number(hStr);
    const minute = Number(mStr);
    const content = conteudoDoAlarme(alarme);
    const ids: string[] = [];

    const dias = alarme.dias_semana;

    if (dias.length === 0) {
      if (usados >= LIMITE_NOTIFICACOES) {
        cortados++;
        continue;
      }
      const id = await Notifications.scheduleNotificationAsync({
        content,
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: proximaDataUnica(alarme.horario),
          channelId: CANAL_ID,
          delivery: 'alarmClock',
        },
      });
      ids.push(id);
      usados++;
    } else {
      for (const dia of dias) {
        if (usados >= LIMITE_NOTIFICACOES) {
          cortados++;
          break;
        }
        const id = await Notifications.scheduleNotificationAsync({
          content,
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
            weekday: WEEKDAY_MAP[dia],
            hour,
            minute,
            channelId: CANAL_ID,
            delivery: 'alarmClock',
          },
        });
        ids.push(id);
        usados++;
      }
    }

    if (ids.length > 0) {
      registro[alarme.id] = ids;
    }
  }

  if (cortados > 0) {
    // Sem aviso o usuário acha que o alarme está agendado e ele simplesmente
    // não toca. O teto é do sistema operacional, não uma escolha do app.
    console.warn(
      `[agendaLocal] ${cortados} notificação(ões) não agendada(s): teto de ${LIMITE_NOTIFICACOES} ` +
        'atingido (o iOS descarta o excedente em silêncio). Reduza a quantidade de alarmes ' +
        'ou de dias por alarme.',
    );
  }

  await gravarRegistro(registro);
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

  const registro = await lerRegistro();
  await cancelarIds(registro[alarme.id] ?? []);

  const id = await Notifications.scheduleNotificationAsync({
    content: conteudoDoAlarme(alarme),
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: proximaDataUnica(alarme.horario),
      channelId: CANAL_ID,
      delivery: 'alarmClock',
    },
  });

  registro[alarme.id] = [id];
  await gravarRegistro(registro);
}

/**
 * Agenda um novo toque após N minutos de soneca.
 *
 * Usa trigger `DATE` (instante absoluto) e não `TIME_INTERVAL` por dois
 * motivos: `TimeIntervalTriggerInput` **não aceita** `delivery`, então a soneca
 * ficava sem `alarmClock` e sujeita a Doze/batch no Android; e o `DATE` aceita
 * a mesma entrega de alarme exato dos despertadores.
 */
export async function agendarSonecaLocal(alarme: Alarme, minutos: number): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }
  const permitido = await prepararPermissoesECanal();
  if (!permitido) {
    return;
  }

  const quando = new Date(Date.now() + Math.max(1, minutos) * 60 * 1000);

  await Notifications.scheduleNotificationAsync({
    content: {
      title: `Soneca · ${alarme.rotulo}`,
      body: 'Hora de acordar e resolver seus desafios',
      sound: 'default',
      priority: Notifications.AndroidNotificationPriority.MAX,
      sticky: true,
      autoDismiss: false,
      data: { alarmeId: alarme.id },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: quando,
      channelId: CANAL_ID,
      delivery: 'alarmClock',
    },
  });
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
  const registro = await lerRegistro();
  await cancelarIds(Object.values(registro).flat());
  await gravarRegistro({});
}
