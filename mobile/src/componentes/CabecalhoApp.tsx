import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTema } from '../tema';
import { Alarme } from '../tipos';

interface CabecalhoAppProps {
  nomeUsuario: string;
  proximo: Alarme | null;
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
  // Título (28 pt) + subtítulo + "Sair" + "+" na mesma linha é o que quebra
  // primeiro com fonte ampliada. A partir de 1,3x as ações descem para a linha
  // do subtítulo; o título nunca trunca, porque é o nome da tela.
  const empilhado = fontScale > 1.3;

  return (
    <View style={[styles.container, empilhado && styles.containerEmpilhado, { backgroundColor: tema.fundo }]}>
      <View style={styles.esquerda}>
        <Text accessibilityRole="header" style={[styles.titulo, { color: tema.texto }]}>
          Alarmes
        </Text>
        <Text style={[styles.subtitulo, { color: tema.textoSecundario }]} numberOfLines={1}>
          {proximo
            ? `Próximo: ${proximo.horario} · ${proximo.rotulo}`
            : `${nomeUsuario} · Todos desligados`}
        </Text>
      </View>

      <View style={styles.acoes}>
        <Pressable
          onPress={aoSair}
          accessibilityRole="button"
          accessibilityLabel="Sair da conta"
          style={({ pressed }) => [styles.botaoSair, { opacity: pressed ? 0.75 : 1 }]}
        >
          <Text style={[styles.textoSair, { color: tema.textoSecundario }]}>Sair</Text>
        </Pressable>

        <Pressable
          onPress={aoAdicionar}
          accessibilityRole="button"
          accessibilityLabel="Novo despertador"
          style={({ pressed }) => [
            styles.botaoMais,
            { backgroundColor: tema.acento, opacity: pressed ? 0.75 : 1 },
          ]}
        >
          <Ionicons name="add" size={22} color={tema.acentoTexto} />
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
  containerEmpilhado: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 8,
  },
  esquerda: {
    flex: 1,
  },
  titulo: {
    fontSize: 28,
    fontWeight: '600',
    letterSpacing: -0.5,
  },
  subtitulo: {
    fontSize: 13,
    marginTop: 2,
  },
  acoes: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
  },
  botaoSair: {
    // minHeight/minWidth de 48: `hitSlop` sobre texto de 14 pt dava ~34 dp de
    // alvo, abaixo do piso. O texto não muda de tamanho — a área cresce.
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textoSair: {
    fontSize: 14,
    fontWeight: '500',
  },
  botaoMais: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
