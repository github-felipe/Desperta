import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { Alarme } from '../tipos';

const CHAVE_SESSAO = 'desperta_sessao';
const CHAVE_CACHE_ALARMES = 'desperta_alarmes_cache';
const PREFIXO_SONECAS = 'desperta_sonecas';
/**
 * Formato antigo: um mapa plano `{alarmeId: {usadas, ciclo}}` sob uma chave só.
 * Mantido apenas para limpeza — a leitura é migrada em `lerSonecasUsadas`.
 */
const CHAVE_SONECAS_LEGADO = 'desperta_sonecas_usadas';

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

/**
 * Existe sessão salva? **Síncrono e barato**, só para decidir o primeiro frame.
 *
 * `lerSessao` é assíncrono (SecureStore no iOS/Android), e um `useState(true)`
 * para o gate "estou restaurando" custava ao CONVIDADO um `ActivityIndicator`
 * de abertura — o oposto da decisão 6.3 da spec (o app abre já com a lista ou o
 * vazio pintado; sem conta não há o que buscar). `SecureStore.getItem` é a
 * variante síncrona da mesma leitura, então a existência do token pode ser
 * sabida ANTES do primeiro commit.
 *
 * É só um indício, não a validação: o restore assíncrono continua sendo quem
 * decide se o token vale (expirado, 401 ou perfil). Se este sinal errar para
 * `false` com um token presente, a lista do convidado aparece e o restore troca
 * a fonte logo em seguida — nunca um spinner para quem não tem conta.
 */
export function existeSessaoSalva(): boolean {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    return Boolean(SecureStore.getItem(CHAVE_SESSAO));
  } catch {
    // Chave indisponível/validação do Keychain: trata como convidado e deixa o
    // restore assíncrono corrigir. Falhar "sem spinner" é melhor que travar.
    return false;
  }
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
// não pode devolver sonecas infinitas na próxima abertura. Uma chave por
// alarme — a chave única anterior serializava todos os alarmes numa escrita
// só e duas sonecas simultâneas perdiam uma contagem.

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

/** Lê o contador legado (formato de mapa plano) para um alarme, se ainda existir. */
async function lerLegado(alarmeId: string): Promise<number> {
  try {
    const bruto = await AsyncStorage.getItem(CHAVE_SONECAS_LEGADO);
    if (!bruto) {
      return 0;
    }
    const dados = JSON.parse(bruto) as Record<string, { usadas?: number; ciclo?: string }>;
    const entrada = dados?.[alarmeId];
    if (!entrada || entrada.ciclo !== diaLocal()) {
      return 0;
    }
    return Number.isFinite(entrada.usadas) ? Number(entrada.usadas) : 0;
  } catch {
    return 0;
  }
}

export async function lerSonecasUsadas(alarmeId: string): Promise<number> {
  try {
    const bruto = await AsyncStorage.getItem(chaveSonecas(alarmeId));
    if (bruto) {
      const dados = JSON.parse(bruto) as SonecasDoDia;
      if (dados.dia !== diaLocal()) {
        return 0;
      }
      return Number.isFinite(dados.usadas) ? dados.usadas : 0;
    }
  } catch {
    // Cai para o formato legado.
  }
  return lerLegado(alarmeId);
}

/** Registra uma soneca usada e devolve o novo total do dia. */
export async function registrarSonecaUsada(alarmeId: string): Promise<number> {
  const atual = await lerSonecasUsadas(alarmeId);
  const usadas = atual + 1;
  const dados: SonecasDoDia = { dia: diaLocal(), usadas };
  await AsyncStorage.setItem(chaveSonecas(alarmeId), JSON.stringify(dados));
  return usadas;
}

/** Zera a contagem do dia (usado quando o usuário resolve o alarme). */
export async function limparSonecas(alarmeId: string): Promise<void> {
  await AsyncStorage.removeItem(chaveSonecas(alarmeId));
  // Remove também a entrada do formato antigo, senão o contador "volta" na
  // primeira leitura depois do reset.
  try {
    const bruto = await AsyncStorage.getItem(CHAVE_SONECAS_LEGADO);
    if (bruto) {
      const dados = JSON.parse(bruto) as Record<string, unknown>;
      if (dados && Object.prototype.hasOwnProperty.call(dados, alarmeId)) {
        delete dados[alarmeId];
        await AsyncStorage.setItem(CHAVE_SONECAS_LEGADO, JSON.stringify(dados));
      }
    }
  } catch {
    // Sem formato legado: nada a limpar.
  }
}

/**
 * Nome histórico do reset de contagem, mantido porque é chamado no disparo
 * real do alarme (novo ciclo). É o mesmo efeito de `limparSonecas`.
 */
export async function zerarSonecas(alarmeId: string): Promise<void> {
  await limparSonecas(alarmeId);
}
