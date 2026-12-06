import ExpoModulesCore

/**
 * Alvo **iOS** do módulo local `som-do-sistema`.
 *
 * O mesmo módulo tem um alvo Android (Kotlin) para canal/URI de alarme do
 * sistema; aqui o assunto é `AlarmKit`, o único caminho do iOS para um
 * despertador que vence Foco e modo Silencioso. As duas plataformas não
 * compartilham assinatura porque não compartilham mecanismo — e o JS pergunta
 * o que existe (`disponivel`) em vez de supor.
 *
 * **Regra de dono único (card B1-E, critério 4):** quem chama isto é
 * `src/servicos/alarmKit.ts`, e o resultado decide se a notificação local do
 * mesmo alarme é agendada ou não. AlarmKit ligado ⇒ nenhuma notificação para
 * aquele alarme; AlarmKit desligado (iOS ≤ 25, autorização negada) ⇒
 * notificação com toque próprio de ≤ 30 s. Dois donos seriam dois toques.
 */
public class SomDoSistemaModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SomDoSistema")

    /// True só em iOS 26+ com o framework presente. Lido no JS para escolher o
    /// caminho ANTES de qualquer chamada — em iOS ≤ 25 não existe nada a pedir.
    Constant("disponivel") {
      AlarmKitAgendador.disponivel
    }

    /// Estado de autorização do AlarmKit, sem pedir nada.
    /// `autorizado` | `negado` | `naoDeterminado` | `indisponivel`
    AsyncFunction("estado") { (promise: Promise) in
      Task {
        promise.resolve(await AlarmKitAgendador.estado())
      }
    }

    /// Mostra o prompt do sistema (uma vez) e devolve o estado resultante.
    AsyncFunction("pedirAutorizacao") { (promise: Promise) in
      Task {
        promise.resolve(await AlarmKitAgendador.pedirAutorizacao())
      }
    }

    /// Agenda/reagenda o alarme. `false` = o JS deve usar a notificação local.
    AsyncFunction("agendar") { (pedido: PedidoDeAlarme, promise: Promise) in
      Task {
        promise.resolve(await AlarmKitAgendador.agendar(pedido))
      }
    }

    /// Soneca: alarme de instante absoluto, `minutos` à frente.
    AsyncFunction("agendarSoneca") { (pedido: PedidoDeSoneca, promise: Promise) in
      Task {
        promise.resolve(await AlarmKitAgendador.agendarSoneca(pedido))
      }
    }

    /// Cancela o alarme (id lógico = `Alarme.id`). Idempotente.
    AsyncFunction("cancelar") { (chave: String) in
      AlarmKitAgendador.cancelar(chave)
    }

    /// Cancela a soneca pendente de um alarme.
    AsyncFunction("cancelarSoneca") { (chave: String) in
      AlarmKitAgendador.cancelar(chave + AlarmKitAgendador.sufixoSoneca)
    }

    /// Silencia o alarme que está tocando, sem esquecê-lo (equivalente a
    /// "desligar" — o AlarmKit mantém o objeto para o próximo agendamento).
    AsyncFunction("parar") { (chave: String) in
      AlarmKitAgendador.parar(chave)
    }

    /// Ids lógicos com alarme vivo agora (inclui os de soneca).
    Function("agendados") {
      AlarmKitAgendador.agendados()
    }

    /// Alarme que o botão "Abrir desafio" do alarme pediu para abrir.
    /// Devolve `null` quando não há pedido pendente.
    Function("alarmePendente") { () -> String? in
      AlarmKitAgendador.pendente()
    }

    Function("limparAlarmePendente") {
      AlarmKitAgendador.limparPendente()
    }
  }
}
