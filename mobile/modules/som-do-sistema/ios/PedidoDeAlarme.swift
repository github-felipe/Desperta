import ExpoModulesCore
import Foundation

/**
 Pedido de agendamento vindo do JS.

 O campo `idNoSistema` é o `Alarm.ID` do AlarmKit (UUID). O `alarmeId` do app
 pode conter caracteres que não são UUID (ids do backend), então os dois são
 campos separados — e o mapa entre eles é determinístico (`idNoSistema(de:)`),
 senão o mesmo alarme ganharia dois UUIDs e o cancelamento não acharia nenhum.
 */
struct PedidoDeAlarme: Record {
  @Field var alarmeId: String = ""
  @Field var horario: String = "07:00"
  /// `dom`, `seg`, … — os mesmos rótulos de `DiaSemana` no app.
  @Field var dias: [String] = []
  @Field var titulo: String = "Despertador"
  @Field var corpo: String = "Toque para desligar o despertador"
  /// Nome do arquivo no bundle (sem alterar o nome real do recurso).
  @Field var somArquivo: String? = nil

  var hora: Int? {
    Int(horario.split(separator: ":").first.map(String.init) ?? "")
  }

  var minuto: Int? {
    let partes = horario.split(separator: ":")
    guard partes.count > 1 else { return nil }
    return Int(partes[1])
  }

  /// Dias convertidos para o `Locale.Weekday` que o AlarmKit espera.
  var diasSemana: [Locale.Weekday] {
    dias.compactMap { dia in
      switch dia.lowercased() {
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
  }

  var idNoSistema: UUID? { PedidoDeAlarme.idNoSistema(de: alarmeId) }

  /**
   `alarmeId` → UUID estável.

   Derivado e não aleatório: agendar o mesmo alarme duas vezes tem de
   SOBRESCREVER, não duplicar. Um UUID novo por chamada deixaria alarmes
   fantasmas que ninguém consegue cancelar (o `cancelar` não saberia o id).
   */
  static func idNoSistema(de alarmeId: String) -> UUID? {
    guard !alarmeId.isEmpty else { return nil }
    // UUID v5-ish simples: hash estável do id do app em 128 bits.
    var bytes = [UInt8](repeating: 0, count: 16)
    var acumulado: UInt64 = 0xcbf29ce484222325
    var indice = 0
    for byte in alarmeId.utf8 {
      acumulado = (acumulado ^ UInt64(byte)) &* 0x100000001b3
      bytes[indice % 16] ^= UInt8(truncatingIfNeeded: acumulado >> 32)
      indice += 1
    }
    // Marca como "versão 5" e variante RFC 4122 para ser um UUID bem-formado.
    bytes[6] = (bytes[6] & 0x0F) | 0x50
    bytes[8] = (bytes[8] & 0x3F) | 0x80
    return UUID(uuid: (
      bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
      bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
    ))
  }
}
