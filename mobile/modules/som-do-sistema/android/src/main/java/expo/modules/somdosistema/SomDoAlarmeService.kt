package expo.modules.somdosistema

import android.app.Notification
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.util.Log

/**
 * O som contínuo do despertador, com o app MORTO.
 *
 * **Por que um serviço em primeiro plano e não o player do `expo-audio`:** o
 * player em JS é do processo do React Native. Quando o sistema mata o app (o
 * caso normal de madrugada — o usuário não abriu nada desde ontem), não existe
 * JS para rodar `player.play()`, e o `alarmeSonoro.ts` documenta o próprio
 * limite. Notificação sozinha também não resolve: o som de uma notificação toca
 * uma vez e para, porque o `MediaPlayer` do SystemUI não é dono do fluxo.
 *
 * Um `Service` com `foregroundServiceType="mediaPlayback"` é o único mecanismo
 * que o Android oferece para "áudio tocando até o usuário desligar", com o app
 * morto, sem o sistema podar o processo.
 *
 * Duas armadilhas que este arquivo resolve:
 *
 * 1. **`ForegroundServiceStartNotAllowedException`** (Android 12+): subir
 *    serviço de primeiro plano a partir do background é proibido — EXCETO, entre
 *    outras, quando "the app invokes an exact alarm to complete an action that
 *    the user requests". É exatamente o nosso caso: o disparo vem de um
 *    `AlarmManager.setAlarmClock()`. Se o OEM endurecer, `startForegroundService`
 *    lança e o `catch` cai no player de notificação (degradação audível, não
 *    crash).
 * 2. **`startForeground` obrigatório em 5 s**: sem o `startForeground` imediato
 *    o sistema mata o serviço com ANR. Daí a notificação ser montada ANTES de
 *    qualquer trabalho de áudio.
 */
class SomDoAlarmeService : Service() {

  private var player: MediaPlayer? = null
  private var alarmeId: String? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACAO_PARAR -> {
        pararTudo(this, alarmeId ?: intent.getStringExtra(EXTRA_ALARME_ID))
        stopSelf()
        return START_NOT_STICKY
      }
    }

    val alarme = lerAlarme(intent) ?: run {
      // Sem especificação não há o que tocar; não deixa serviço zumbi.
      stopSelf()
      return START_NOT_STICKY
    }
    alarmeId = alarme.alarmeId
    RegistroDeAlarmes(this).marcarUltimoAberto(alarme.alarmeId)

    // 1) Foreground IMEDIATAMENTE (janela de 5 s), com notificação de tela
    //    cheia já pronta.
    val notificacao = NotificacaoDeAlarme.construir(
      this,
      alarme,
      canalSilencioso = true,
      tocando = true
    )
    comecarEmPrimeiroPlano(notificacao)

    // 2) Áudio.
    tocarEmLoop(alarme)

    // START_STICKY não serve aqui: se o sistema matar o serviço, retomar sem a
    // intenção original pode tocar o alarme errado (ou nenhum). Quem re-arma é
    // o receiver do AlarmManager, que tem a especificação em disco.
    return START_NOT_STICKY
  }

  private fun comecarEmPrimeiroPlano(notificacao: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
        NotificacaoDeAlarme.ID,
        notificacao,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
      )
    } else {
      startForeground(NotificacaoDeAlarme.ID, notificacao)
    }
  }

  private fun lerAlarme(intent: Intent?): AlarmeAgendado? {
    val id = intent?.getStringExtra(EXTRA_ALARME_ID) ?: return null
    return RegistroDeAlarmes(this).ler(id)
  }

  /**
   * Toca em loop, no volume de alarme.
   *
   * O `setAudioAttributes` com `USAGE_ALARM` é o que faz o `MediaPlayer` usar o
   * stream de despertador — sem ele o som sai no volume de mídia, que à noite
   * está no zero de quem assistiu vídeo antes de dormir.
   */
  private fun tocarEmLoop(alarme: AlarmeAgendado) {
    pararPlayer()
    val uri = NotificacaoDeAlarme.somDoAlarme(this, alarme) ?: uriFallback()
    try {
      player = MediaPlayer().apply {
        setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        )
        setDataSource(this@SomDoAlarmeService, uri)
        isLooping = true
        prepare()
        start()
      }
    } catch (e: Exception) {
      // Arquivo perecível (URI do usuário apagada), codec não suportado: cai no
      // alarme do aparelho. Silêncio às 7h é o único desfecho inaceitável.
      Log.w(TAG, "não foi possível tocar $uri; usando o alarme do aparelho", e)
      try {
        player = MediaPlayer().apply {
          setAudioAttributes(Canais.atributosDeAlarme())
          setDataSource(this@SomDoAlarmeService, uriFallback())
          isLooping = true
          prepare()
          start()
        }
      } catch (_: Exception) {
        player = null
      }
    }
  }

  private fun uriFallback(): Uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
    ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

  private fun pararPlayer() {
    player?.let {
      try {
        if (it.isPlaying) it.stop()
      } catch (_: IllegalStateException) {
        // Já parado/liberado: nada a fazer.
      }
      it.release()
    }
    player = null
  }

  override fun onDestroy() {
    pararPlayer()
    super.onDestroy()
  }

  companion object {
    private const val TAG = "SomDoSistema"
    const val EXTRA_ALARME_ID = "alarmeId"
    const val ACAO_TOCAR = "expo.modules.somdosistema.TOCAR"
    const val ACAO_PARAR = NotificacaoDeAlarme.ACAO_PARAR

    /** Sobe o serviço a partir do receiver/da notificação. */
    fun iniciar(context: Context, alarmeId: String) {
      val intent = Intent(context, SomDoAlarmeService::class.java).apply {
        action = ACAO_TOCAR
        putExtra(EXTRA_ALARME_ID, alarmeId)
      }
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      } catch (e: Exception) {
        // `ForegroundServiceStartNotAllowedException` e afins: o alarme ainda
        // aparece (a notificação foi postada pelo receiver); perde-se o loop.
        Log.w(TAG, "não foi possível subir o serviço de som", e)
      }
    }

    /**
     * Para o som e limpa a notificação.
     *
     * Chamado pelo botão "Desligar", pelo app (ao concluir o desafio) e pelo
     * receiver de soneca. Deixar o som tocando depois de o usuário desligar é o
     * pior desfecho possível às 7h — pior que não tocar.
     */
    fun pararTudo(context: Context, alarmeId: String?) {
      val intent = Intent(context, SomDoAlarmeService::class.java).apply {
        action = ACAO_PARAR
        putExtra(EXTRA_ALARME_ID, alarmeId)
      }
      try {
        context.startService(intent)
      } catch (_: Exception) {
        // Serviço já morto: só falta limpar a notificação abaixo.
      }
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager)
        ?.cancel(NotificacaoDeAlarme.ID)
      // Silencia um MediaPlayer de OUTRA instância que tenha ficado órfã (o
      // serviço pode ter sido recriado). `stopService` garante que não fica som.
      try {
        context.stopService(Intent(context, SomDoAlarmeService::class.java))
      } catch (_: Exception) {
      }
    }

    /** Volume do stream de alarme (a UI usa para avisar "seu alarme está no mudo"). */
    fun volumeDeAlarme(context: Context): Int {
      val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return 0
      return audio.getStreamVolume(AudioManager.STREAM_ALARM)
    }
  }
}
