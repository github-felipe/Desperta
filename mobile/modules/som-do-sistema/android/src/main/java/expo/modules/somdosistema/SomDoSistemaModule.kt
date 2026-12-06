package expo.modules.somdosistema

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.util.Calendar

/**
 * Alarme com som de despertador, tela cheia e loop com o app morto (Android).
 *
 * ## Por que isto existe
 *
 * O `expo-notifications@58` não cobre o requisito de despertador, e não é
 * questão de configuração. Medido no pacote instalado (@58.1.11):
 *
 * | requisito | API nativa | expo-notifications |
 * |---|---|---|
 * | som de alarme DO APARELHO | canal com `setSound(simbólica, USAGE_ALARM)` | parcial: só nome em `res/raw`; o resto cai em `DEFAULT_NOTIFICATION_URI` sem erro |
 * | som contínuo com app morto | `Service` `mediaPlayback` + `MediaPlayer.isLooping` | **não** (JS morto não roda) |
 * | tela cheia no disparo | `setFullScreenIntent()` | **não** (`grep -ri fullscreen` → 0) |
 * | `CATEGORY_ALARM` | `Notification.setCategory` | **não** (`categoryIdentifier` só vira ação) |
 *
 * ## Por que módulo LOCAL do Expo, e não biblioteca
 *
 * `expo-modules-core` é o mecanismo **oficial** de extensão do Expo
 * (`npx create-expo-module --local`), não uma saída pela "API crua do SO":
 * compila no nosso prebuild, acompanha a versão do SDK e não adiciona
 * dependência de terceiro que possa parar de receber release. A alternativa
 * avaliada (`@notifee/react-native`) reprova por três motivos medidos: parada
 * desde 2024-12-20, `compileSdk 34` + `lintOptions` num projeto com AGP 9, e
 * `ChannelManager` que **força** `USAGE_NOTIFICATION` ao criar canal — ou seja,
 * exigiria dois stacks de notificação para o mesmo alarme.
 *
 * ## O contrato com o JS
 *
 * O JS continua dono da **política** (quais alarmes existem, orçamento, soneca,
 * o que mostrar na lista). Este módulo é dono do **disparo**: o que acontece às
 * 7h quando não há JavaScript rodando. A fronteira é o id do alarme.
 */
class SomDoSistemaModule : Module() {
  private val contexto: Context
    get() = appContext.reactContext ?: throw IllegalStateException("Contexto indisponível")

