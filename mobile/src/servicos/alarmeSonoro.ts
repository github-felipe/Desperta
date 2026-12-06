import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { resolverFonteAudio } from './sons';

/**
 * Dono único do som do despertador.
 *
 * **Por que este módulo existe** (R-d): o `player` morava dentro de
 * `TelaDesafioAlarme`, e essa tela só monta no
 * `addNotificationResponseReceivedListener` — ou seja, no **toque** do usuário.
 * O caminho do disparo (`addNotificationReceivedListener`) não montava tela
 * nenhuma, então quem não pegasse o celular nos primeiros segundos do toque
 * padrão do sistema (1–2 s) simplesmente não era acordado. O loop existia, mas
 * nascia tarde demais para servir de despertador.
 *
 * Aqui o som nasce no **disparo** e a tela de desafio passa a ser um
 * *consumidor* dele (`estaTocando`/`parar`), não a dona. Duas consequências
 * que valem registrar:
 *
 * 1. `parar()` é o único ponto que libera o player. Se a tela apenas pausasse o
 *    seu próprio player, o som do disparo continuaria tocando depois de o
 *    usuário desligar — o pior desfecho possível às 7h.
 * 2. O som é tocado aqui mesmo quando o app está em foreground e a tela já vai
 *    abrir no toque: não há "handoff" entre dois players, então não existe o
 *    intervalo de silêncio entre o disparo e a tela.
 *
 * **Limite honesto:** isto roda em JS. Com o app vivo (foreground ou
 * background com o processo de pé) o listener de notificação recebida dispara e
 * o loop começa. Com o app **morto** pelo sistema, nenhum JS roda — nem este
 * módulo, nem listener nenhum. Cobrir esse caso exige um serviço de alarme
 * nativo (`setFullScreenIntent` + foreground service), que o
 * `expo-notifications@58` não oferece. Ver o handoff da tarefa.
 */

let player: AudioPlayer | null = null;
/** Som do alarme que está tocando agora, para não recriar player a cada evento. */
let tocandoDe: string | null = null;

/**
 * Liga o modo de áudio do despertador.
 *
 * `interruptionMode: 'doNotMix'` é deliberado: um despertador não deve dividir
 * o foco com música de outro app — ele interrompe. `playsInSilentMode` cobre o
 * aparelho no silencioso, e `shouldPlayInBackground` mantém o som vivo quando
 * o usuário sai do app sem desligar o alarme.
 */
async function ligarModoDeAlarme(): Promise<void> {
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    });
  } catch {
    // Web (ou plataforma sem modo de áudio nativo): segue tocando sem o modo.
  }
}

/**
 * Começa o som contínuo do despertador. Idempotente: chamar de novo para o
 * mesmo áudio não recria o player nem reinicia a reprodução do zero.
 *
 * Devolve `true` quando há som tocando — o chamador usa isso para decidir se
 * vale avisar o usuário que o áudio falhou.
 */
export async function iniciarSomDoAlarme(audio: string): Promise<boolean> {
  if (tocandoDe === audio && player) {
    return true;
  }
  pararSomDoAlarme();
  await ligarModoDeAlarme();
  try {
    player = createAudioPlayer(resolverFonteAudio(audio));
    player.loop = true;
    player.volume = 1.0;
    player.play();
    tocandoDe = audio;
    return true;
  } catch {
    player = null;
    tocandoDe = null;
    return false;
  }
}

/** Para o som e libera o player. Chamado ao desligar, ao sonear e ao desistir. */
export function pararSomDoAlarme(): void {
  if (!player) {
    tocandoDe = null;
    return;
  }
  try {
    player.pause();
    player.remove();
  } catch {
    // Player já liberado pelo sistema: nada a fazer.
  }
  player = null;
  tocandoDe = null;
}

/** Há som de despertador tocando agora? (a tela usa para não duplicar áudio) */
export function estaTocando(): boolean {
  return player !== null;
}

/** Áudio do alarme que está tocando agora (`null` se nenhum). */
export function audioTocando(): string | null {
  return tocandoDe;
}
