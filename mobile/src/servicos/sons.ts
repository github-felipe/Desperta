import { AudioSource } from 'expo-audio';

export interface SomPadrao {
  id: string;
  nome: string;
  descricao: string;
  arquivo: AudioSource;
}

export const SONS_PADRAO: SomPadrao[] = [
  {
    id: 'system_default',
    nome: 'Padrão do sistema',
    descricao: 'Toque padrão do despertador',
    arquivo: require('../../assets/sons/padrao.wav'),
  },
  {
    id: 'bipe',
    nome: 'Bipe analógico',
    descricao: 'Pulso clássico de relógio digital',
    arquivo: require('../../assets/sons/bipe.wav'),
  },
  {
    id: 'suave',
    nome: 'Carrilhão suave',
    descricao: 'Acorde progressivo leve',
    arquivo: require('../../assets/sons/suave.wav'),
  },
];

export function resolverFonteAudio(audio: string): AudioSource {
  const embutido = SONS_PADRAO.find((s) => s.id === audio);
  if (embutido) {
    return embutido.arquivo;
  }
  if (audio.startsWith('file://') || audio.startsWith('content://') || audio.startsWith('http')) {
    return { uri: audio };
  }
  return SONS_PADRAO[0].arquivo;
}

export function nomeDoAudio(audio: string, audioNome?: string): string {
  const embutido = SONS_PADRAO.find((s) => s.id === audio);
  if (embutido) {
    return embutido.nome;
  }
  return audioNome?.trim() || 'Áudio personalizado';
}
