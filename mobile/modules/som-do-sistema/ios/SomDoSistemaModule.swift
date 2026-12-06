import ExpoModulesCore
import Foundation

#if canImport(AlarmKit)
import AlarmKit
// `AlertConfiguration` (e o `AlertSound` que ele carrega) mora no
// **ActivityKit**, não no AlarmKit — o AlarmKit usa o tipo, mas não o publica.
// Um `import AlarmKit` sozinho compila só porque o framework reexporta o
// ActivityKit hoje; depender disso é depender de detalhe de implementação da
// Apple. O podspec já weak-linka os dois (`weak_frameworks`), então o import
// explícito não muda o link — só torna a dependência visível.
import ActivityKit
import SwiftUI
#endif

/**
 Alarme REAL no iOS 26+, via `AlarmKit`.

 **Por que não dá para fazer isto com `UNNotificationSound`:** o som de uma
 notificação local toca **uma vez** e para — e o teto é 30 s ("If the sound file
 is longer than 30 seconds, the system plays the default sound instead"). Um
 despertador que apita 2 s não acorda ninguém. E sem o entitlement
 `com.apple.developer.usernotifications.critical-alerts` (pedido por formulário
 à Apple), **o modo silencioso e o Foco ganham do alarme**.

 O `AlarmKit` é o framework da Apple para exatamente isso: alarme de verdade na
 tela de bloqueio/Dynamic Island, que — nas palavras da doc — "overrides both a
 device's focus and silent mode, if necessary".

 **Regra dura desta implementação:** um alarme é dono de UMA plataforma de
 agendamento. iOS 26+ ⇒ `AlarmKit`. iOS ≤ 25 ⇒ notificação local com toque do
 bundle, e o loop é do app (`expo-audio`). Nunca os dois para o mesmo alarme:
 isso seria dois toques sobrepostos, um deles impossível de parar.

 O módulo é compilado contra o SDK do projeto. Se o SDK for < 26,
 `canImport(AlarmKit)` é falso e todas as funções degradam para "indisponível"
 em vez de não compilar — o mesmo binário roda em iOS 18 e iOS 26.
 */
public class SomDoSistemaModule: Module {

  public func definition() -> ModuleDefinition {
    Name("SomDoSistema")

    /// `ios` — o JS escolhe o dono do agendamento por plataforma.
    Function("plataforma") {
      "ios"
    }

    /// Versão maior do SO (26 no iOS 26). A UI usa para explicar a diferença.
    Function("versaoMaiorDoSO") {
      ProcessInfo.processInfo.operatingSystemVersion.majorVersion
    }

    /**
     `true` quando `AlarmKit` existe **neste binário E neste aparelho**.

     As duas condições são necessárias e uma sozinha mente: compilado com SDK 26
     e rodando em iOS 18, o `#available` é falso; compilado com SDK antigo, o
     `canImport` é falso. É essa resposta que decide quem agenda — e não a versão
     do SO lida no JS, que não sabe o que foi linkado.
     */
    Function("alarmeKitDisponivel") {
      if #available(iOS 26.0, *) {
        return true
      }
      return false
    }

