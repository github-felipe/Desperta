package expo.modules.somdosistema

import android.app.AlarmManager
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log

/**
 * Quem ACORDA o aparelho e monta o disparo. Roda com o processo frio.
 *
 * Três coisas acontecem aqui, nesta ordem, e a ordem importa:
 *
 *  1. a notificação é postada **antes** de qualquer áudio — é ela que carrega
 *     `setFullScreenIntent` e `CATEGORY_ALARM`, e é o que aparece mesmo se o
 *     áudio falhar;
 *  2. o serviço de som sobe (`mediaPlayback`) — o loop que sobrevive ao app
 *     morto;
 *  3. o alarme se RE-ARMA para a próxima ocorrência. Sem isto, um alarme de
 *     segunda-feira toca na primeira segunda e morre: o app não abre para
 *     reagendar, e o usuário perde o despertador da semana inteira.
 */
class AlarmeReceiver : BroadcastReceiver() {

  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      NotificacaoDeAlarme.ACAO_PARAR -> {
        val id = intent.getStringExtra(SomDoAlarmeService.EXTRA_ALARME_ID)
        SomDoAlarmeService.pararTudo(context, id)
        return
      }
      Intent.ACTION_BOOT_COMPLETED,
      "android.intent.action.QUICKBOOT_POWERON",
      Intent.ACTION_MY_PACKAGE_REPLACED -> {
        // Depois de reiniciar, o `AlarmManager` esquece tudo. O registro em
        // disco é a única memória que sobrou — re-armar a partir dele é o que
        // faz o despertador de amanhã existir num aparelho que reiniciou de
        // madrugada por atualização.
        reagendarTudo(context)
        return
      }
    }

    val alarmeId = intent.getStringExtra(SomDoAlarmeService.EXTRA_ALARME_ID) ?: return
    val registro = RegistroDeAlarmes(context)
    val alarme = registro.ler(alarmeId) ?: run {
      Log.w(TAG, "disparo sem especificação para $alarmeId — ignorado")
      return
    }

    // 1) Notificação (tela cheia + categoria de alarme).
    postarNotification(context, alarme)

    // 2) Som em loop, com o app morto.
    SomDoAlarmeService.iniciar(context, alarmeId)

    // 3) Re-armar a PRÓXIMA ocorrência (e gravar a nova especificação).
    if (alarme.repetir) {
      val proximo = proximaOcorrencia(alarme, System.currentTimeMillis() + 60_000L)
      val atualizado = alarme.copy(quandoMs = proximo)
      registro.gravar(atualizado)
      agendar(context, atualizado)
    } else {
      // Ocorrência única já disparou: o registro sai de cena. O JS recria o
      // alarme quando o usuário desligar (`reagendarAlarmeUnico`).
      registro.remover(alarmeId)
    }
  }

  private fun postarNotification(context: Context, alarme: AlarmeAgendado) {
    val gerenciador = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      // O canal pode não existir se o app nunca abriu nesta instalação (restore
      // de backup, canal apagado pelo usuário). Criar aqui é barato e idempotente.
      if (gerenciador.getNotificationChannel(alarme.canalId) == null) {
        Canais.criar(context, alarme.canalId, "Despertador", null)
      }
      NotificacaoDeAlarme.garantirCanalSilencioso(context)
    }
    val notificacao = NotificacaoDeAlarme.construir(
      context,
      alarme,
      canalSilencioso = true,
      tocando = true
    )
    gerenciador.notify(NotificacaoDeAlarme.ID, notificacao)
  }

  private fun reagendarTudo(context: Context) {
    val registro = RegistroDeAlarmes(context)
    for (alarme in registro.todos()) {
      val proximo = proximaOcorrencia(alarme)
      val atualizado = alarme.copy(quandoMs = proximo)
      registro.gravar(atualizado)
      agendar(context, atualizado)
    }
  }

  companion object {
    private const val TAG = "SomDoSistema"

    /**
     * Agenda com `setAlarmClock()`.
     *
     * `setAlarmClock` é o único tipo que (a) acorda o aparelho do Doze, (b)
     * NÃO exige `SCHEDULE_EXACT_ALARM` no Android 13+ (é isento), e (c) aparece
     * no ícone de despertador da barra de status — o usuário vê que o alarme
     * existe, e o sistema trata aquilo como alarme de relógio. `setExactAndAllowWhileIdle`
     * seria a segunda opção; `setRepeating` é inexato por definição e atrasaria
     * minutos, que é a única coisa que um despertador não pode fazer.
     */
    fun agendar(context: Context, alarme: AlarmeAgendado) {
      val gerenciador = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
      val pendente = pendingIntent(context, alarme.alarmeId)
      val intencao = android.app.PendingIntent.getBroadcast(
        context,
        alarme.alarmeId.hashCode(),
        Intent(context, AlarmeReceiver::class.java).apply {
          action = SomDoAlarmeService.ACAO_TOCAR
          putExtra(SomDoAlarmeService.EXTRA_ALARME_ID, alarme.alarmeId)
        },
        android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
      )
      val info = AlarmManager.AlarmClockInfo(alarme.quandoMs, pendente)
      try {
        gerenciador.setAlarmClock(info, intencao)
      } catch (e: SecurityException) {
        // Alguns OEMs exigem a permissão de alarme exato mesmo para
        // `setAlarmClock`. Degradar aqui é melhor que não agendar nada.
        Log.w(TAG, "setAlarmClock recusado; caindo para setExactAndAllowWhileIdle", e)
        try {
          gerenciador.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, alarme.quandoMs, intencao)
        } catch (e2: SecurityException) {
          gerenciador.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, alarme.quandoMs, intencao)
        }
      }
    }

    /** Cancela o alarme do `AlarmManager` (o registro em disco é do módulo). */
    fun cancelar(context: Context, alarmeId: String) {
      val gerenciador = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
      val intencao = android.app.PendingIntent.getBroadcast(
        context,
        alarmeId.hashCode(),
        Intent(context, AlarmeReceiver::class.java).apply {
          action = SomDoAlarmeService.ACAO_TOCAR
          putExtra(SomDoAlarmeService.EXTRA_ALARME_ID, alarmeId)
        },
        android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
      )
      gerenciador.cancel(intencao)
      intencao.cancel()
    }

    /** PendingIntent que o sistema usa no "próximo alarme" da tela de relógio. */
    private fun pendingIntent(context: Context, alarmeId: String): android.app.PendingIntent {
      val abre = context.packageManager.getLaunchIntentForPackage(context.packageName)
        ?: Intent(Intent.ACTION_MAIN).setPackage(context.packageName)
      abre.putExtra("alarmeId", alarmeId)
      abre.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      return android.app.PendingIntent.getActivity(
        context,
        alarmeId.hashCode() + 7,
        abre,
        android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
      )
    }
  }
}
