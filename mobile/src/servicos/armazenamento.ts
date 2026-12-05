import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { Alarme } from '../tipos';

const CHAVE_SESSAO = 'desperta_sessao';
const CHAVE_CACHE_ALARMES = 'desperta_alarmes_cache';
const CHAVE_SONECAS = 'desperta_sonecas_usadas';

// No celular, o SecureStore guarda o JWT no cofre do sistema (Keychain / Keystore).
// Na web, cai no localStorage apenas para testes locais.
export async function salvarSessao(valor: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.setItem(CHAVE_SESSAO, valor);
    return;
  }
  await SecureStore.setItemAsync(CHAVE_SESSAO, valor);
}

export async function lerSessao(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return localStorage.getItem(CHAVE_SESSAO);
  }
  return SecureStore.getItemAsync(CHAVE_SESSAO);
}

export async function apagarSessao(): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.removeItem(CHAVE_SESSAO);
    return;
  }
  await SecureStore.deleteItemAsync(CHAVE_SESSAO);
}

// Cache offline dos alarmes para disparo mesmo sem internet.
export async function salvarCacheAlarmes(alarmes: Alarme[]): Promise<void> {
  await AsyncStorage.setItem(CHAVE_CACHE_ALARMES, JSON.stringify(alarmes));
}

export async function lerCacheAlarmes(): Promise<Alarme[]> {
  const bruto = await AsyncStorage.getItem(CHAVE_CACHE_ALARMES);
  if (!bruto) {
    return [];
  }
  try {
    return JSON.parse(bruto) as Alarme[];
  } catch {
    return [];
  }
}

/**
 * Contador de sonecas por alarme, persistido no aparelho.
 *
 * A versão anterior guardava o número só em `useState` dentro da tela do
 * desafio: a cada soneca a tela desmontava e o contador voltava ao valor cheio,
 * tornando o limite configurado decorativo (sonecas infinitas — derruba a
 * proposta do produto). Fica persistido para sobreviver a remontagem **e** a
 * o app ser morto pelo sistema no meio do desafio.
 *
 * O contador vale por "ciclo": é zerado quando o alarme dispara de verdade.
 */
type SonecasUsadas = Record<string, { usadas: number; ciclo: string }>;

/** Identifica o ciclo de um alarme — um dia civil basta, já que ele dispara 1x por dia. */
function cicloAtual(referencia = new Date()): string {
  return `${referencia.getFullYear()}-${String(referencia.getMonth() + 1).padStart(2, '0')}-${String(
    referencia.getDate(),
  ).padStart(2, '0')}`;
}

async function lerSonecas(): Promise<SonecasUsadas> {
  try {
    const bruto = await AsyncStorage.getItem(CHAVE_SONECAS);
    if (!bruto) {
      return {};
    }
    const dados = JSON.parse(bruto) as unknown;
    return dados && typeof dados === 'object' ? (dados as SonecasUsadas) : {};
  } catch {
    return {};
  }
}

/** Quantas sonecas já foram usadas neste ciclo do alarme. */
export async function lerSonecasUsadas(alarmeId: string): Promise<number> {
  const todas = await lerSonecas();
  const entrada = todas[alarmeId];
  if (!entrada || entrada.ciclo !== cicloAtual()) {
    return 0;
  }
  return entrada.usadas;
}

/** Registra uma soneca usada e devolve o novo total. */
export async function registrarSonecaUsada(alarmeId: string): Promise<number> {
  const todas = await lerSonecas();
  const ciclo = cicloAtual();
  const anterior = todas[alarmeId];
  const usadas = (anterior && anterior.ciclo === ciclo ? anterior.usadas : 0) + 1;
  todas[alarmeId] = { usadas, ciclo };
  await AsyncStorage.setItem(CHAVE_SONECAS, JSON.stringify(todas));
  return usadas;
}

/** Zera o contador — chamado no disparo real do alarme (novo ciclo). */
export async function zerarSonecas(alarmeId: string): Promise<void> {
  const todas = await lerSonecas();
  if (todas[alarmeId]) {
    delete todas[alarmeId];
    await AsyncStorage.setItem(CHAVE_SONECAS, JSON.stringify(todas));
  }
}
