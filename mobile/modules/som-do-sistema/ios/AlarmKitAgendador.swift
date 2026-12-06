import Foundation

#if canImport(AlarmKit)
import ActivityKit
import AlarmKit
import AppIntents
import SwiftUI
#endif

/**
 * Pedido de alarme vindo do JS.
 *
 * `id` é o id LÓGICO do alarme no app (o mesmo de `Alarme.id`, que não é UUID).
 * O AlarmKit exige `UUID` para `schedule(id:configuration:)`, então a tradução
 * vive aqui, num mapa persistido em `UserDefaults` — ver `AlarmKitAgendador`.
 *
 * Struct (e não classe) porque `Record` do ExpoModulesCore é decodificado por
 * valor; e `internal` porque `Sendable` implícito não vale para tipos públicos.
 */
struct PedidoDeAlarme: Record {
  @Field var id: String = ""
  @Field var titulo: String = ""
  /** "HH:MM" no fuso do aparelho. */
  @Field var horario: String = "00:00"
  /** `dom`, `seg`, … `sab`. Vazio = toca uma vez, na próxima ocorrência do horário. */
  @Field var dias: [String] = []
  /** Nome do arquivo no bundle, COM extensão (ex.: `bipe.wav`). Vazio = som do sistema. */
  @Field var som: String = ""
}

/** Soneca: um alarme de instante absoluto, `minutos` à frente. */
struct PedidoDeSoneca: Record {
  @Field var id: String = ""
  @Field var minutos: Double = 5
  @Field var titulo: String = ""
  @Field var som: String = ""
}

/**
 * Único ponto do app que fala com o `AlarmManager`.
 *
 * **Por que ele existe:** no iOS a única coisa que o `UNUserNotificationCenter`
 * oferece é som de NOTIFICAÇÃO — um toque, no máximo 30 s, e o modo Silencioso
 * e o Foco ganham dele. `AlarmKit` (iOS 26+) é o framework da Apple para
 * despertador de verdade: "An alarm is an alert that presents at a pre-determined
 * time … **It overrides both a device's focus and silent mode, if necessary.**"
 * <https://developer.apple.com/documentation/alarmkit/scheduling-an-alarm-with-alarmkit>
 *
 * **Contrato com o JS (`src/servicos/alarmKit.ts`):** o app pergunta
 * `disponivel` + `estado()`, e só quando a resposta é "autorizado" é que o
 * AlarmKit vira o DONO do despertador. Fora disso (iOS ≤ 25, autorização
 * negada) o caminho é a notificação local com o toque próprio — e o app diz a
 * verdade sobre isso na tela.
 *
 * **O que ele NÃO faz:** um alarme por dia da semana. `Alarm.Schedule.Relative`
 * com `.weekly([...])` repete sozinho no aparelho — um objeto cobre o alarme
 * inteiro, o que de quebra elimina o teto de 64 notificações do iOS.
 */
enum AlarmKitAgendador {
  /** Mapa `id lógico → UUID do AlarmKit`, persistido. */
  static let chaveDoMapa = "desperta.alarmkit.ids"
  /** Alarme aberto pela intent do botão "Abrir desafio" e ainda não consumido. */
  static let chavePendente = "desperta.alarmkit.pendente"
  /** Sufixo do id lógico da soneca de um alarme (`<id>#soneca`). */
  static let sufixoSoneca = "#soneca"

