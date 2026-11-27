import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { Alarme } from '../tipos';

const CHAVE_SESSAO = 'desperta_sessao';
const CHAVE_CACHE_ALARMES = 'desperta_alarmes_cache';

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
