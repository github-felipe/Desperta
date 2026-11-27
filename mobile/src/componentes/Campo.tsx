import { StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { useTema } from '../tema';

interface CampoProps extends TextInputProps {
  rotulo: string;
}

export function Campo({ rotulo, editable = true, ...resto }: CampoProps) {
  const tema = useTema();

  return (
    <View style={styles.campo}>
      <Text style={[styles.rotulo, { color: tema.textoSecundario }]}>{rotulo}</Text>
      <TextInput
        style={[
          styles.entrada,
          {
            backgroundColor: editable ? tema.superficie : tema.superficieSecundaria,
            borderColor: tema.borda,
            color: editable ? tema.texto : tema.textoSecundario,
          },
        ]}
        placeholderTextColor={tema.textoSuave}
        editable={editable}
        {...resto}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  campo: {
    marginBottom: 14,
  },
  rotulo: {
    fontSize: 13,
    fontWeight: '500',
    marginBottom: 6,
  },
  entrada: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 16,
  },
});
