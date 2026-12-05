import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { Alarme } from '../tipos';

const CHAVE_SESSAO = 'desperta_sessao';
const CHAVE_CACHE_ALARMES = 'desperta_alarmes_cache';
const PREFIXO_SONECAS = 'desperta_sonecas';

// No celular, o SecureStore guarda o JWT no cofre do sistema (Keychain / Keystore).
// Na web, o app NÃO persiste a sessão: tinha ido para localStorage (legível por
// XSS e viva além do refresh); agora fica só em memória do processo, então um F5
// pede login de novo — o comportamento seguro para um token.
export async function salvarSessao(valor: string): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }
  await SecureStore.setItemAsync(CHAVE_SESSAO, valor);
}

export async function lerSessao(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return null;
  }
  return SecureStore.getItemAsync(CHAVE_SESSAO);
}

export async function apagarSessao(): Promise<void> {
  if (Platform.OS === 'web') {
    // Limpa resíduo de versões que gravavam em localStorage.
    try {
      localStorage.removeItem(CHAVE_SESSAO);
    } catch {
      // Ambiente web sem localStorage: nada a limpar.
    }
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

// --- Contagem de sonecas do dia ---------------------------------------------
// Vive no armazenamento (não no estado da tela): matar o app no meio do alarme
// não pode devolver sonecas infinitas na próxima abertura.

interface SonecasDoDia {
  dia: string;
  usadas: number;
}

function chaveSonecas(alarmeId: string): string {
  return `${PREFIXO_SONECAS}:${alarmeId}`;
}

/** Data local no formato AAAA-MM-DD (o dia em que o alarme tocou). */
export function diaLocal(agora: Date = new Date()): string {
  const ano = agora.getFullYear();
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const dia = String(agora.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

export async function lerSonecasUsadas(alarmeId: string): Promise<number> {
  try {
    const bruto = await AsyncStorage.getItem(chaveSonecas(alarmeId));
    if (!bruto) {
      return 0;
    }
    const dados = JSON.parse(bruto) as SonecasDoDia;
    if (dados.dia !== diaLocal()) {
      return 0;
    }
    return Number.isFinite(dados.usadas) ? dados.usadas : 0;
  } catch {
    return 0;
  }
}

export async function registrarSonecaUsada(alarmeId: string): Promise<void> {
  const hoje = diaLocal();
  const atual = await lerSonecasUsadas(alarmeId);
  const dados: SonecasDoDia = { dia: hoje, usadas: atual + 1 };
  await AsyncStorage.setItem(chaveSonecas(alarmeId), JSON.stringify(dados));
}

/** Zera a contagem do dia (usado quando o usuário resolve o alarme). */
export async function limparSonecas(alarmeId: string): Promise<void> {
  await AsyncStorage.removeItem(chaveSonecas(alarmeId));
}
