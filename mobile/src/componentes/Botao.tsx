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

  const cores: Record<Variante, { fundo: string; texto: string }> = {
    primario: { fundo: tema.acento, texto: tema.acentoTexto },
    secundario: { fundo: tema.superficieSecundaria, texto: tema.texto },
    perigo: { fundo: tema.perigo, texto: '#FFFFFF' },
  };

  const cor = cores[variante];
  const travado = carregando || desabilitado;

  return (
    <Pressable
      onPress={aoTocar}
      disabled={travado}
      style={({ pressed }) => [
        styles.botao,
        { backgroundColor: cor.fundo, opacity: pressed || travado ? 0.6 : 1 },
      ]}
    >
      {carregando ? (
        <ActivityIndicator color={cor.texto} />
      ) : (
        <Text style={[styles.rotulo, { color: cor.texto }]}>{rotulo}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  botao: {
    minHeight: 46,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rotulo: {
    fontSize: 15,
    fontWeight: '600',
  },
});