    /**
     Autorização do AlarmKit.

     Sem `NSAlarmKitUsageDescription` no Info.plist — ou com valor vazio — o app
     **não consegue agendar alarme nenhum**: a doc é explícita. Devolver o estado
     (em vez de `Bool`) permite à UI distinguir "negado pelo usuário" de
     "framework indisponível" e explicar o que fazer em cada caso.
     */
    AsyncFunction("pedirAutorizacaoDeAlarme") { () -> String in
      if #available(iOS 26.0, *) {
        return await autorizacao()
      }
      return "indisponivel"
    }

    /// Estado atual, sem prompt.
    AsyncFunction("estadoDaAutorizacao") { () -> String in
      if #available(iOS 26.0, *) {
        return estadoAtual()
      }
      return "indisponivel"
    }

    /**
     Agenda (ou reagenda) um alarme.

     `horario` é `"HH:MM"`; `dias` usa os mesmos rótulos do app
     (`dom`,`seg`,...) e vazio significa ocorrência única.

     Devolve `true` quando o alarme está de fato agendado. Devolver `false` no
     caminho de falha é obrigatório: o JS NÃO pode cair para a notificação local
     depois de um `true`, senão o mesmo alarme toca duas vezes.
     */
    AsyncFunction("agendarAlarme") { (pedido: PedidoDeAlarme) -> Bool in
      if #available(iOS 26.0, *) {
        return await agendar(pedido)
      }
      // iOS ≤ 25 (ou SDK sem AlarmKit): quem agenda é a notificação local.
      return false
    }

    AsyncFunction("cancelarAlarme") { (alarmeId: String) -> Bool in
      if #available(iOS 26.0, *) {
        return cancelar(alarmeId)
      }
      return false
    }

    AsyncFunction("cancelarTudo") { () -> Bool in
      if #available(iOS 26.0, *) {
        cancelarTudo()
      }
      return true
    }

    /// Ids que o AlarmKit conhece (para o app reconciliar com o `agendaLocal`).
    AsyncFunction("alarmesAgendados") { () -> [String] in
      if #available(iOS 26.0, *) {
        return alarmesNoSistema()
      }
      return []
    }

    /**
     O toque próprio do bundle é curto (≤ 30 s) — o limite da plataforma.

     Não é uma função: é um FATO que o JS usa para decidir se consegue tocar o
     som escolhido sem AlarmKit, e para não prometer um despertador que o iOS não
     entrega.
     */
    Constant("maxDuracaoDoToque") {
      30.0
    }

    /// Sem `criticalAlert`, silencioso e Foco ganham no iOS ≤ 25.
    Constant("furaModoSilenciosoSemAlarmKit") {
      false
    }
  }

  // MARK: - AlarmKit

  @available(iOS 26.0, *)
  private func autorizacao() async -> String {
    do {
      let estado = try await AlarmManager.shared.requestAuthorization()
      switch estado {
      case .authorized: return "autorizado"
      case .denied: return "negado"
      default: return "indefinido"
      }
    } catch {
      return "erro"
    }
  }

  @available(iOS 26.0, *)
  private func estadoAtual() -> String {
    switch AlarmManager.shared.authorizationState {
    case .authorized: return "autorizado"
    case .denied: return "negado"
    default: return "indefinido"
    }
  }

  @available(iOS 26.0, *)
  private func agendar(_ pedido: PedidoDeAlarme) async -> Bool {
    guard let hora = pedido.hora, let minuto = pedido.minuto,
          let id = pedido.idNoSistema else {
      return false
    }

    // Agenda RELATIVA (hora de parede), não fixa: o alarme é "às 7h", não
    // "2026-12-07T07:00Z". Fixa em UTC erraria na virada do horário de verão —
    // o usuário acordaria uma hora antes ou depois, uma vez por ano.
    let tempo = Alarm.Schedule.Relative.Time(hour: hora, minute: minuto)
    let recorrencia: Alarm.Schedule.Relative.Recurrence =
      pedido.diasSemana.isEmpty ? .never : .weekly(pedido.diasSemana)
    let agenda = Alarm.Schedule.relative(.init(time: tempo, repeats: recorrencia))

    // `title` é `LocalizedStringResource`, e uma `String` de RUNTIME não se
    // converte sozinha — só literal se converte. O initializer explícito é o
    // caminho.
    //
    // **Cuidado com a disponibilidade entre 26.0 e 26.1**, que a doc separa:
    //   - `init(title:secondaryButton:secondaryButtonBehavior:)` → iOS **26.1+**
    //   - `init(title:stopButton:secondaryButton:secondaryButtonBehavior:)`
    //     → iOS 26.0, **deprecado** em 26.1
    // O `AlarmManager` inteiro é 26.0+, então usar só o inicializador novo
    // deixaria o app que instala em 26.0 sem compilar (erro de disponibilidade:
    // "only available in iOS 26.1 or newer"), e usar só o antigo cuspiria aviso
    // de deprecação em todo build. O `#available(26.1)` cobre os dois.
    // <https://developer.apple.com/documentation/alarmkit/alarmpresentation/alert-swift.struct>
    let tituloDoAlarme = LocalizedStringResource(stringLiteral: pedido.titulo)
    let alerta: AlarmPresentation.Alert
    if #available(iOS 26.1, *) {
      alerta = AlarmPresentation.Alert(title: tituloDoAlarme)
    } else {
      // O botão de parar aqui é o do SISTEMA: o `stopButton` só existe para
      // satisfazer a assinatura de 26.0, e a doc já avisa que ele "will no
      // longer be used".
      alerta = AlarmPresentation.Alert(
        title: tituloDoAlarme,
        stopButton: AlarmButton(
          text: LocalizedStringResource(stringLiteral: "Desligar"),
          textColor: .white,
          systemImageName: "stop.circle"
        )
      )
    }
    let apresentacao = AlarmPresentation(alert: alerta)

    let atributos = AlarmAttributes<DespertaAlarmeMetadata>(
      presentation: apresentacao,
      metadata: DespertaAlarmeMetadata(),
      tintColor: Color(red: 0.11, green: 0.31, blue: 0.85)
    )

    // Som: o arquivo precisa estar no bundle principal (ou em `Library/Sounds`).
    // `sound:` NÃO é opcional na API (`AlertSound = .default`), então o "sem
    // arquivo" é `.default` e não `nil` — passar `AlertSound?` não compila.
    let som: AlertConfiguration.AlertSound = pedido.somArquivo
      .map { AlertConfiguration.AlertSound.named($0) } ?? .default

    let configuracao = AlarmManager.AlarmConfiguration<DespertaAlarmeMetadata>.alarm(
      schedule: agenda,
      attributes: atributos,
      stopIntent: nil,
      secondaryIntent: nil,
      sound: som
    )

    do {
      _ = try await AlarmManager.shared.schedule(id: id, configuration: configuracao)
      return true
    } catch {
      // Autorização negada, `NSAlarmKitUsageDescription` ausente, limite de
      // alarmes: em todos os casos devolver `false` é o que impede o JS de
      // achar que agendou (e o alarme de simplesmente não tocar em silêncio).
      return false
    }
  }

  @available(iOS 26.0, *)
  private func cancelar(_ alarmeId: String) -> Bool {
    guard let id = PedidoDeAlarme.idNoSistema(de: alarmeId) else {
      return false
    }
    do {
      try AlarmManager.shared.cancel(id: id)
      return true
    } catch {
      return false
    }
  }

  @available(iOS 26.0, *)
  private func cancelarTudo() {
    for alarme in alarmesNoSistema() {
      try? AlarmManager.shared.cancel(id: UUID(uuidString: alarme) ?? UUID())
    }
  }

  @available(iOS 26.0, *)
  private func alarmesNoSistema() -> [String] {
    // `alarms` pode lançar (o daemon do sistema recusa a leitura em alguns
    // estados). A reconciliação real é feita contra o `agendaLocal`; esta lista
    // existe para a sonda de device comparar o que o app diz com o que o
    // aparelho tem.
    do {
      return try AlarmManager.shared.alarms.map { $0.id.uuidString }
    } catch {
      return []
    }
  }
}

/// Metadata vazia: o app não desenha nada custom na Live Activity do alarme.
#if canImport(AlarmKit)
@available(iOS 26.0, *)
public struct DespertaAlarmeMetadata: AlarmMetadata {
  public init() {}
}
#endif
