package expo.modules.somdosistema

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * Monta a notificação do despertador: tela cheia, categoria de ALARME e som do
 * canal.
 *
 * **Por que não dá para fazer isto pelo `expo-notifications`:** o builder
 * daquela lib não tem um único `setFullScreenIntent` (0 ocorrências no pacote).
 * Sem ele a notificação é heads-up de gaveta: aparece e some, e quem não pegou o
 * celular nos primeiros segundos não é acordado. `category = CATEGORY_ALARM` é o
 * que `ZenModeFiltering.isAlarm` lê para deixar o alarme passar no modo "só
 * alarmes" — a categoria de app (`desperta.alarme`) não vale para isso.
 */
object NotificacaoDeAlarme {
  /** Id fixo: uma notificação de despertador por vez, atualizada no lugar. */
  const val ID = 0x0DE5

  const val ACAO_PARAR = "expo.modules.somdosistema.PARAR"

  /** Canal silencioso usado quando o som vem do player do serviço. */
  const val CANAL_SILENCIOSO = "desperta-alarme-v3-servico"

  /**
   * O aparelho permite abrir em tela cheia?
   *
   * Android 14+ só concede `USE_FULL_SCREEN_INTENT` automaticamente a apps de
   * chamada e despertador; fora disso o usuário precisa liberar em Configurações
   * e a notificação vira heads-up comum **sem erro**. Perguntar antes é a
   * diferença entre degradar com honestidade e prometer tela cheia que não vem.
   */
  fun podeTelaCheia(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      return true
    }
    val gerenciador = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      ?: return false
    return gerenciador.canUseFullScreenIntent()
  }

  /** Intent que abre o app no desafio do alarme (reaproveita o launch intent). */
  private fun intentDeAbertura(context: Context, alarmeId: String): PendingIntent {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?: Intent(Intent.ACTION_MAIN).setPackage(context.packageName)
    intent.putExtra("alarmeId", alarmeId)
    // FLAG_ACTIVITY_NEW_TASK + SINGLE_TOP: com o app morto a tarefa não existe,
    // e sem NEW_TASK o PendingIntent não abre nada.
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(
      context,
      alarmeId.hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  /** PendingIntent do botão "Desligar": para o som sem abrir o app. */
  private fun intentDeParar(context: Context, alarmeId: String): PendingIntent {
    val intent = Intent(context, AlarmeReceiver::class.java).apply {
      action = ACAO_PARAR
      putExtra("alarmeId", alarmeId)
    }
    return PendingIntent.getBroadcast(
      context,
      alarmeId.hashCode() + 1,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  /**
   * Notificação completa.
   *
   * `canalSilencioso = true` quando quem toca é o player do serviço em primeiro
   * plano: o canal não tem som e o áudio vem do loop, que não morre com o
   * processo. Pedir som no canal E no player daria dois toques sobrepostos, um
   * deles impossível de parar.
   */
  fun construir(
    context: Context,
    alarme: AlarmeAgendado,
    canalSilencioso: Boolean,
    tocando: Boolean
  ): Notification {
    val abre = intentDeAbertura(context, alarme.alarmeId)
    val canal = if (canalSilencioso) CANAL_SILENCIOSO else alarme.canalId
    val builder = NotificationCompat.Builder(context, canal)
      .setSmallIcon(iconeDoApp(context))
      .setContentTitle(alarme.titulo)
      .setContentText(alarme.corpo)
      // A CATEGORIA que o ZenModeFiltering lê. É esta linha (junto de
      // `USAGE_ALARM` no canal) que faz o alarme furar o modo "só alarmes".
      .setCategory(Notification.CATEGORY_ALARM)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(abre)
      .setOngoing(true)
      .setAutoCancel(false)
      .setOnlyAlertOnce(tocando)
      .setShowWhen(false)

    if (canalSilencioso) {
      builder.setSilent(true)
    } else {
      somDoAlarme(context, alarme)?.let(builder::setSound)
      builder.setDefaults(NotificationCompat.DEFAULT_VIBRATE)
    }

    if (tocando) {
      builder.addAction(0, "Desligar", intentDeParar(context, alarme.alarmeId))
    }

    // TELA CHEIA. `true` = "se o aparelho estiver bloqueado, mostre na hora".
    // Com o aparelho desbloqueado o sistema mostra o heads-up; é o
    // comportamento certo (o usuário está mexendo no celular, não dormindo).
    if (podeTelaCheia(context)) {
      builder.setFullScreenIntent(abre, true)
    }

    return builder.build()
  }

  /** URI a usar para o som do alarme conforme o tipo escolhido. */
  fun somDoAlarme(context: Context, alarme: AlarmeAgendado): Uri? = when (alarme.somTipo) {
    "sistema" -> Uri.parse(Canais.uriDoAlarmePadrao())
    "embutido" -> alarme.somValor?.let { uriDeResource(context, it) }
    "arquivo" -> alarme.somValor?.let(Uri::parse)
    else -> Uri.parse(Canais.uriDoAlarmePadrao())
  }

  /**
   * `nome.wav` → `android.resource://<pkg>/raw/nome`.
   *
   * O `getIdentifier` devolve 0 quando o arquivo não foi publicado em `res/raw`
   * — e um `android.resource://.../raw/0` tocaria silêncio sem erro. Devolver
   * `null` deixa o chamador cair no som de alarme do aparelho, que é degradação
   * audível, não silêncio.
   */
  fun uriDeResource(context: Context, nome: String): Uri? {
    val base = nome.substringBeforeLast('.').ifBlank { nome }
    val id = context.resources.getIdentifier(base, "raw", context.packageName)
    if (id == 0) return null
    return Uri.Builder()
      .scheme("android.resource")
      .authority(context.packageName)
      .appendPath("raw")
      .appendPath(base)
      .build()
  }

  /** Ícone pequeno: o do app; sem ele a notificação nem aparece (crash em alguns OEMs). */
  private fun iconeDoApp(context: Context): Int {
    val id = context.applicationInfo.icon
    return if (id != 0) id else android.R.drawable.ic_lock_idle_alarm
  }

  /** Cria o canal silencioso (usado junto do player), se ele ainda não existir. */
  fun garantirCanalSilencioso(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val gerenciador = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      ?: return
    if (gerenciador.getNotificationChannel(CANAL_SILENCIOSO) != null) return
    val canal = NotificationChannel(
      CANAL_SILENCIOSO,
      "Despertador (som no app)",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "Despertadores cujo som é tocado pelo serviço do app"
      setSound(null, Canais.atributosDeAlarme())
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 400, 250, 400)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    gerenciador.createNotificationChannel(canal)
  }
}
