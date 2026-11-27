import { CategoriaDesafio, DesafioConfig, Dificuldade, TipoDesafio } from '../tipos';

export interface ItemCatalogo {
  categoria: CategoriaDesafio | string;
  tipo: TipoDesafio | string;
  nome: string;
  resumo: string;
  disponivel: boolean;
  padrao?: Omit<DesafioConfig, 'id'>;
}

export interface GrupoCatalogo {
  titulo: string;
  itens: ItemCatalogo[];
}

export const ROTULOS_DIFICULDADE: Record<Dificuldade, string> = {
  facil: 'Fácil',
  medio: 'Médio',
  dificil: 'Difícil',
};

// Catálogo modular pronto para receber novas categorias além de Matemática.
export const CATALOGO_DESAFIOS: GrupoCatalogo[] = [
  {
    titulo: 'Matemática',
    itens: [
      {
        categoria: 'matematica',
        tipo: 'aritmetica',
        nome: 'Aritmética',
        resumo: 'Multiplicação, adição e subtração sem incógnitas',
        disponivel: true,
        padrao: {
          categoria: 'matematica',
          tipo: 'aritmetica',
          quantidade: 2,
          dificuldade: 'facil',
          opcoes: { incluir_subtracao: true },
        },
      },
      {
        categoria: 'matematica',
        tipo: 'equacao_1_grau',
        nome: 'Equação de 1º grau',
        resumo: 'Encontrar o valor de x em equações lineares',
        disponivel: true,
        padrao: {
          categoria: 'matematica',
          tipo: 'equacao_1_grau',
          quantidade: 2,
          dificuldade: 'medio',
          opcoes: { permitir_negativos: false },
        },
      },
      {
        categoria: 'matematica',
        tipo: 'equacao_2_grau',
        nome: 'Equação de 2º grau',
        resumo: 'Raízes inteiras de equações quadráticas',
        disponivel: true,
        padrao: {
          categoria: 'matematica',
          tipo: 'equacao_2_grau',
          quantidade: 1,
          dificuldade: 'medio',
          opcoes: { objetivo: 'maior_raiz' },
        },
      },
    ],
  },
  {
    titulo: 'Próximas categorias (em breve)',
    itens: [
      {
        categoria: 'memoria',
        tipo: 'memoria_grade',
        nome: 'Memória visual',
        resumo: 'Repetir sequência numa grade',
        disponivel: false,
      },
      {
        categoria: 'texto',
        tipo: 'digitacao',
        nome: 'Digitação',
        resumo: 'Escrever uma frase sem erros',
        disponivel: false,
      },
    ],
  },
];

export function obterMetaDesafio(tipo: TipoDesafio): ItemCatalogo {
  for (const grupo of CATALOGO_DESAFIOS) {
    const encontrado = grupo.itens.find((item) => item.tipo === tipo);
    if (encontrado) {
      return encontrado;
    }
  }
  return {
    categoria: 'matematica',
    tipo,
    nome: tipo,
    resumo: '',
    disponivel: true,
  };
}

export function resumoDesafio(ch: DesafioConfig): string {
  const qtd = `${ch.quantidade} ${ch.quantidade === 1 ? 'questão' : 'questões'}`;
  const dif = ROTULOS_DIFICULDADE[ch.dificuldade];
  let extra = '';

  if (ch.tipo === 'aritmetica') {
    extra = ch.opcoes?.incluir_subtracao ? ' · ×, +, −' : ' · ×, +';
  } else if (ch.tipo === 'equacao_1_grau' && ch.opcoes?.permitir_negativos) {
    extra = ' · Com negativos';
  } else if (ch.tipo === 'equacao_2_grau') {
    extra = ch.opcoes?.objetivo === 'soma_raizes' ? ' · Soma' : ' · Maior raiz';
  }

  return `${qtd} · ${dif}${extra}`;
}
