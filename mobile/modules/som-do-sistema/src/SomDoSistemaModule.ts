import { NativeModule, requireOptionalNativeModule } from 'expo';
import type {
  EstadoAutorizacaoAlarme,
  PedidoDeAlarmeNativo,
  TipoDeSom,
} from './SomDoSistema.types';

/**
 * Declaração do módulo nativo, no formato do `expo-modules-core` instalado.
 *
 * `requireOptionalNativeModule` e não `requireNativeModule` de propósito: num
 * build SEM o módulo (Expo Go, APK antigo, web) `requireNativeModule` **lança** e
 * derruba o import — e, com ele, todo o agendamento de alarmes. Aqui o pior caso
 * é `null`, e o wrapper degrada para o caminho JS.
 */
declare class SomDoSistemaModule extends NativeModule<{}> {
  // Comuns
  plataforma(): 'android' | 'ios';
  versaoMaiorDoSO(): number;

  // Canais (Android)
  uriDoAlarmePadrao(): Promise<string>;
  temAlarmePadrao(): Promise<boolean>;
  criarCanalDeAlarme(id: string, nome: string, som: string | null): Promise<boolean>;
  canalDoSistema(): string;
  canalDoArquivo(arquivo: string): string;
  removerCanaisAntigos(manter: string[]): Promise<string[]>;

  // Tela cheia (Android 14+)
  podeAbrirEmTelaCheia(): boolean;
  abrirAjusteDeTelaCheia(): Promise<boolean>;

  // Agendamento (Android: AlarmManager; iOS: AlarmKit quando disponível)
  agendar(pedido: PedidoDeAlarmeNativo): Promise<number>;
  cancelar(alarmeId: string): Promise<boolean>;
  cancelarTudo(): Promise<boolean>;
  reagendarTudo(): Promise<number>;
  proximoDisparo(alarmeId: string): Promise<number | null>;
  alarmeTocandoAgora(): Promise<string | null>;

  // Som (Android)
  pararSom(): Promise<boolean>;
  volumeDeAlarme(): number;
  podeAgendarExato(): boolean;
  proximaOcorrenciaDe(horario: string, dias: string[]): number;
  fusoLocal(): string;

  // iOS / AlarmKit
  alarmeKitDisponivel(): boolean;
  pedirAutorizacaoDeAlarme(): Promise<EstadoAutorizacaoAlarme>;
  estadoDaAutorizacao(): Promise<EstadoAutorizacaoAlarme>;
  agendarAlarme(pedido: PedidoDeAlarmeNativo): Promise<boolean>;
  cancelarAlarme(alarmeId: string): Promise<boolean>;
  alarmesAgendados(): Promise<string[]>;
  maxDuracaoDoToque: number;
  furaModoSilenciosoSemAlarmKit: boolean;
}

export type { EstadoAutorizacaoAlarme, PedidoDeAlarmeNativo, TipoDeSom };

export default requireOptionalNativeModule<SomDoSistemaModule>('SomDoSistema');
