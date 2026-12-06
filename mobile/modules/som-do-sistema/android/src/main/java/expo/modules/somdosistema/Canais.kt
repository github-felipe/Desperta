package expo.modules.somdosistema

import android.app.NotificationChannel
import android.app.NotificationManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.annotation.RequiresApi

/**
 * Canais de notificação do despertador — criados AQUI, não pelo JS.
 *
 * **Por que o canal não pode nascer no `expo-notifications`:** o resolvedor de
 * som daquela lib (`SoundResolver.resolve`) só sabe transformar nome de arquivo
 * em `android.resource://<pkg>/raw/<nome>`. Qualquer outra string cai em
 * `Settings.System.DEFAULT_NOTIFICATION_URI` **sem erro** — ou seja, pedir
 * "som do alarme do sistema" por lá era impossível, não era configuração.
 *
 * **Por que `USAGE_ALARM`:** `importance` decide se a notificação interrompe;
 * `AudioAttributes.usage` decide em qual VOLUME ela toca. Canal sem
 * `audioAttributes` toca no volume de notificação — que o usuário deixa quase
 * no zero porque é o de mensagem. "Apitou e eu não ouvi" é o mesmo defeito que
 * "não apitou", com diagnóstico pior.
 *
 * **A armadilha do `bypassDnd`:** um app comum que pede `bypassDnd` é
 * sobrescrito pelo sistema (AOSP `PreferencesHelper.createNotificationChannel`:
 * `if (fromTargetApp && !hasDndAccess) channel.setBypassDnd(r.priority == PRIORITY_MAX)`).
 * Quem fura o modo "só alarmes" é `USAGE_ALARM` sendo lido por
 * `ZenModeFiltering.isAlarm`, não a flag do app. Este módulo NÃO promete furo de
 * DND por `bypassDnd`; promete por `usage = ALARM` + `category = CATEGORY_ALARM`.
 */
object Canais {
  /**
   * ID do canal do som de alarme do aparelho.
   *
   * O sufixo versionado não é estética: **depois de criado, o Android só deixa
   * mudar `name` e `description` de um canal**. Chamar `createNotificationChannel`
   * de novo no mesmo id é no-op para som/importância/áudio, e a correção não
   * chega a quem já tem o app instalado — o relato de bug volta justamente do
   * usuário atualizado. Mudou som/usage ⇒ id novo.
   */
  const val ID_SISTEMA = "desperta-alarme-sistema-v3"

  /** Canal de alarme cujo som é um arquivo do bundle (`res/raw`). */
  fun idEmbutido(nomeArquivo: String) = "desperta-alarme-v3-$nomeArquivo"

  /** Usado quando o caller não diz o canal: nunca fica sem som de alarme. */
  const val ID_PADRAO = ID_SISTEMA

