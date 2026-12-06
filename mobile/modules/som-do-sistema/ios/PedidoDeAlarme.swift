import ExpoModulesCore
import Foundation

#if canImport(CryptoKit)
import CryptoKit
#endif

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

  /**
   De ONDE vem o som e QUAL é, no formato que o wrapper já manda para o Android.

   `somTipo` é a sentinela (`sistema` | `embutido` | `arquivo`) e `somValor` é o
   nome do arquivo/URI. Os dois chegam do `PedidoNativo` de
   `src/servicos/despertadorNativo.ts` — que é o MESMO objeto enviado ao alvo
   Kotlin.

   **Por que não um único campo `somArquivo`:** o Android precisa do TIPO (a URI
   simbólica do sistema só é resolvida no disparo, e o `content://` de um arquivo
   do usuário é perecível), então o JS manda tipo + valor. Um `Record` que
   declarasse só `somArquivo` não receberia NADA: campo ausente no `@Field` não
   lança, vira o default — e o despertador tocaria o som padrão do sistema
   calado, mesmo o usuário tendo escolhido outro. É o mesmo modo de falha do
   `SoundResolver` que cai em `DEFAULT_NOTIFICATION_URI` sem erro.
   */
  @Field var somTipo: String = "sistema"
  @Field var somValor: String? = nil

  /// O nome do arquivo no bundle, quando o som é EMBUTIDO.
  ///
  /// O `.named(…)` do AlarmKit espera o nome do recurso no bundle principal (ou
  /// em `Library/Sounds`), e não uma URI. Som `sistema`/`arquivo` não tem nome
  /// no bundle: nesses casos o AlarmKit usa o som padrão dele, que é o teto
  /// honesto do iOS (o alarme do aparelho não é endereçável por API pública).
  var somArquivo: String? {
    guard somTipo == "embutido" else { return nil }
    return somValor
  }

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

   **Por que NÃO é "FNV-1a dobrando em 16 bytes".** A primeira versão deste
   arquivo indexava o byte com `i % 16` e fazia XOR do acumulado. Medido: os ids
   `"a"`, `"b"` e `"c"` produziam o MESMO UUID (só o primeiro byte é escrito, e
   ele vem do acumulado ANTES do XOR do caractere), e `"alm_0"`/`"alm_1"`
   colidiam em 199.754 de 200.000 casos. Dois alarmes com o mesmo UUID no
   AlarmKit não são dois alarmes: agendar um substitui o outro e cancelar um
   apaga o outro — o usuário perde o despertador dele em silêncio.

   O que exige injetividade é o mapeamento como um todo, então o caminho é o
   hash criptográfico do id: SHA-256 dá 128 bits de saída bem distribuídos, e a
   colisão deixa de ser um acidente aritmético para ser 2^128. `CryptoKit` está
   no sistema desde o iOS 13; `import` sob `canImport` para o arquivo seguir
   compilando em SDK sem ele.

   O `import CryptoKit` fica no topo do arquivo sob `canImport`.
   */
  static func idNoSistema(de alarmeId: String) -> UUID? {
    guard !alarmeId.isEmpty else { return nil }

    #if canImport(CryptoKit)
    // Prefixo de domínio: separa este uso de qualquer outro hash do mesmo id.
    let digestor = SHA256.hash(data: Data(("desperta.alarmkit:" + alarmeId).utf8))
    var bytes = Array(digestor)
    bytes[6] = (bytes[6] & 0x0F) | 0x50
    bytes[8] = (bytes[8] & 0x3F) | 0x80
    return UUID(uuid: (
      bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
      bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
    ))
    #else
    // Sem CryptoKit não há derivação segura — e uma derivação insegura aqui
    // colide ids e faz o usuário perder alarmes. Melhor devolver nil (o JS cai
    // no caminho de notificação) do que mentir.
    return nil
    #endif
  }
}
