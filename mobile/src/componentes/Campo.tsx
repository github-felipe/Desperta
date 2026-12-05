import { StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { useTema } from '../tema';

interface CampoProps extends TextInputProps {
  rotulo: string;
  /** Texto de apoio permanente (não é erro). */
  ajuda?: string;
  /** Mensagem de erro; substitui a ajuda em vez de empilhar. */
  erro?: string;
}

export function Campo({ rotulo, ajuda, erro, editable = true, ...resto }: CampoProps) {
  const tema = useTema();
  const temErro = Boolean(erro);

  return (
    <View style={styles.campo}>
      <Text style={[styles.rotulo, { color: temErro ? tema.perigoTexto : tema.textoSecundario }]}>
        {rotulo}
      </Text>
      <TextInput
        // O rótulo visível é o nome acessível; o placeholder não serve como tal.
        accessibilityLabel={rotulo}
        style={[
          styles.entrada,
          {
            backgroundColor: editable ? tema.superficie : tema.superficieSecundaria,
            // bordaControle (>=3:1) e não `borda` (~1,2:1): é o único delimite
            // visual do campo, então cai em WCAG 1.4.11.
            borderColor: temErro ? tema.perigoTexto : tema.bordaControle,
            color: editable ? tema.texto : tema.textoSecundario,
          },
        ]}
        placeholderTextColor={tema.textoSecundario}
        editable={editable}
        {...resto}
      />
      {temErro ? (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
          style={[styles.mensagem, { color: tema.perigoTexto }]}
        >
          {erro}
        </Text>
      ) : ajuda ? (
        <Text style={[styles.mensagem, { color: tema.textoSecundario }]}>{ajuda}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  campo: {
    marginBottom: 16,
  },
  rotulo: {
    fontSize: 13,
    fontWeight: '500',
    marginBottom: 6,
  },
  entrada: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    minHeight: 48,
  },
  mensagem: {
    fontSize: 12,
    marginTop: 6,
  },
});
