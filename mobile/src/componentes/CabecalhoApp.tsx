import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ALVO, FATOR_REFLOW, raio, tipografia, useTema } from '../tema';
import { ProximoAlarme, rotuloDiaRelativo } from '../utils/formatar';

interface CabecalhoAppProps {
  nomeUsuario: string;
  proximo: ProximoAlarme | null;
  aoAdicionar: () => void;
  aoSair: () => void;
}

export function CabecalhoApp({
  nomeUsuario,
  proximo,
  aoAdicionar,
  aoSair,
}: CabecalhoAppProps) {
  const tema = useTema();
  const { fontScale } = useWindowDimensions();
  const empilhado = fontScale > FATOR_REFLOW;

  const subtitulo = proximo
    ? `Próximo: ${rotuloDiaRelativo(proximo.quando)} ${proximo.alarme.horario} · ${proximo.alarme.rotulo}`
    : `${nomeUsuario} · Todos desligados`;

  return (
    <View style={styles.container}>
      <View style={[styles.esquerda, empilhado && styles.esquerdaEmpilhada]}>
        <Text
          accessibilityRole="header"
          style={[styles.titulo, { color: tema.texto }]}
        >
          Alarmes
        </Text>
        <Text
          style={[styles.subtitulo, { color: tema.textoSecundario }]}
          numberOfLines={empilhado ? 2 : 1}
        >
          {subtitulo}
        </Text>
      </View>

      <View style={styles.acoes}>
        <Pressable
          onPress={aoSair}
          accessibilityRole="button"
          accessibilityLabel="Sair da conta"
          style={({ pressed }) => [styles.botaoSair, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.textoSair, { color: tema.textoSecundario }]}>Sair</Text>
        </Pressable>

        <Pressable
          onPress={aoAdicionar}
          accessibilityRole="button"
          accessibilityLabel="Novo despertador"
          style={({ pressed }) => [styles.alvoMais, { opacity: pressed ? 0.75 : 1 }]}
        >
          <View style={[styles.botaoMais, { backgroundColor: tema.acento }]}>
            <Ionicons name="add" size={22} color={tema.acentoTexto} />
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  esquerda: {
    flex: 1,
  },
  esquerdaEmpilhada: {
    flexBasis: '100%',
  },
  titulo: {
    fontSize: tipografia.tituloTela,
    fontWeight: '600',
    letterSpacing: -0.5,
  },
  subtitulo: {
    fontSize: tipografia.apoio,
    marginTop: 2,
  },
  acoes: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  // O alvo é 48; o texto "Sair" não muda de tamanho, só a área ao redor.
  botaoSair: {
    minHeight: ALVO,
    minWidth: ALVO,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textoSair: {
    fontSize: tipografia.corpoMenor,
    fontWeight: '500',
  },
  // Alvo 48 com a pílula visual de 38 centralizada — desenho idêntico, só maior.
  alvoMais: {
    width: ALVO,
    height: ALVO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botaoMais: {
    width: 38,
    height: 38,
    borderRadius: raio.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
