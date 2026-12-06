package expo.modules.somdosistema

import android.content.Context
import android.content.SharedPreferences
import java.util.Calendar

/**
 * Especificação de UM alarme nativo, do jeito que o `AlarmManager` precisa.
 *
 * Por que isso mora em disco e não só no `Intent`: o alarme que toca às 7h de
 * segunda precisa se RE-ARMAR para a terça às 7h. Quem toca é um
 * `BroadcastReceiver` de vida curta — ele não tem o objeto JS nem a lista de
 * alarmes do app. Guardar a especificação aqui é o que permite reagendar sem
 * acordar o React Native (que é justamente o que não existe com o app morto).
 */
data class AlarmeAgendado(
  val alarmeId: String,
  val horario: String,
  val dias: List<String>,
  val canalId: String,
  /** `sistema` = `TYPE_ALARM` simbólico; `embutido` = `res/raw`; `arquivo` = URI do usuário. */
  val somTipo: String,
  val somValor: String?,
  val titulo: String,
  val corpo: String,
  /** Instante absoluto da próxima ocorrência (epoch ms). */
  val quandoMs: Long
) {
  val hora: Int get() = horario.substringBefore(':').toIntOrNull() ?: 7
  val minuto: Int get() = horario.substringAfter(':', "0").toIntOrNull() ?: 0
  val repetir: Boolean get() = dias.isNotEmpty()
}

/** Mapa dia-da-semana do app (`DiaSemana`) → `Calendar.DAY_OF_WEEK`. */
private val DIA_NO_CALENDARIO: Map<String, Int> = mapOf(
  "dom" to Calendar.SUNDAY,
  "seg" to Calendar.MONDAY,
  "ter" to Calendar.TUESDAY,
  "qua" to Calendar.WEDNESDAY,
  "qui" to Calendar.THURSDAY,
  "sex" to Calendar.FRIDAY,
  "sab" to Calendar.SATURDAY
)

/**
 * Próxima ocorrência de (horário, dias) a partir de `referencia`.
 *
 * Espelha `proximaOcorrenciaDoDia` do JS (`src/servicos/agendaLocal.ts`): hoje
 * conta se o horário ainda não passou, e o dia da semana é comparado no fuso
 * local — alarme é hora de parede, não instante UTC.
 *
 * `dias` vazio = ocorrência única: a próxima vez que o horário acontecer.
 */
fun proximaOcorrencia(alarme: AlarmeAgendado, referencia: Long = System.currentTimeMillis()): Long {
  val agora = Calendar.getInstance().apply { timeInMillis = referencia }
  val alvo = alarme.dias.mapNotNull { DIA_NO_CALENDARIO[it] }.toSet()

  for (adiante in 0..8) {
    val candidato = Calendar.getInstance().apply {
      timeInMillis = referencia
      add(Calendar.DAY_OF_YEAR, adiante)
      set(Calendar.HOUR_OF_DAY, alarme.hora)
      set(Calendar.MINUTE, alarme.minuto)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    if (!candidato.after(agora)) continue
    // Sem dias = alarme único: o primeiro horário futuro já é a resposta.
    if (alvo.isEmpty() || alvo.contains(candidato.get(Calendar.DAY_OF_WEEK))) {
      return candidato.timeInMillis
    }
  }
  // Inalcançável com dia válido; o fallback mantém a aritmética sã.
  return referencia + 24L * 60L * 60L * 1000L
}

/**
 * Registro dos alarmes agendados (fonte da verdade do lado nativo).
 *
 * `SharedPreferences` e não banco: são poucos registros, o receiver lê no
 * caminho crítico do disparo (onde abrir SQLite custa caro) e a escrita é
 * sempre "o app inteiro de uma vez", que é a granularidade que o sync tem.
 */
class RegistroDeAlarmes(context: Context) {
  private val prefs: SharedPreferences =
    context.applicationContext.getSharedPreferences(ARQUIVO, Context.MODE_PRIVATE)

  /** Chaves internas (não são alarmes) ficam fora de `todos()`. */
  private fun chaveInterna(chave: String) = chave.startsWith("__")

  fun todos(): List<AlarmeAgendado> =
    prefs.all
      .filterKeys { !chaveInterna(it) }
      .mapNotNull { (_, bruto) -> (bruto as? String)?.let(::desserializar) }

  fun incerto(): List<String> = prefs.all
    .filterKeys { !chaveInterna(it) }
    .filterValues { desserializar(it as? String ?: "") == null }
    .keys.toList()

  fun ler(alarmeId: String): AlarmeAgendado? = desserializar(prefs.getString(alarmeId, null) ?: "")

  fun gravar(alarme: AlarmeAgendado) {
    // `commit()` e não `apply()`: o agendamento no AlarmManager logo abaixo é
    // síncrono, e um registro que chega ao disco DEPOIS do alarme tocar deixa o
    // receiver sem especificação para se re-armar — o alarme de amanhã morre.
    prefs.edit().putString(alarme.alarmeId, serializar(alarme)).commit()
  }

  fun remover(alarmeId: String) {
    prefs.edit().remove(alarmeId).commit()
  }

  fun limpar() {
    prefs.edit().clear().commit()
  }

  fun ultimoAberto(): String? = prefs.getString(CHAVE_ULTIMO_ABERTO, null)

  fun marcarUltimoAberto(alarmeId: String) {
    prefs.edit().putString(CHAVE_ULTIMO_ABERTO, alarmeId).commit()
  }

  /**
   * Serialização própria e chata de propósito: `SharedPreferences` só aceita
   * primitivos/String/Set, e um JSON aqui traria um parser para dentro do
   * receiver (que roda com o processo frio, sem tempo hábil). Os separadores
   * são `\n` e `=`; valores que os contenham são achatados antes de gravar.
   */
  private fun serializar(a: AlarmeAgendado): String = listOf(
    "alarmeId=${a.alarmeId}",
    "horario=${a.horario}",
    "dias=${a.dias.joinToString("|")}",
    "canalId=${a.canalId}",
    "somTipo=${a.somTipo}",
    "somValor=${a.somValor ?: ""}",
    "titulo=${achatar(a.titulo)}",
    "corpo=${achatar(a.corpo)}",
    "quandoMs=${a.quandoMs}"
  ).joinToString("\n")

  fun desserializar(bruto: String): AlarmeAgendado? {
    if (bruto.isBlank()) return null
    val campos = bruto.lines().mapNotNull { linha ->
      val corte = linha.indexOf('=')
      if (corte <= 0) null else linha.substring(0, corte) to linha.substring(corte + 1)
    }.toMap()
    val alarmeId = campos["alarmeId"] ?: return null
    val horario = campos["horario"] ?: return null
    val quando = campos["quandoMs"]?.toLongOrNull() ?: return null
    return AlarmeAgendado(
      alarmeId = alarmeId,
      horario = horario,
      dias = campos["dias"]?.split('|')?.filter { it.isNotBlank() } ?: emptyList(),
      canalId = campos["canalId"] ?: Canais.ID_PADRAO,
      somTipo = campos["somTipo"] ?: "sistema",
      somValor = campos["somValor"]?.ifBlank { null },
      titulo = campos["titulo"] ?: "Despertador",
      corpo = campos["corpo"] ?: "Toque para desligar o despertador",
      quandoMs = quando
    )
  }

  private fun achatar(texto: String) = texto.replace('\n', ' ').replace('\r', ' ')

  companion object {
    private const val ARQUIVO = "expo.modules.somdosistema.alarmes"
    private const val CHAVE_ULTIMO_ABERTO = "__ultimo_aberto"
  }
}