  override fun definition() = ModuleDefinition {
    Name("SomDoSistema")

    /** Plataforma em que este alvo do módulo está rodando. */
    Function("plataforma") {
      "android"
    }

    /**
     * Versão MAIOR do Android (33, 34, 35…).
     *
     * Não é curiosidade: `canUseFullScreenIntent` só existe do 34 em diante e o
     * `fullScreenIntent` muda de política no 34. A UI usa isto para não oferecer
     * um ajuste de tela cheia que a versão do aparelho nem tem.
     */
    Function("versaoMaiorDoSO") {
      Build.VERSION.SDK_INT
    }

    /**
     * A URI SIMBÓLICA do som de alarme do aparelho
     * (`content://settings/system/alarm_alert`).
     *
     * Simbólica, não a "actual": esta é resolvida pelo SO **na hora de tocar**,
     * então acompanha o toque que o usuário escolher amanhã. A actual
     * (`getActualDefaultRingtoneUri`) congela o som de hoje — o usuário troca o
     * alarme no relógio do celular e o nosso despertador continua com o antigo,
     * sem ter como consertar.
     */
    AsyncFunction("uriDoAlarmePadrao") {
      Canais.uriDoAlarmePadrao()
    }

    /** O aparelho tem som de alarme definido? (`false` = a simbólica toca silêncio) */
    Function("temAlarmePadrao") {
      Canais.temAlarmePadrao(contexto)
    }

    /**
     * Cria o canal com som de ALARME.
     *
     * `som` é a URI do canal: a simbólica do sistema, um `android.resource://`
     * de `res/raw`, ou `null` (⇒ som de alarme do aparelho). URI de arquivo do
     * usuário NÃO deve vir para cá: é perecível e, no canal, o sistema troca por
     * `DEFAULT_NOTIFICATION_URI` quando o grant falha.
     *
     * Devolve `false` em aparelho sem canal (Android < 8), para o JS degradar em
     * vez de achar que criou.
     */
    Function("criarCanalDeAlarme") { id: String, nome: String, som: String? ->
      Canais.criar(contexto, id, nome, som)
    }

    /** Id do canal do som do sistema — o JS não repete o literal. */
    Function("canalDoSistema") {
      Canais.ID_SISTEMA
    }

    /** Id do canal do canal silencioso (som vem do serviço, não do SystemUI). */
    Function("canalDoServico") {
      NotificacaoDeAlarme.CANAL_SILENCIOSO
    }

    /** Id do canal de um arquivo embutido (`padrao.wav` → `desperta-alarme-v3-padrao`). */
    Function("canalDoArquivo") { arquivo: String ->
      Canais.idEmbutido(arquivo.substringBeforeLast('.'))
    }

    /**
     * Remove canais de versões anteriores. Chamar SÓ depois de reagendar os
     * triggers no canal novo — apagar antes deixa notificações órfãs.
     */
    Function("removerCanaisAntigos") { manter: List<String> ->
      Canais.removerAntigos(contexto, manter.toSet())
    }

    /**
     * `canUseFullScreenIntent()`: no Android 14+ pode ser `false` sem erro
     * nenhum. A permissão só é concedida automaticamente a apps de chamada e
     * alarme, e o Play pode revogá-la — daí consultar em vez de prometer.
     */
    Function("podeAbrirEmTelaCheia") {
      NotificacaoDeAlarme.podeTelaCheia(contexto)
    }

    /**
     * Abre a tela onde se libera "tela cheia" (Android 14+).
     *
     * Devolve `false` quando o SO não tem essa tela — o app não deve prometer um
     * ajuste que não existe.
     */
    Function("abrirAjusteDeTelaCheia") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        return@Function false
      }
      try {
        contexto.startActivity(
          Intent(
            Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
            Uri.parse("package:${contexto.packageName}")
          ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        true
      } catch (_: Exception) {
        false
      }
    }

    /**
     * Agenda UM alarme nativo e devolve o instante (epoch ms) em que ele tocará.
     *
     * O retorno não é cortesia: o JS usa o valor para exibir "próximo disparo" e
     * para detectar que o horário já passou hoje. Se o agendamento falhar, a
     * Promise rejeita — o JS nunca deve achar que agendou.
     */
    AsyncFunction("agendar") { pedido: PedidoDeAlarme ->
      val alarme = pedido.paraAlarme()
        ?: throw IllegalArgumentException("pedido de alarme inválido: ${pedido.horario}")

      // Canal ANTES do alarme: sem ele o disparo cai num canal implícito, sem
      // som de alarme, e o despertador apita baixinho no volume de notificação.
      if (pedido.criarCanal) {
        val som = when (alarme.somTipo) {
          "sistema" -> Canais.uriDoAlarmePadrao()
          "embutido" -> alarme.somValor
            ?.let { NotificacaoDeAlarme.uriDeResource(contexto, it)?.toString() }
          else -> null
        }
        Canais.criar(contexto, alarme.canalId, pedido.nomeCanal ?: "Despertador", som)
      }
      NotificacaoDeAlarme.garantirCanalSilencioso(contexto)

      val proximo = proximaOcorrencia(alarme)
      val comQuando = alarme.copy(quandoMs = proximo)
      RegistroDeAlarmes(contexto).gravar(comQuando)
      AlarmeReceiver.agendar(contexto, comQuando)
      proximo
    }

    /**
     * Cancela o alarme nativo. Devolve `true` sempre: cancelar o que não existe
     * é sucesso, não erro (o app cancela em massa no logout e no sync).
     */
    Function("cancelar") { alarmeId: String ->
      AlarmeReceiver.cancelar(contexto, alarmeId)
      RegistroDeAlarmes(contexto).remover(alarmeId)
      true
    }

    /** Cancela todos os alarmes nativos deste módulo (logout, troca de conta). */
    Function("cancelarTudo") {
      val registro = RegistroDeAlarmes(contexto)
      for (alarme in registro.todos()) {
        AlarmeReceiver.cancelar(contexto, alarme.alarmeId)
      }
      registro.limpar()
      true
    }

    /**
     * Re-arma tudo a partir do registro em disco.
     *
     * Chamado no boot pelo próprio receiver e pelo JS ao abrir o app. Sem isto,
     * um `AlarmManager` esquecido (reboot, force-stop, atualização) deixaria
     * todos os alarmes mudos e ninguém saberia.
     */
    Function("reagendarTudo") {
      val registro = RegistroDeAlarmes(contexto)
      var n = 0
      for (alarme in registro.todos()) {
        val proximo = proximaOcorrencia(alarme)
        val atualizado = alarme.copy(quandoMs = proximo)
        registro.gravar(atualizado)
        AlarmeReceiver.agendar(contexto, atualizado)
        n++
      }
      n
    }

    /** Instante do próximo disparo agendado, ou `null` se não há registro. */
    Function("proximoDisparo") { alarmeId: String ->
      RegistroDeAlarmes(contexto).ler(alarmeId)?.quandoMs
    }

    /** Ids de alarmes com registro ilegível (a UI precisa saber que perdeu algum). */
    Function("registrosIlegiveis") {
      RegistroDeAlarmes(contexto).incerto()
    }

    /**
     * Qual alarme está tocando agora — `null` quando ninguém está tocando.
     *
     * Serve ao caso do app morto no disparo: o serviço marca o id, o sistema
     * abre a tela cheia, o JS sobe e precisa saber **qual** desafio mostrar. O
     * `getLastNotificationResponseAsync` do `expo-notifications` não serve aqui,
     * porque quem abriu foi o nosso PendingIntent, não o dele.
     */
    Function("alarmeTocandoAgora") {
      RegistroDeAlarmes(contexto).ultimoAberto()
    }

    /** Para o som e derruba o serviço em primeiro plano. Idempotente. */
    Function("pararSom") {
      SomDoAlarmeService.pararTudo(contexto, RegistroDeAlarmes(contexto).ultimoAberto())
      true
    }

    /**
     * Volume do stream de alarme (0 = mudo).
     *
     * A UI usa para avisar "seu alarme está no mudo" em vez de prometer um som
     * que o aparelho não vai emitir. Nenhuma API do Android toca acima do
     * volume do usuário sem `MODIFY_AUDIO_SETTINGS` + decisão explícita de
     * produto — e mexer no volume do usuário sem ele pedir é abuso.
     */
    Function("volumeDeAlarme") {
      SomDoAlarmeService.volumeDeAlarme(contexto)
    }

    /**
     * Estado do alarme exato do ponto de vista do `AlarmManager`.
     *
     * `setAlarmClock` é isento de `SCHEDULE_EXACT_ALARM` desde o Android 13, mas
     * o dado é útil para a UI explicar por que um alarme degradou num OEM que
     * endurece a regra.
     */
    Function("podeAgendarExato") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        return@Function true
      }
      val gerenciador = contexto.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
      gerenciador?.canScheduleExactAlarms() ?: false
    }

    /**
     * Próxima ocorrência de (horário, dias), calculada em Kotlin.
     *
     * Existe para o JS poder comparar o seu cálculo com o do nativo. Divergência
     * entre os dois é alarme que toca na hora errada, e o sintoma ("tocou 1h
     * depois") não aponta sozinho para fuso/DST.
     */
    Function("proximaOcorrenciaDe") { horario: String, dias: List<String> ->
      proximaOcorrencia(
        AlarmeAgendado(
          alarmeId = "consulta",
          horario = horario,
          dias = dias,
          canalId = Canais.ID_PADRAO,
          somTipo = "sistema",
          somValor = null,
          titulo = "",
          corpo = "",
          quandoMs = 0L
        ),
        System.currentTimeMillis()
      )
    }

    /** O fuso em que o cálculo nativo foi feito (`America/Sao_Paulo`). */
    Function("fusoLocal") {
      Calendar.getInstance().timeZone.id
    }
  }
}

