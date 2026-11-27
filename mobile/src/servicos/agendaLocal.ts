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

// Reagenda todas as notificações locais a partir dos alarmes ativos vindos da API.
export async function sincronizarAgendaLocal(alarmes: Alarme[]): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  const permitido = await prepararPermissoesECanal();
  if (!permitido) {
    return;
  }

  await Notifications.cancelAllScheduledNotificationsAsync();

  for (const alarme of alarmes) {
    if (!alarme.ativo || alarme.excluido) {
      continue;
    }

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

    if (alarme.dias_semana.length === 0) {
      await Notifications.scheduleNotificationAsync({
        content,
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: proximaDataUnica(alarme.horario),
          channelId: CANAL_ID,
          delivery: 'alarmClock',
        },
      });
      continue;
    }

    for (const dia of alarme.dias_semana) {
      await Notifications.scheduleNotificationAsync({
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
    }
  }
}

// Agenda um novo toque após N minutos de soneca.
export async function agendarSonecaLocal(alarme: Alarme, minutos: number): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }
  const permitido = await prepararPermissoesECanal();
  if (!permitido) {
    return;
  }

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
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: Math.max(60, minutos * 60),
      channelId: CANAL_ID,
    },
  });
}