  /// True só quando o framework existe E o sistema é 26+. Constante lida no JS.
  static var disponivel: Bool {
    if #available(iOS 26.0, *) {
      return true
    }
    return false
  }

  // MARK: - Autorização

  /// Estado atual, sem pedir nada. Nunca lança: erro vira "negado" (conservador).
  static func estado() async -> String {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) {
      switch AlarmManager.shared.authorizationState {
      case .authorized:
        return "autorizado"
      case .denied:
        return "negado"
      case .notDetermined:
        return "naoDeterminado"
      @unknown default:
        return "negado"
      }
    }
    #endif
    return "indisponivel"
  }

  /**
   * Pede a autorização (mostra o prompt do sistema uma única vez).
   *
   * Na doc, o AlarmKit também pede sozinho no primeiro `schedule`, o que
   * tornaria o pedido explícito opcional. Aqui ele é explícito de propósito: o
   * app já pede permissão de notificação no mesmo momento do primeiro sync, e
   * ser o app a pedir permite mostrar o resultado na tela (a faixa "despertador
   * do sistema desativado") em vez de descobrir depois que o alarme não toca.
   * <https://developer.apple.com/documentation/alarmkit/alarmmanager/requestauthorization()>
   */
  static func pedirAutorizacao() async -> String {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) {
      if AlarmManager.shared.authorizationState == .notDetermined {
        _ = try? await AlarmManager.shared.requestAuthorization()
      }
      return await estado()
    }
    #endif
    return "indisponivel"
  }

  // MARK: - Agendar

  /// Agenda (ou reagenda) o alarme. Devolve `false` para o JS cair no caminho
  /// de notificação — a escolha de degradar é do JS, não desta camada.
  static func agendar(_ pedido: PedidoDeAlarme) async -> Bool {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) {
      return await agendarComAlarmKit(pedido)
    }
    #endif
    return false
  }

  /// Soneca: um alarme de instante absoluto, agora + `minutos`.
  static func agendarSoneca(_ pedido: PedidoDeSoneca) async -> Bool {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) {
      return await agendarSonecaComAlarmKit(pedido)
    }
    #endif
    return false
  }

  /// Cancela o alarme (e a soneca não) e esquece o id. Idempotente.
  static func cancelar(_ chave: String) -> Bool {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) {
      guard let uuid = uuidDe(chave) else { return true }
      try? AlarmManager.shared.cancel(id: uuid)
      esquecer(chave)
      return true
    }
    #endif
    return false
  }

  /**
   * Silencia o alarme que está tocando agora, sem removê-lo.
   *
   * `stop` (e não `cancel`) é o par de "desligar o despertador": o AlarmKit
   * continua conhecedor do alarme, o que importa se o mesmo id for reagendado
   * logo em seguida (alarme de ocorrência única).
   */
  static func parar(_ chave: String) -> Bool {
    #if canImport(AlarmKit)
    if #available(iOS 26.0, *) {
      guard let uuid = uuidDe(chave) else { return true }
      try? AlarmManager.shared.stop(id: uuid)
      return true
    }
    #endif
    return false
  }

  /// Ids lógicos com alarme vivo no AlarmKit (inclui os de soneca).
  static func agendados() -> [String] {
    Array(mapa().keys)
  }

  // MARK: - Alarme aberto pela intent

  static func pendente() -> String? {
    UserDefaults.standard.string(forKey: chavePendente)
  }

  static func limparPendente() {
    UserDefaults.standard.removeObject(forKey: chavePendente)
  }

  // MARK: - Mapa id lógico ↔ UUID

  private static func mapa() -> [String: String] {
    (UserDefaults.standard.dictionary(forKey: chaveDoMapa) as? [String: String]) ?? [:]
  }

  private static func gravarMapa(_ mapa: [String: String]) {
    UserDefaults.standard.set(mapa, forKey: chaveDoMapa)
  }

  private static func uuidDe(_ chave: String) -> UUID? {
    guard let bruto = mapa()[chave] else { return nil }
    return UUID(uuidString: bruto)
  }

  private static func esquecer(_ chave: String) {
    var atual = mapa()
    atual.removeValue(forKey: chave)
    gravarMapa(atual)
  }

  // MARK: - Implementação real (iOS 26+)

  #if canImport(AlarmKit)
  @available(iOS 26.0, *)
  private static func agendarComAlarmKit(_ pedido: PedidoDeAlarme) async -> Bool {
    guard AlarmManager.shared.authorizationState == .authorized else { return false }
    guard let (hora, minuto) = horaMinuto(pedido.horario) else { return false }

    let dias = pedido.dias.compactMap { diaDaSemana($0) }
    let agenda: Alarm.Schedule = .relative(.init(
      time: .init(hour: hora, minute: minuto),
      repeats: dias.isEmpty ? .never : .weekly(dias)
    ))
    return await programar(chave: pedido.id, agenda: agenda, titulo: pedido.titulo, som: pedido.som)
  }

  @available(iOS 26.0, *)
  private static func agendarSonecaComAlarmKit(_ pedido: PedidoDeSoneca) async -> Bool {
    guard AlarmManager.shared.authorizationState == .authorized else { return false }
    let minutos = max(1, pedido.minutos)
    let quando = Date().addingTimeInterval(minutos * 60)
    return await programar(
      chave: pedido.id + sufixoSoneca,
      agenda: .fixed(quando),
      titulo: pedido.titulo,
      som: pedido.som
    )
  }

  @available(iOS 26.0, *)
  private static func programar(
    chave: String,
    agenda: Alarm.Schedule,
    titulo: String,
    som: String
  ) async -> Bool {
    let manager = AlarmManager.shared

    // Reagendar = substituir. `schedule` com um id que já existe não é
    // documentado como replace, então o id antigo sai antes. Sem isso, o sync
    // (que roda a cada abertura da lista) empilharia um alarme por sync.
    if let antigo = uuidDe(chave) {
      try? manager.cancel(id: antigo)
      esquecer(chave)
    }

    // `AlarmPresentation.Alert.title` e `AlarmButton.text` são
    // `LocalizedStringResource`, e uma `String` de runtime não se converte
    // sozinha (só literal se converte). O initializer explícito é o caminho.
    let botaoSecundario = AlarmButton(
      text: LocalizedStringResource(stringLiteral: "Abrir desafio"),
      textColor: .white,
      systemImageName: "brain.head.profile"
    )
    let alerta = AlarmPresentation.Alert(
      title: LocalizedStringResource(stringLiteral: titulo),
      stopButton: .stopButton,
      secondaryButton: botaoSecundario,
      // `.custom` com um `LiveActivityIntent` abre o app: é o caminho do
      // desafio, o equivalente ao toque na notificação do Android.
      secondaryButtonBehavior: .custom
    )
    let atributos = AlarmAttributes<MetadadoDoAlarme>(
      presentation: AlarmPresentation(alert: alerta),
      metadata: MetadadoDoAlarme(rotulo: titulo),
      tintColor: .black
    )

    // O nome tem de ir COM extensão: há relato (fórum Apple, thread 836432)
    // de `.named("arquivo")` cair no som padrão do sistema e
    // `.named("arquivo.caf")` funcionar. O bundle do app recebe os `.wav` pelo
    // array `sounds` do plugin do expo-notifications.
    let alertaSonoro: AlertConfiguration.AlertSound = som.isEmpty
      ? .default
      : AlertConfiguration.AlertSound.named(som)

    let configuracao = AlarmManager.AlarmConfiguration.alarm(
      schedule: agenda,
      attributes: atributos,
      stopIntent: nil,
      secondaryIntent: AbrirDesafioIntent(alarmeId: chave),
      sound: alertaSonoro
    )

    let novo = UUID()
    do {
      _ = try await manager.schedule(id: novo, configuration: configuracao)
      var atual = mapa()
      atual[chave] = novo.uuidString
      gravarMapa(atual)
      return true
    } catch {
      return false
    }
  }
  #endif

  // MARK: - Conversões

  /// "07:30" → (7, 30). Devolve nil para horário fora do formato: um alarme
  /// com hora inválida não pode virar alarme à meia-noite.
  private static func horaMinuto(_ horario: String) -> (Int, Int)? {
    let partes = horario.split(separator: ":")
    guard partes.count == 2,
          let hora = Int(partes[0]), let minuto = Int(partes[1]),
          (0...23).contains(hora), (0...59).contains(minuto) else {
      return nil
    }
    return (hora, minuto)
  }

  #if canImport(AlarmKit)
  @available(iOS 26.0, *)
  private static func diaDaSemana(_ dia: String) -> Locale.Weekday? {
    switch dia {
    case "dom": return .sunday
    case "seg": return .monday
    case "ter": return .tuesday
    case "qua": return .wednesday
    case "qui": return .thursday
    case "sex": return .friday
    case "sab": return .saturday
    default: return nil
    }
  }
  #endif
}

