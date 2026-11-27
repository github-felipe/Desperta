import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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

  return (
    <View style={[styles.container, { backgroundColor: tema.fundo }]}>
      <View style={styles.esquerda}>
        <Text style={[styles.titulo, { color: tema.texto }]}>Alarmes</Text>
        <Text style={[styles.subtitulo, { color: tema.textoSecundario }]} numberOfLines={1}>
          {proximo
            ? `Próximo: ${proximo.horario} · ${proximo.rotulo}`
            : `${nomeUsuario} · Todos desligados`}
        </Text>
      </View>

      <View style={styles.acoes}>
        <Pressable onPress={aoSair} style={styles.botaoSair} hitSlop={8}>
          <Text style={[styles.textoSair, { color: tema.textoSecundario }]}>Sair</Text>
        </Pressable>

        <Pressable
          onPress={aoAdicionar}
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
    gap: 10,
  },
  botaoSair: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  textoSair: {
    fontSize: 14,
    fontWeight: '500',
  },
  botaoMais: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