  /**
   * A URI SIMBÓLICA do som de alarme do aparelho.
   *
   * `content://settings/system/alarm_alert` é um ponteiro: o SO resolve para o
   * toque que o usuário escolheu **na hora de tocar**. Guardar a URI "actual"
   * (`getActualDefaultRingtoneUri`) congelaria o som de hoje para sempre — se o
   * usuário trocar o alarme do celular amanhã, o despertador dele continuaria
   * tocando o som velho, e ele não teria como consertar.
   *
   * `RingtoneManager.getDefaultUri(TYPE_ALARM)` devolve exatamente essa
   * simbólica. É a única forma segura de pôr "som do sistema" num canal: URIs
   * de arquivo do usuário passam por `NotificationRecord.visitGrantableUri` e,
   * falhando o grant, o sistema TROCA o som do canal pelo de notificação.
   */
  @RequiresApi(Build.VERSION_CODES.LOLLIPOP)
  fun uriDoAlarmePadrao(): String = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM).toString()

  /**
   * O aparelho tem um som de alarme definido?
   *
   * `getActualDefaultRingtoneUri` pode devolver `null` quando o usuário nunca
   * escolheu (roms enxutas, perfil de trabalho). Nesse caso o canal ainda é
   * criado com a simbólica — o SO cai no fallback dele —, mas a UI precisa saber
   * para não prometer um som que o aparelho não tem.
   */
  @RequiresApi(Build.VERSION_CODES.LOLLIPOP)
  fun temAlarmePadrao(context: android.content.Context): Boolean =
    try {
      RingtoneManager.getActualDefaultRingtoneUri(context, RingtoneManager.TYPE_ALARM) != null
    } catch (_: Exception) {
      false
    }

  /** `AudioAttributes` de alarme: volume de despertador, conteúdo de sinalização. */
  fun atributosDeAlarme(): AudioAttributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_ALARM)
    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
    .build()

  /**
   * Cria (ou atualiza nome/descrição de) um canal de ALARME com som.
   *
   * `som` aceita a simbólica do sistema (`content://settings/system/alarm_alert`)
   * ou um `android.resource://` de `res/raw`. URI de arquivo do usuário NÃO deve
   * vir para cá: é perecível (cache limpo, arquivo movido) e canal com som morto
   * toca em silêncio e não tem conserto.
   *
   * Devolve `false` quando não há `NotificationManager` (dispositivo sem o
   * serviço) para o JS poder degradar em vez de achar que criou.
   */
  fun criar(context: android.content.Context, id: String, nome: String, som: String?): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      // Antes do O não existe canal; o som vai no builder da notificação.
      return false
    }
    val gerenciador = context.getSystemService(android.content.Context.NOTIFICATION_SERVICE)
      as? NotificationManager ?: return false

    // `som` pode chegar como URI (`content://`, `android.resource://`) ou como
    // nome de arquivo (`bipe.wav`). Resolver o nome aqui é o que permite o JS
    // mandar o mesmo valor que ele já usa para o `res/raw`, sem precisar saber
    // o packageName.
    val uriDoSom: Uri = when {
      som == null -> RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
      som.contains("://") -> Uri.parse(som)
      else -> NotificacaoDeAlarme.uriDeResource(context, som)
        ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
    }

    val canal = NotificationChannel(id, nome, NotificationManager.IMPORTANCE_HIGH).apply {
      description = "Despertadores do Desperta"
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 400, 250, 400)
      lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
      // A linha que faz o despertador ser um despertador: som no volume de
      // alarme, e `usage = ALARM` é o que `ZenModeFiltering.isAlarm` lê para
      // deixar passar no modo "só alarmes".
      setSound(uriDoSom, atributosDeAlarme())
      // NÃO se chama `setBypassDnd(true)`: um app sem acesso a DND é
      // sobrescrito pelo sistema, então a chamada seria teatro — e pior, faria
      // alguém acreditar que o critério "fura DND" está cumprido por ela.
    }

    gerenciador.createNotificationChannel(canal)
    return true
  }

  /** Canais que este app criou (para limpar ids antigos depois da migração). */
  fun meus(context: android.content.Context): List<String> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return emptyList()
    val gerenciador = context.getSystemService(android.content.Context.NOTIFICATION_SERVICE)
      as? NotificationManager ?: return emptyList()
    return gerenciador.notificationChannels.map { it.id }.filter { it.startsWith("desperta-alarme") }
  }

  /**
   * Remove canais de versões anteriores (`desperta-alarmes-v2-*`,
   * `desperta-alarme-*` sem `v3`).
   *
   * Só pode rodar DEPOIS de os triggers apontarem para o canal novo — apagar
   * primeiro deixa notificações órfãs apontando para um canal inexistente. A
   * ordem é do JS (`migrarCanais`), não daqui.
   */
  fun removerAntigos(context: android.content.Context, manter: Set<String>): List<String> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return emptyList()
    val gerenciador = context.getSystemService(android.content.Context.NOTIFICATION_SERVICE)
      as? NotificationManager ?: return emptyList()
    val removidos = mutableListOf<String>()
    for (id in meus(context)) {
      if (id in manter) continue
      if (!id.startsWith("desperta-alarme")) continue
      // `-v3-` e o `-v3` do canal do sistema são os atuais.
      if (id.contains("-v3")) continue
      gerenciador.deleteNotificationChannel(id)
      removidos.add(id)
    }
    return removidos
  }
}