#if canImport(AlarmKit)
/**
 * Metadado (obrigatório) da apresentação do alarme.
 *
 * O protocolo `AlarmMetadata` exige `Decodable`/`Encodable`/`Hashable`/`Sendable`
 * e a doc diz que "the implementation can be empty"; o rótulo viaja aqui porque
 * é o que uma futura Live Activity customizada mostraria.
 * <https://developer.apple.com/documentation/alarmkit/alarmmetadata>
 *
 * `@available` sozinho NÃO bastaria: ele guarda o USO, não a declaração — o
 * protocolo `AlarmMetadata` é um símbolo do SDK 26, e num Xcode antigo a
 * conformidade nem resolveria. Daí o `#if canImport(AlarmKit)`, o mesmo que
 * protege o resto do arquivo.
 */
@available(iOS 26.0, *)
struct MetadadoDoAlarme: AlarmMetadata {
  var rotulo: String = ""
}

/**
 * Intent do botão secundário do alarme ("Abrir desafio").
 *
 * O botão `.custom` de `AlarmPresentation.Alert` executa uma
 * `LiveActivityIntent` no processo do app — é o que o sample da Apple faz com
 * `OpenInApp(alarmID:)`. Aqui ela só anota QUAL alarme abriu; o JS lê em
 * `alarmePendente()` na abertura e leva para a tela do desafio. Um intent que
 * também fizesse a navegação precisaria de UI nativa, e a tela é React.
 * <https://developer.apple.com/documentation/alarmkit/alarmpresentation/alert-swift.struct>
 */
@available(iOS 26.0, *)
struct AbrirDesafioIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Abrir o desafio do despertador"
  /// Não aparece na lista de atalhos do app: só existe dentro do alarme.
  static let isDiscoverable: Bool = false

  @Parameter(title: "Alarme")
  var alarmeId: String = ""

  init() {}

  init(alarmeId: String) {
    self.alarmeId = alarmeId
  }

  func perform() async throws -> some IntentResult {
    UserDefaults.standard.set(alarmeId, forKey: AlarmKitAgendador.chavePendente)
    return .result()
  }
}
#endif