/**
 * Pedido de agendamento, do jeito que o JS manda.
 *
 * `somTipo` é um discriminador em texto (e não uma URI pronta) de propósito: o
 * **tipo** é estável e o **valor** é o que muda. Gravar o `content://` do
 * "som do sistema" no banco congelaria o toque de hoje; a sentinela
 * `"sistema"` faz o módulo resolver a simbólica a cada disparo.
 */
class PedidoDeAlarme : Record {
  @Field var alarmeId: String = ""
  @Field var horario: String = "07:00"
  @Field var dias: List<String> = emptyList()
  @Field var canalId: String = Canais.ID_PADRAO
  /** `sistema` = `TYPE_ALARM` simbólico; `embutido` = `res/raw`; `arquivo` = URI do usuário. */
  @Field var somTipo: String = "sistema"
  @Field var somValor: String? = null
  @Field var titulo: String = "Despertador"
  @Field var corpo: String = "Toque para desligar o despertador"
  @Field var criarCanal: Boolean = true
  @Field var nomeCanal: String? = null

  fun paraAlarme(): AlarmeAgendado? {
    val partes = horario.split(':')
    val hora = partes.getOrNull(0)?.toIntOrNull() ?: return null
    val minuto = partes.getOrNull(1)?.toIntOrNull() ?: return null
    if (hora !in 0..23 || minuto !in 0..59) return null
    if (alarmeId.isBlank()) return null
    return AlarmeAgendado(
      alarmeId = alarmeId,
      horario = horario,
      dias = dias,
      canalId = canalId.ifBlank { Canais.ID_PADRAO },
      somTipo = somTipo,
      somValor = somValor,
      titulo = titulo,
      corpo = corpo,
      quandoMs = 0L
    )
  }
}
