import { useColorScheme } from 'react-native';

export interface Tema {
  escuro: boolean;
  fundo: string;
  superficie: string;
  superficieSecundaria: string;
  borda: string;
  texto: string;
  textoSecundario: string;
  textoSuave: string;
  acento: string;
  acentoTexto: string;
  perigo: string;
  sucesso: string;
  switchDesligado: string;
}

const TEMA_ESCURO: Tema = {
  escuro: true,
  fundo: '#0C0C0E',
  superficie: '#161619',
  superficieSecundaria: '#1F1F23',
  borda: '#26262B',
  texto: '#F4F4F6',
  textoSecundario: '#8E8E95',
  textoSuave: '#52525B',
  acento: '#FF5A1F',
  acentoTexto: '#FFFFFF',
  perigo: '#EF4444',
  sucesso: '#22C55E',
  switchDesligado: '#2C2C32',
};

const TEMA_CLARO: Tema = {
  escuro: false,
  fundo: '#F4F4F2',
  superficie: '#FFFFFF',
  superficieSecundaria: '#EBEBE8',
  borda: '#E2E2DE',
  texto: '#111113',
  textoSecundario: '#6B6B72',
  textoSuave: '#A1A1AA',
  acento: '#E54D17',
  acentoTexto: '#FFFFFF',
  perigo: '#DC2626',
  sucesso: '#16A34A',
  switchDesligado: '#D4D4D8',
};

export function useTema(): Tema {
  const esquema = useColorScheme();
  return esquema === 'light' ? TEMA_CLARO : TEMA_ESCURO;
}
