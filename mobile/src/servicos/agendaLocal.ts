import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { Alarme, DiaSemana } from '../tipos';

const CANAL_ID = 'desperta-alarmes';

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

export interface ResultadoAgenda {
  agendados: number;
  falhas: number;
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

function proximaDataUnica(horario: string): Date {
  const [hStr, mStr] = horario.split(':');
  const agora = new Date();
  const alvo = new Date(agora);
  alvo.setHours(Number(hStr), Number(mStr), 0, 0);
  if (alvo <= agora) {
    alvo.setDate(alvo.getDate() + 1);
  }
  return alvo;
}

/**
 * Reagenda todas as notificações locais a partir dos alarmes vindos da API.
 *
 * Regras que evitam os defeitos conhecidos:
 * - NÃO faz `cancelAll` antes de agendar: se a chamada falhasse no meio do laço,
 *   os alarmes restantes ficariam sem agenda e nada seria re-tentado. Agenda
 *   primeiro e remove as antigas só depois.
 * - Falha por alarme é re-tentada uma vez e contada no retorno, em vez de
 *   engolida.
 */
export async function sincronizarAgendaLocal(alarmes: Alarme[]): Promise<ResultadoAgenda> {
  if (Platform.OS === 'web') {
    return { agendados: 0, falhas: 0 };
  }

  const ativos = alarmes.filter((a) => a.ativo && !a.excluido);
  const permitido = await prepararPermissoesECanal();
  if (!permitido) {
    return { agendados: 0, falhas: ativos.length };
  }

  const anteriores = await Notifications.getAllScheduledNotificationsAsync();
  const idsAnteriores = anteriores
    .filter((n) => typeof n.content.data?.alarmeId === 'string')
    .map((n) => n.identifier);

  let agendados = 0;
  let falhas = 0;
  const novosIds = new Set<string>();

  for (const alarme of ativos) {
    const [hStr, mStr] = alarme.horario.split(':');
    const hour = Number(hStr);
    const minute = Number(mStr);
    const corpo =
      alarme.desafios.length > 0
        ? 'Toque para resolver os desafios e desligar'
        : 'Toque para desligar o despertador';

    const content: Notifications.NotificationContentInput = {
      title: `${alarme.horario} · ${alarme.rotulo}`,
      body: corpo,
      sound: 'default',
      priority: Notifications.AndroidNotificationPriority.MAX,
      sticky: true,
      autoDismiss: false,
      data: { alarmeId: alarme.id },
    };

    const gatilhos: Notifications.NotificationTriggerInput[] = [];
    if (alarme.dias_semana.length === 0) {
      gatilhos.push({
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: proximaDataUnica(alarme.horario),
        channelId: CANAL_ID,
        delivery: 'alarmClock',
      });
    } else {
      for (const dia of alarme.dias_semana) {
        gatilhos.push({
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday: WEEKDAY_MAP[dia],
          hour,
          minute,
          channelId: CANAL_ID,
          delivery: 'alarmClock',
        });
      }
    }

    for (const gatilho of gatilhos) {
      let id: string | null = null;
      for (let tentativa = 0; tentativa < 2 && id === null; tentativa++) {
        try {
          id = await Notifications.scheduleNotificationAsync({ content, trigger: gatilho });
        } catch {
          id = null;
        }
      }
      if (id) {
        agendados += 1;
        novosIds.add(id);
      } else {
        falhas += 1;
      }
    }
  }

  // Remove só o que ficou para trás, depois que o novo conjunto foi agendado.
  for (const id of idsAnteriores) {
    if (!novosIds.has(id)) {
      try {
        await Notifications.cancelScheduledNotificationAsync(id);
      } catch {
        // Notificação já disparada/removida pelo sistema: nada a fazer.
      }
    }
  }

  return { agendados, falhas };
}

/**
 * Agenda um novo toque após N minutos de soneca.
 *
 * Usa gatilho de DATA (não TIME_INTERVAL) porque só o gatilho de data aceita
 * `delivery: 'alarmClock'` no Android — uma soneca agendada como notificação
 * comum pode ser adiada minutos/horas pelo Doze.
 */
export async function agendarSonecaLocal(alarme: Alarme, minutos: number): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  const permitido = await prepararPermissoesECanal();
  if (!permitido) {
    return false;
  }

  const quando = new Date(Date.now() + Math.max(1, minutos) * 60_000);

  try {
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
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove da central de notificações o aviso que continua fixo na tela depois de
 * o usuário resolver o desafio (sticky + autoDismiss:false). Sem isso o alarme
 * segue aparecendo como ativo mesmo já desligado.
 */
export async function limparNotificacaoApresentada(alarmeId: string): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }
  try {
    const apresentadas = await Notifications.getPresentedNotificationsAsync();
    const alvos = apresentadas.filter((n) => n.request.content.data?.alarmeId === alarmeId);
    await Promise.all(
      alvos.map((n) => Notifications.dismissNotificationAsync(n.request.identifier)),
    );
  } catch {
    // Plataforma sem suporte a listar apresentadas: nada a limpar.
  }
}
