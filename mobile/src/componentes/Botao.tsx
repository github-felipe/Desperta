import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { useTema } from '../tema';

type Variante = 'primario' | 'secundario' | 'perigo';

interface BotaoProps {
  rotulo: string;
  aoTocar: () => void;
  variante?: Variante;
  carregando?: boolean;
  desabilitado?: boolean;
}

export function Botao({
  rotulo,
  aoTocar,
  variante = 'primario',
  carregando = false,
  desabilitado = false,
}: BotaoProps) {
  const tema = useTema();

  // Branco sobre `perigo` (#DC2626) = 4,83:1 nos dois temas: esta é a única
  // cor literal que sobra, porque `perigo` é preenchimento, não texto.
  const cores: Record<Variante, { fundo: string; texto: string }> = {
    primario: { fundo: tema.acento, texto: tema.acentoTexto },
    secundario: { fundo: tema.superficieSecundaria, texto: tema.texto },
    perigo: { fundo: tema.perigo, texto: '#FFFFFF' },
  };

  const cor = cores[variante];
  const travado = carregando || desabilitado;

  // Desabilitado troca a COR, não a opacidade do container: opacidade derruba
  // o contraste do rótulo junto com o fundo. Com superficieSecundaria +
  // textoSecundario o par fica em 4,86:1 (escuro) / 5,02:1 (claro).
  const fundoEfetivo = travado && !carregando ? tema.superficieSecundaria : cor.fundo;
  const textoEfetivo = travado && !carregando ? tema.textoSecundario : cor.texto;

  return (
    <Pressable
      onPress={aoTocar}
      disabled={travado}
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      accessibilityState={{ disabled: travado, busy: carregando }}
      pressRetentionOffset={{ top: 20, left: 20, right: 20, bottom: 30 }}
      style={({ pressed }) => [
        styles.botao,
        { backgroundColor: fundoEfetivo, opacity: pressed && !travado ? 0.85 : 1 },
      ]}
    >
      {carregando ? (
        <ActivityIndicator color={textoEfetivo} />
      ) : (
        <Text style={[styles.rotulo, { color: textoEfetivo }]}>{rotulo}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  botao: {
    // minHeight, nunca height: a 200% de fonte o rótulo precisa crescer.
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rotulo: {
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
});
