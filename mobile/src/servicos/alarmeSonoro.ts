import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { Platform } from 'react-native';
import { pararSomNativo } from './despertadorNativo';
import { resolverFonteAudio } from './sons';

/**
 * Dono único do som do despertador **para o caminho de notificação**.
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
 * **Dois donos, nunca os dois.** Com o módulo nativo no binário (Android, iOS
 * 26+), quem toca é o serviço `mediaPlayback` / o `AlarmKit` — este módulo é
 * então um ESPELHO: `iniciarSomDoAlarme` não cria player, e `pararSomDoAlarme`
 * manda o nativo parar. Dois players sobre o mesmo alarme seriam dois toques
 * sobrepostos, e só um deles obedeceria ao "Desligar".
 *
 * **Limite honesto do caminho JS:** isto roda em JS. Com o app vivo
 * (foreground ou background com o processo de pé) o listener de notificação
 * recebida dispara e o loop começa. Com o app **morto** pelo sistema, nenhum JS
 * roda — é o caso que o serviço nativo cobre.
 */

let player: AudioPlayer | null = null;
/** Som do alarme que está tocando agora, para não recriar player a cada evento. */
let tocandoDe: string | null = null;
/** O som do alarme é do serviço nativo (nada a criar/liberar aqui). */
let donoNativo = false;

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
 * `somPeloNativo = true` quando o alarme foi disparado pelo serviço/`AlarmKit`:
 * o som já está tocando fora do JS e criar um player aqui daria DOIS toques.
 * Nesse caso a função só registra o estado, para o "Desligar" saber que há algo
 * tocando e que parar exige falar com o nativo.
 *
 * Devolve `true` quando há som tocando — o chamador usa isso para decidir se
 * vale avisar o usuário que o áudio falhou.
 */
export async function iniciarSomDoAlarme(
  audio: string,
  somPeloNativo = false,
): Promise<boolean> {
  if (somPeloNativo) {
    if (donoNativo && tocandoDe === audio) {
      return true;
    }
    // Um player do caminho antigo (app atualizado no meio do alarme) não pode
    // sobreviver: o nativo já está tocando.
    liberarPlayer();
    donoNativo = true;
    tocandoDe = audio;
    return true;
  }

  if (tocandoDe === audio && (player || donoNativo)) {
    return true;
  }
  await pararSomDoAlarme();
  await ligarModoDeAlarme();
  try {
    player = createAudioPlayer(resolverFonteAudio(audio));
    player.loop = true;
    player.volume = 1.0;
    player.play();
    tocandoDe = audio;
    donoNativo = false;
    return true;
  } catch {
    player = null;
    tocandoDe = null;
    return false;
  }
}

function liberarPlayer(): void {
  if (!player) {
    return;
  }
  try {
    player.pause();
    player.remove();
  } catch {
    // Player já liberado pelo sistema: nada a fazer.
  }
  player = null;
}

/**
 * Para o som e libera o player. Chamado ao desligar, ao sonear e ao desistir.
 *
 * Com o dono nativo, manda o serviço parar (`pararSom`) — e é assíncrono porque
 * essa chamada atravessa a ponte. A versão síncrona seria uma mentira: o som
 * continuaria tocando por alguns milissegundos depois do usuário tocar em
 * "Desligar", e o desfecho às 7h é o que importa.
 */
export function pararSomDoAlarme(): void {
  liberarPlayer();
  if (donoNativo || Platform.OS === 'android') {
    // Sem `await`: os chamadores são handlers de UI e de desmonte. O serviço
    // para em milissegundos, e a alternativa (tela esperando a ponte) seria um
    // botão que não responde.
    pararSomNativo().catch(() => {});
  }
  tocandoDe = null;
  donoNativo = false;
}

/** Há som de despertador tocando agora? (a tela usa para não duplicar áudio) */
export function estaTocando(): boolean {
  return player !== null || (donoNativo && tocandoDe !== null);
}

/** Áudio do alarme que está tocando agora (`null` se nenhum). */
export function audioTocando(): string | null {
  return tocandoDe;
}

/** O som corrente é do serviço nativo (e não deste player)? */
export function somEDoNativo(): boolean {
  return donoNativo;
}
